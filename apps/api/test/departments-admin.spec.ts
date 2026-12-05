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
const email = 'area-admin@example.invalid';
const memberEmail = 'area-member@example.invalid';
const password = 'clave-de-prueba-ficticia';

describe('administración de áreas', () => {
  let app: INestApplication;
  let adminCookie: string;
  let memberCookie: string;
  let actorId: string;
  let areaId: string;

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    await db.query('DELETE FROM users WHERE email = ANY($1)', [[email, memberEmail]]);
    await db.query("DELETE FROM departments WHERE code IN ('area-admin-test','area-admin-other')");
    await db.query("INSERT INTO roles(code) VALUES ('ADMIN_FACE'),('RESPONSABLE_AREA') ON CONFLICT (code) DO NOTHING");
    for (const [value, role] of [[email, 'ADMIN_FACE'], [memberEmail, 'RESPONSABLE_AREA']]) {
      const rows: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [value, await hash(password)],
      );
      if (value === email) actorId = rows[0]!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2', [rows[0]!.id, role]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    async function login(value: string): Promise<string> {
      const res = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email: value, password });
      expect(res.status).toBe(201);
      const header: unknown = res.headers['set-cookie'];
      return Array.isArray(header) ? header[0] as string : String(header);
    }
    adminCookie = await login(email);
    memberCookie = await login(memberEmail);
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM users WHERE email = ANY($1)', [[email, memberEmail]]);
    await db.query("DELETE FROM departments WHERE code IN ('area-admin-test','area-admin-other')");
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('crea, consulta y modifica un área con auditoría por ID', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/departments')
      .set('Cookie', adminCookie).set('Origin', origin)
      .send({ code: 'area-admin-test', name: 'Área de prueba', description: 'No institucional', displayOrder: 2 });
    expect(res.status).toBe(201);
    areaId = res.body.id as string;
    expect(res.body).toMatchObject({ code: 'area-admin-test', name: 'Área de prueba', displayOrder: 2 });
    const patch = await request(app.getHttpServer()).patch(`/api/v1/departments/${areaId}`)
      .set('Cookie', adminCookie).set('Origin', origin).send({ name: 'Área actualizada' });
    expect(patch.body.name).toBe('Área actualizada');
    const listed = await request(app.getHttpServer()).get('/api/v1/departments?page=1&limit=1&q=area-admin-test')
      .set('Cookie', adminCookie);
    expect(listed.status).toBe(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.total).toBe(1);
    const db = createDataSource(url);
    await db.initialize();
    const logs: { action: string; metadata: Record<string, string> }[] = await db.query(
      "SELECT action,metadata FROM audit_logs WHERE actor_user_id=$1 AND action LIKE 'DEPARTMENT_%' ORDER BY created_at",
      [actorId],
    );
    expect(logs.map((log) => log.action).sort()).toEqual(['DEPARTMENT_CREATED', 'DEPARTMENT_UPDATED']);
    expect(logs.map((log) => log.metadata)).toEqual([{ departmentId: areaId }, { departmentId: areaId }]);
    await db.destroy();
  });

  it('rechaza escritura de responsables, petición sin sesión y origen ajeno', async () => {
    expect((await request(app.getHttpServer()).post('/api/v1/departments').set('Origin', origin)
      .send({ code: 'area-admin-other', name: 'Otra' })).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/api/v1/departments').set('Cookie', memberCookie)
      .set('Origin', origin).send({ code: 'area-admin-other', name: 'Otra' })).status).toBe(403);
    expect((await request(app.getHttpServer()).post('/api/v1/departments').set('Cookie', adminCookie)
      .set('Origin', 'https://evil.invalid').send({ code: 'area-admin-other', name: 'Otra' })).status).toBe(403);
  });

  it('rechaza código repetido sin crear otra área y no filtra áreas a responsables', async () => {
    expect((await request(app.getHttpServer()).post('/api/v1/departments').set('Cookie', adminCookie)
      .set('Origin', origin).send({ code: 'area-admin-test', name: 'Duplicada' })).status).toBe(409);
    expect((await request(app.getHttpServer()).get('/api/v1/departments')
      .set('Cookie', memberCookie)).status).toBe(403);
  });
});
