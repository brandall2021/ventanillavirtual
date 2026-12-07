import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const password = 'clave-ficticia-local';
const emails = ['requests-admin@example.invalid', 'requests-area@example.invalid', 'requests-operator@example.invalid'];

describe('alta y consulta privada de solicitudes administrativas', () => {
  let app: INestApplication;
  let areaA: string;
  let areaB: string;
  let categoryId: string;
  let adminId: string;
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    const [a]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('REQUEST_CREATE_A','Área A') RETURNING id",
    );
    const [b]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('REQUEST_CREATE_B','Área B') RETURNING id",
    );
    areaA = a!.id; areaB = b!.id;
    const [category]: { id: string }[] = await db.query(
      "INSERT INTO categories(code,name) VALUES('REQUEST_CREATE_CATEGORY','Solicitud de prueba') RETURNING id",
    );
    categoryId = category!.id;
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [index, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (index === 0) adminId = user!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR'][index]]);
      if (index > 0) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [user!.id, areaA]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    for (const [index, email] of emails.entries()) {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email, password });
      expect(response.status).toBe(201);
      const cookie: unknown = response.headers['set-cookie'];
      cookies[['admin', 'responsable', 'operador'][index]!] = Array.isArray(cookie) ? cookie[0] as string : String(cookie);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM request_history WHERE request_id IN (SELECT id FROM requests WHERE department_id = ANY($1::uuid[]))', [[areaA, areaB]]);
    await db.query('DELETE FROM requests WHERE department_id = ANY($1::uuid[])', [[areaA, areaB]]);
    await db.query('DELETE FROM categories WHERE id=$1', [categoryId]);
    await db.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
    await db.query('DELETE FROM departments WHERE id = ANY($1::uuid[])', [[areaA, areaB]]);
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('genera números distintos, historial inicial y listado sin contacto ni descripción', async () => {
    const server = app.getHttpServer();
    const body = { title: 'Consulta de ejemplo', description: 'Contenido privado de prueba',
      contactName: 'Persona ficticia', contactEmail: 'persona@example.invalid',
      departmentId: areaA, categoryId, channel: 'PRESENCIAL' };
    const first = await request(server).post('/api/v1/requests').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send(body);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ title: body.title, departmentId: areaA, status: 'RECIBIDA', version: 1 });
    expect(first.body.number).toMatch(/^VV-\d{4}-\d{6}$/);
    const second = await request(server).post('/api/v1/requests').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send(body);
    expect(second.status).toBe(201);
    expect(second.body.number).not.toBe(first.body.number);
    const listed = await request(server).get(`/api/v1/requests?number=${first.body.number as string}`)
      .set('Cookie', cookies['admin']!);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0]).toMatchObject({ id: first.body.id, number: first.body.number });
    expect(JSON.stringify(listed.body)).not.toContain('persona@example.invalid');
    expect(JSON.stringify(listed.body)).not.toContain('Contenido privado de prueba');
    const detail = await request(server).get(`/api/v1/requests/${first.body.id as string}`).set('Cookie', cookies['admin']!);
    expect(detail.body).toMatchObject({ contactEmail: 'persona@example.invalid', description: body.description });
    const history = await request(server).get(`/api/v1/requests/${first.body.id as string}/history`)
      .set('Cookie', cookies['admin']!);
    expect(history.status).toBe(200);
    expect(history.body.items).toMatchObject([{ action: 'CREATED', actorUserId: adminId, toStatus: 'RECIBIDA' }]);
    expect((await request(server).get('/api/v1/requests?q=texto').set('Cookie', cookies['admin']!)).status).toBe(400);
    const audit = createDataSource(url);
    await audit.initialize();
    try {
      const rows: { metadata: unknown }[] = await audit.query(
        "SELECT metadata FROM audit_logs WHERE actor_user_id=$1 AND action='REQUEST_CREATED' ORDER BY created_at DESC LIMIT 2", [adminId],
      );
      expect(rows).toHaveLength(2);
      expect(rows[0]?.metadata).toEqual({ requestId: second.body.id });
    } finally { await audit.destroy(); }
  });

  it('impide crear en otra área y solo ofrece opciones activas a cada rol', async () => {
    const server = app.getHttpServer();
    const body = { title: 'Consulta A', description: 'Prueba', departmentId: areaB };
    expect((await request(server).post('/api/v1/requests').set('Cookie', cookies['operador']!)
      .set('Origin', origin).send(body)).status).toBe(403);
    expect((await request(server).post('/api/v1/requests').set('Cookie', cookies['responsable']!)
      .set('Origin', origin).send(body)).status).toBe(403);
    const options = await request(server).get('/api/v1/requests/options').set('Cookie', cookies['operador']!);
    expect(options.status).toBe(200);
    expect(options.body.departments).toEqual([{ id: areaA, name: 'Área A' }]);
    expect(options.body.categories).toContainEqual({ id: categoryId, name: 'Solicitud de prueba' });
    expect((await request(server).post('/api/v1/requests').set('Cookie', cookies['admin']!)
      .send({ ...body, number: 'VV-2000-000001' })).status).toBe(403);
    expect((await request(server).post('/api/v1/requests').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ ...body, number: 'VV-2000-000001' })).status).toBe(400);
  });
});
