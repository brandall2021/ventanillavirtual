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
  throw new Error('La base de tests debe ser vv_test local');
}
const emails = ['dashboard-admin@example.invalid', 'dashboard-responsable@example.invalid', 'dashboard-operador@example.invalid'];
const origin = 'http://localhost:4200';

describe('indicadores protegidos por rol y área actual', () => {
  let app: INestApplication;
  let a: string, b: string;
  const cookies: string[] = [];
  beforeAll(async () => {
    const db = createDataSource(url); await db.initialize(); await db.runMigrations();
    const [first]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('DASH_ACL_A','Dashboard A') RETURNING id");
    const [second]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('DASH_ACL_B','Dashboard B') RETURNING id");
    a = first!.id; b = second!.id;
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [i, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
        [email, await hash('clave-ficticia-local')]);
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR'][i]]);
      if (i > 0) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [user!.id, a]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url; process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] }); await app.init();
    for (const email of emails) {
      const login = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin)
        .send({ email, password: 'clave-ficticia-local' });
      expect(login.status).toBe(201);
      const cookie: unknown = login.headers['set-cookie'];
      cookies.push(Array.isArray(cookie) ? cookie[0] as string : String(cookie));
    }
  });
  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url); await db.initialize();
    await db.query('DELETE FROM users WHERE email = ANY($1::text[])', [emails]);
    await db.query('DELETE FROM departments WHERE id = ANY($1::uuid[])', [[a,b]]);
    await db.destroy(); delete process.env.DATABASE_URL; delete process.env.APP_ORIGIN;
  });

  it('niega al operador y al anónimo; limita área al responsable y ofrece solo opciones autorizadas', async () => {
    const server = app.getHttpServer();
    expect((await request(server).get('/api/v1/dashboard')).status).toBe(401);
    expect((await request(server).get('/api/v1/dashboard').set('Cookie', cookies[2]!)).status).toBe(403);
    expect((await request(server).get(`/api/v1/dashboard?departmentId=${b}`).set('Cookie', cookies[1]!)).status).toBe(403);
    const own = await request(server).get(`/api/v1/dashboard?departmentId=${a}`).set('Cookie', cookies[1]!);
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({received: 0, pendingNow: 0, timeZone: 'America/Argentina/Tucuman'});
    const opts = await request(server).get('/api/v1/dashboard/options').set('Cookie', cookies[1]!);
    expect(opts.status).toBe(200);
    expect(opts.body.departments.map((r: {id:string}) => r.id)).toEqual([a]);
    const admin = await request(server).get('/api/v1/dashboard/options').set('Cookie', cookies[0]!);
    expect(admin.body.departments.map((r:{id:string}) => r.id)).toEqual(expect.arrayContaining([a,b]));
  });

  it('rechaza rangos inválidos, más de 366 días, UUID malos y filtros inesperados', async () => {
    const get = (q: string) => request(app.getHttpServer()).get(`/api/v1/dashboard?${q}`).set('Cookie', cookies[0]!);
    for (const q of [
      'from=2026-12-01', 'from=2026-02-30T00:00:00Z&to=2026-03-01T00:00:00Z',
      'from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z',
      'from=2020-01-01T00:00:00Z&to=2022-01-01T00:00:00Z',
      'departmentId=bad', 'unexpected=1',
    ]) expect((await get(q)).status).toBe(400);
    expect((await get('from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z')).status).toBe(200);
  });
});
