import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const emails = ['requests-access-admin@example.invalid', 'requests-access-responsable@example.invalid',
  'requests-access-operador@example.invalid'];
const pass = 'clave-ficticia-local';

describe('alcance y filtros de solicitudes', () => {
  let app: INestApplication;
  let a: string, b: string, category: string;
  const cookies: string[] = [];
  const numbers: string[] = [];
  const ids: string[] = [];

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize(); await db.runMigrations();
    [a] = await db.query("INSERT INTO departments(code,name) VALUES('REQUEST_SCOPE_A','Área A') RETURNING id").then(
      (r: { id: string }[]) => [r[0]!.id]);
    [b] = await db.query("INSERT INTO departments(code,name) VALUES('REQUEST_SCOPE_B','Área B') RETURNING id").then(
      (r: { id: string }[]) => [r[0]!.id]);
    const [cat]: { id: string }[] = await db.query(
      "INSERT INTO categories(code,name) VALUES('REQUEST_SCOPE_CATEGORY','Categoría prueba') RETURNING id");
    category = cat!.id;
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [index, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(pass)]);
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR'][index]]);
      if (index > 0) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [user!.id, a]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url; process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    for (const email of emails) {
      const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email, password: pass });
      expect(login.status).toBe(201);
      const cookie: unknown = login.headers['set-cookie'];
      cookies.push(Array.isArray(cookie) ? cookie[0] as string : String(cookie));
    }
    for (const departmentId of [a, b]) {
      const res = await request(app.getHttpServer()).post('/api/v1/requests')
        .set('Cookie', cookies[0]!).set('Origin', origin).send({
          title: `Test área ${departmentId}`, description: 'Reservado',
          departmentId, categoryId: category, priority: 'ALTA', channel: 'EMAIL',
        });
      expect(res.status).toBe(201);
      ids.push(res.body.id as string); numbers.push(res.body.number as string);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url); await db.initialize();
    await db.query('DELETE FROM request_history WHERE request_id IN (SELECT id FROM requests WHERE department_id = ANY($1::uuid[]))', [[a,b]]);
    await db.query('DELETE FROM requests WHERE department_id = ANY($1::uuid[])', [[a,b]]);
    await db.query('DELETE FROM categories WHERE id=$1', [category]);
    await db.query('DELETE FROM users WHERE email=ANY($1)', [emails]);
    await db.query('DELETE FROM departments WHERE id=ANY($1::uuid[])', [[a,b]]);
    await db.destroy();
    delete process.env.DATABASE_URL; delete process.env.APP_ORIGIN;
  });

  it('delimita bandeja, detalle e historial por área actual y sesión', async () => {
    const server = app.getHttpServer();
    const own = await request(server).get('/api/v1/requests').set('Cookie', cookies[1]!);
    expect(own.status).toBe(200);
    expect(own.body.items.map((r: { id: string }) => r.id)).toEqual([ids[0]]);
    expect((await request(server).get(`/api/v1/requests?departmentId=${b}`).set('Cookie', cookies[1]!)).status).toBe(403);
    expect((await request(server).get(`/api/v1/requests/${ids[1]}`).set('Cookie', cookies[1]!)).status).toBe(403);
    expect((await request(server).get(`/api/v1/requests/${ids[1]}/history`).set('Cookie', cookies[1]!)).status).toBe(403);
    expect((await request(server).get(`/api/v1/requests/${ids[0]}`).set('Cookie', cookies[2]!)).status).toBe(200);
    expect((await request(server).get('/api/v1/requests')).status).toBe(401);
    const global = await request(server).get('/api/v1/requests').set('Cookie', cookies[0]!);
    expect(global.body.items.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining(ids));
  });

  it('valida fechas y UUID y aplica filtros sin expandir comodines de número', async () => {
    const server = app.getHttpServer();
    const list = (query: string) => request(server).get(`/api/v1/requests?${query}`).set('Cookie', cookies[0]!);
    expect((await list('from=2026-01-01')).status).toBe(400);
    expect((await list('from=2026-12-08T00:00:00.000Z&to=2026-12-07T00:00:00.000Z')).status).toBe(400);
    const inRange = await list('from=2020-01-01T00:00:00.000Z&to=2029-01-01T00:00:00.000Z');
    expect(inRange.status).toBe(200);
    expect(inRange.body.items.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining(ids));
    expect((await list('from=2026-12-07T00:00:00Z&to=2026-12-07T00:00:00.000Z')).status).toBe(200);
    expect((await list('departmentId=not-uuid')).status).toBe(400);
    expect((await list('number=VV-%25')).body.items).toEqual([]);
    const filtered = await list(`departmentId=${a}&categoryId=${category}&status=RECIBIDA&priority=ALTA&channel=EMAIL&unassigned=true`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items.map((r: { id: string }) => r.id)).toEqual([ids[0]]);
    expect((await list(`number=${numbers[0]}`)).body.items[0].id).toBe(ids[0]);
  });

  it('reserva números únicos frente a altas concurrentes', async () => {
    const server = app.getHttpServer();
    const create = () => request(server).post('/api/v1/requests').set('Cookie', cookies[0]!)
      .set('Origin', origin).send({ title: 'Simultánea', description: 'Prueba', departmentId: a });
    const [first, second] = await Promise.all([create(), create()]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.number).not.toBe(second.body.number);
  });
});
