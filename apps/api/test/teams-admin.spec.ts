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
const password = 'clave-ficticia-local';
const emails = ['teams-admin@example.invalid', 'teams-responsable@example.invalid', 'teams-operador@example.invalid'];
const codes = ['TEAM_A_TEST', 'TEAM_B_TEST'];

describe('administración de equipos con alcance de área', () => {
  let app: INestApplication;
  let departmentA: string;
  let departmentB: string;
  let adminId: string;
  const userIds: string[] = [];
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    for (const code of codes) {
      const [area]: { id: string }[] = await db.query('INSERT INTO departments(code,name) VALUES($1,$2) RETURNING id', [code, code]);
      if (code === codes[0]) departmentA = area!.id;
      else departmentB = area!.id;
    }
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [i, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (i === 0) adminId = user!.id;
      userIds.push(user!.id);
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR'][i]]);
      if (i === 1) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [user!.id, departmentA]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    for (const [i, email] of emails.entries()) {
      const res = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email, password });
      expect(res.status).toBe(201);
      const cookie: unknown = res.headers['set-cookie'];
      cookies[['admin', 'responsable', 'operador'][i]!] = Array.isArray(cookie) ? cookie[0] as string : String(cookie);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM user_teams WHERE team_id IN (SELECT id FROM teams WHERE department_id = ANY($1::uuid[]))',
      [[departmentA, departmentB]]);
    await db.query('DELETE FROM teams WHERE department_id = ANY($1::uuid[])', [[departmentA, departmentB]]);
    await db.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
    await db.query('DELETE FROM departments WHERE id = ANY($1::uuid[])', [[departmentA, departmentB]]);
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('ADMIN_FACE crea equipos sin Chatwoot, el responsable sólo ve su área y OPERADOR no administra', async () => {
    const server = app.getHttpServer();
    const a = await request(server).post('/api/v1/teams').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentId: departmentA, name: 'Mesa A' });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ name: 'Mesa A', departmentId: departmentA, chatwootTeamId: null });
    const b = await request(server).post('/api/v1/teams').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentId: departmentB, name: 'Mesa B' });
    expect(b.status).toBe(201);
    expect((await request(server).get('/api/v1/teams').set('Cookie', cookies['responsable']!)).status).toBe(403);
    expect((await request(server).get(`/api/v1/teams?departmentId=${departmentB}`)
      .set('Cookie', cookies['responsable']!)).status).toBe(403);
    const own = await request(server).get(`/api/v1/teams?departmentId=${departmentA}`)
      .set('Cookie', cookies['responsable']!);
    expect(own.status).toBe(200);
    expect(own.body.items.map((item: { id: string }) => item.id)).toEqual([a.body.id]);
    expect((await request(server).get(`/api/v1/teams/${b.body.id}`)
      .set('Cookie', cookies['responsable']!)).status).toBe(403);
    expect((await request(server).get(`/api/v1/teams/${b.body.id}/members`)
      .set('Cookie', cookies['responsable']!)).status).toBe(403);
    expect((await request(server).get('/api/v1/teams')
      .set('Cookie', cookies['operador']!)).status).toBe(403);
    expect((await request(server).get('/api/v1/teams')).status).toBe(401);
    const db = createDataSource(url);
    await db.initialize();
    try {
      const logs: { metadata: object }[] = await db.query(
        "SELECT metadata FROM audit_logs WHERE action='TEAM_CREATED' AND actor_user_id=$1", [adminId],
      );
      expect(logs).toHaveLength(2);
      expect(logs[0]?.metadata).toEqual({ teamId: a.body.id });
    } finally {
      await db.destroy();
    }
  });

  it('reemplaza integrantes activos, muestra inactivos y quita asociaciones al retirar el área', async () => {
    const server = app.getHttpServer();
    const created = await request(server).post('/api/v1/teams').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentId: departmentA, name: 'Mesa integrantes' });
    expect(created.status).toBe(201);
    const teamId = created.body.id as string;
    const invalid = await request(server).put(`/api/v1/teams/${teamId}/members`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send({ userIds: [userIds[2]] });
    expect(invalid.status).toBe(409);
    expect((await request(server).get(`/api/v1/teams/${teamId}/members`).set('Cookie', cookies['admin']!))
      .body.items).toEqual([]);
    const set = await request(server).put(`/api/v1/teams/${teamId}/members`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send({ userIds: [userIds[1]] });
    expect(set.status).toBe(200);
    expect(set.body.items).toEqual([{ userId: userIds[1], active: true }]);
    expect((await request(server).patch(`/api/v1/users/${userIds[1]}`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send({ active: false })).status).toBe(200);
    expect((await request(server).get(`/api/v1/teams/${teamId}/members`).set('Cookie', cookies['admin']!))
      .body.items).toEqual([{ userId: userIds[1], active: false }]);
    expect((await request(server).patch(`/api/v1/users/${userIds[1]}`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send({ departmentIds: [] })).status).toBe(200);
    expect((await request(server).get(`/api/v1/teams/${teamId}/members`).set('Cookie', cookies['admin']!))
      .body.items).toEqual([]);
  });

  it('rechaza activar un equipo cuya área fue desactivada', async () => {
    const server = app.getHttpServer();
    const created = await request(server).post('/api/v1/teams').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentId: departmentB, name: 'Mesa desactivada' });
    expect(created.status).toBe(201);
    const teamId = created.body.id as string;
    const off = await request(server).patch(`/api/v1/teams/${teamId}`).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ active: false });
    expect(off.status).toBe(200);
    await request(server).patch(`/api/v1/departments/${departmentB}`).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ active: false });
    try {
      expect((await request(server).patch(`/api/v1/teams/${teamId}`)
        .set('Cookie', cookies['admin']!).set('Origin', origin).send({ active: true })).status).toBe(409);
    } finally {
      await request(server).patch(`/api/v1/departments/${departmentB}`)
        .set('Cookie', cookies['admin']!).set('Origin', origin).send({ active: true });
    }
  });

  it('mantiene integrantes si el reemplazo trae duplicados, origen ajeno o equipo inactivo', async () => {
    const server = app.getHttpServer();
    const team = await request(server).post('/api/v1/teams').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentId: departmentA, name: 'Mesa validación' });
    expect(team.status).toBe(201);
    const url = `/api/v1/teams/${team.body.id as string}/members`;
    expect((await request(server).patch(`/api/v1/users/${userIds[2]}`).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentIds: [departmentA] })).status).toBe(200);
    expect((await request(server).patch(`/api/v1/users/${userIds[0]}`).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ departmentIds: [departmentA] })).status).toBe(200);
    expect((await request(server).put(url).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ userIds: [userIds[2], userIds[0]] })).status).toBe(200);
    const unchanged = [userIds[2]!, userIds[0]!].sort().map((userId) => ({ userId, active: true }));
    expect((await request(server).get(url).set('Cookie', cookies['admin']!)).body.items).toEqual(unchanged);
    expect((await request(server).put(url).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ userIds: [userIds[2], userIds[2]] })).status).toBe(409);
    expect((await request(server).put(url).set('Cookie', cookies['admin']!)
      .send({ userIds: [] })).status).toBe(403);
    expect((await request(server).patch(`/api/v1/teams/${team.body.id as string}`).set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ active: false })).status).toBe(200);
    expect((await request(server).put(url).set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ userIds: [] })).status).toBe(409);
    expect((await request(server).get(url).set('Cookie', cookies['admin']!)).body.items).toEqual(unchanged);
  });

  it('rechaza búsquedas de más de 100 caracteres en vez de truncar silenciosamente', async () => {
    expect((await request(app.getHttpServer()).get(`/api/v1/teams?q=${'x'.repeat(101)}`)
      .set('Cookie', cookies['admin']!)).status).toBe(400);
  });
});
