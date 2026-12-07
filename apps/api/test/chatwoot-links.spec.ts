import 'reflect-metadata';
import { hash } from '@node-rs/argon2';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { ChatwootClient, ChatwootUnavailableError, ChatwootUnverifiableError } from '../src/chatwoot/chatwoot.client';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const password = 'clave-ficticia-local';
const emails = ['links-admin@example.invalid', 'links-area-a@example.invalid', 'links-area-b@example.invalid',
  'links-operador@example.invalid'];
const verify = vi.fn(async (_accountId: number, displayId: number) => ({
  displayId, externalStatus: 'open', inboxId: 3, lastExternalAt: null,
  messages: [{ content: 'PRIVADO NO DEVOLVER' }], sender: { email: 'privado@example.invalid' },
}));

describe('vínculos de referencia Chatwoot con ACL local', () => {
  let app: INestApplication;
  let areaA: string;
  let areaB: string;
  let adminId: string;
  const cookies: Record<string, string> = {};
  const requestIds: string[] = [];

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    const [a]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('LINKS_A_TEST','Área A de vínculos') RETURNING id",
    );
    const [b]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('LINKS_B_TEST','Área B de vínculos') RETURNING id",
    );
    areaA = a!.id; areaB = b!.id;
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [index, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (index === 0) adminId = user!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, index === 0 ? 'ADMIN_FACE' : index === 3 ? 'OPERADOR' : 'RESPONSABLE_AREA']);
      if (index > 0) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)',
        [user!.id, index === 2 ? areaB : areaA]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    process.env.CHATWOOT_API_BASE_URL = 'https://chatwoot.example.invalid';
    process.env.CHATWOOT_ACCOUNT_ID = '1';
    process.env.CHATWOOT_API_TOKEN = 'token-ficticio-no-real';
    process.env.CHATWOOT_WEBHOOK_SECRET = 'secreto-ficticio-no-real';
    app = (await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ChatwootClient)
      .useValue({ verify }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    for (const [index, email] of emails.entries()) {
      const result = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email, password });
      expect(result.status).toBe(201);
      const cookie: unknown = result.headers['set-cookie'];
      cookies[['admin', 'areaA', 'areaB', 'operator'][index]!] =
        Array.isArray(cookie) ? cookie[0] as string : String(cookie);
    }
    for (const area of [areaA, areaB]) {
      const result = await request(app.getHttpServer()).post('/api/v1/requests')
        .set('Origin', origin).set('Cookie', cookies['admin']!)
        .send({ title: 'Solicitud de referencia', description: 'No copiar mensajes', departmentId: area });
      expect(result.status).toBe(201);
      requestIds.push(result.body.id as string);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM request_conversations WHERE request_id=ANY($1::uuid[])', [requestIds]);
    await db.query('DELETE FROM request_history WHERE request_id=ANY($1::uuid[])', [requestIds]);
    await db.query('DELETE FROM requests WHERE id=ANY($1::uuid[])', [requestIds]);
    await db.query('DELETE FROM users WHERE email=ANY($1)', [emails]);
    await db.query('DELETE FROM departments WHERE id=ANY($1::uuid[])', [[areaA, areaB]]);
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
    delete process.env.CHATWOOT_API_BASE_URL;
    delete process.env.CHATWOOT_ACCOUNT_ID;
    delete process.env.CHATWOOT_API_TOKEN;
    delete process.env.CHATWOOT_WEBHOOK_SECRET;
  });

  it('verifica cuenta/display y permite 0..N vínculos sin duplicar ni mostrar PII', async () => {
    const server = app.getHttpServer();
    const path = `/api/v1/requests/${requestIds[0]}/conversations`;
    const body = { accountId: 1, displayId: 42, version: 1 };
    const first = await request(server).post(path).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send(body);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ accountId: 1, displayId: 42, externalStatus: 'open', inboxId: 3, availability: 'available' });
    expect(JSON.stringify(first.body)).not.toMatch(/PRIVADO|privado@example.invalid/);
    expect(verify).toHaveBeenCalledWith(1, 42);
    const second = await request(server).post(path).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ ...body, displayId: 43 });
    expect(second.status).toBe(201);
    const other = await request(server).post(`/api/v1/requests/${requestIds[1]}/conversations`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send(body);
    expect(other.status).toBe(201);
    expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin).send(body)).status).toBe(409);
    const list = await request(server).get(path).set('Cookie', cookies['admin']!);
    expect(list.status).toBe(200);
    expect(list.body.items.map((item: { displayId: number }) => item.displayId)).toEqual([42, 43]);
    expect(list.body.items[0].availability).toBe('available');
    expect(JSON.stringify(list.body)).not.toMatch(/PRIVADO|privado@example.invalid|messages|sender/);
    const db = createDataSource(url);
    await db.initialize();
    const audits: { metadata: unknown }[] = await db.query(
      "SELECT metadata FROM audit_logs WHERE action='REQUEST_CONVERSATION_LINKED' AND actor_user_id=$1 ORDER BY created_at",
      [adminId],
    );
    expect(audits).toHaveLength(3);
    expect(audits[0]?.metadata).toEqual({ requestId: requestIds[0], conversationLinkId: first.body.id });
    const events: { count: string }[] = await db.query(
      "SELECT count(*)::text AS count FROM request_history WHERE request_id=$1 AND action='CREATED'", [requestIds[0]],
    );
    expect(events[0]?.count).toBe('1');
    await db.destroy();
  });

  it('niega acceso a otra área, no permite al operador vincular y exige Origin', async () => {
    const server = app.getHttpServer();
    const pathA = `/api/v1/requests/${requestIds[0]}/conversations`;
    const pathB = `/api/v1/requests/${requestIds[1]}/conversations`;
    expect((await request(server).get(pathA)).status).toBe(401);
    expect((await request(server).get(pathB).set('Cookie', cookies['areaA']!)).status).toBe(403);
    expect((await request(server).get(pathA).set('Cookie', cookies['areaA']!)).status).toBe(200);
    expect((await request(server).post(pathA).set('Cookie', cookies['operator']!)
      .set('Origin', origin).send({ accountId: 1, displayId: 45, version: 1 })).status).toBe(403);
    expect((await request(server).post(pathA).set('Cookie', cookies['areaB']!)
      .set('Origin', origin).send({ accountId: 1, displayId: 45, version: 1 })).status).toBe(403);
    expect((await request(server).post(pathA).set('Cookie', cookies['admin']!)
      .send({ accountId: 1, displayId: 45, version: 1 })).status).toBe(403);
  });

  it('versiona el vínculo bajo lock y convierte indisponibilidad sin afectar GET local', async () => {
    const server = app.getHttpServer();
    const path = `/api/v1/requests/${requestIds[0]}/conversations`;
    const beforeWrongAccount = verify.mock.calls.length;
    expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ accountId: 2, displayId: 45, version: 1 })).status).toBe(409);
    expect(verify.mock.calls).toHaveLength(beforeWrongAccount);
    const configured = process.env.CHATWOOT_API_TOKEN;
    delete process.env.CHATWOOT_API_TOKEN;
    try {
      expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin)
        .send({ accountId: 1, displayId: 45, version: 1 })).status).toBe(503);
      expect((await request(server).get(path).set('Cookie', cookies['admin']!))
        .body.items[0].availability).toBe('not_configured');
    } finally {
      process.env.CHATWOOT_API_TOKEN = configured;
    }
    expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ accountId: 1, displayId: 45, version: 0 })).status).toBe(400);
    expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ accountId: 1, displayId: 45, version: 999 })).status).toBe(409);
    verify.mockRejectedValueOnce(new ChatwootUnverifiableError());
    expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ accountId: 1, displayId: 46, version: 1 })).status).toBe(409);
    verify.mockRejectedValueOnce(new ChatwootUnavailableError());
    expect((await request(server).post(path).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ accountId: 1, displayId: 47, version: 1 })).status).toBe(503);
    expect((await request(server).get(`/api/v1/requests/${requestIds[0]}`)
      .set('Cookie', cookies['admin']!)).status).toBe(200);
  });

  it('revalida el área al terminar la verificación externa lenta, sin enlazar tras derivación', async () => {
    const server = app.getHttpServer();
    const created = await request(server).post('/api/v1/requests').set('Origin', origin)
      .set('Cookie', cookies['admin']!).send({
        title: 'Solicitud derivable', description: 'Contenido ficticio', departmentId: areaA,
      });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    requestIds.push(id);
    let finish!: (value: Awaited<ReturnType<typeof verify>>) => void;
    const waiting = new Promise<Awaited<ReturnType<typeof verify>>>((resolve) => { finish = resolve; });
    verify.mockImplementationOnce(async () => waiting);
    const path = `/api/v1/requests/${id}/conversations`;
    const pending = request(server).post(path).set('Cookie', cookies['areaA']!)
      .set('Origin', origin).send({ accountId: 1, displayId: 61, version: 1 });
    const pendingResult = pending.then((response) => response);
    await vi.waitFor(() => expect(verify).toHaveBeenCalledWith(1, 61));
    const derived = await request(server).post(`/api/v1/requests/${id}/derive`)
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ departmentId: areaB, reason: 'Cambio de área ficticio', version: 1 });
    expect(derived.status).toBe(201);
    finish({ displayId: 61, externalStatus: 'open', inboxId: 3, lastExternalAt: null,
      messages: [{ content: 'PRIVADO NO DEVOLVER' }], sender: { email: 'privado@example.invalid' } });
    expect((await pendingResult).status).toBe(403);
    expect((await request(server).get(path).set('Cookie', cookies['areaA']!)).status).toBe(403);
    expect((await request(server).get(path).set('Cookie', cookies['areaB']!)).body.items).toEqual([]);
  });
});
