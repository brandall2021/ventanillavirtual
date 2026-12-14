import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';
import { sessionCookie } from './session.helper';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const prefix = 'vv-users-admin-';
const existing = [`${prefix}super@example.invalid`, `${prefix}admin@example.invalid`];
const newEmail = `${prefix}operador@example.invalid`;
const password = 'contraseña-ficticia-local';

describe('administración de usuarios', () => {
  let app: INestApplication;
  let superCookie: string;
  let adminCookie: string;
  let superId: string;
  let areaId: string;
  let createdId: string;
  const cookie = (response: request.Response): string => {
    const header: unknown = response.headers['set-cookie'];
    return Array.isArray(header) ? header[0] as string : String(header);
  };

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    await db.query('DELETE FROM users WHERE email = ANY($1)', [[...existing, newEmail, `${prefix}invalid@example.invalid`]]);
    await db.query("DELETE FROM departments WHERE code='vv-users-admin-area'");
    const area: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('vv-users-admin-area','Área ficticia') RETURNING id",
    );
    areaId = area[0]!.id;
    await db.query("INSERT INTO roles(code) VALUES('SUPERADMIN'),('ADMIN_FACE'),('OPERADOR'),('RESPONSABLE_AREA') ON CONFLICT(code) DO NOTHING");
    for (const [email, role] of existing.map((value, i) => [value, i === 0 ? 'SUPERADMIN' : 'ADMIN_FACE'] as const)) {
      const rows: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (role === 'SUPERADMIN') superId = rows[0]!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2', [rows[0]!.id, role]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    const login = async (email: string) => request(app.getHttpServer()).post('/api/v1/auth/login')
      .set('Origin', origin).send({ email, password });
    superCookie = cookie(await login(existing[0]!));
    adminCookie = await sessionCookie(url, existing[1]!);
  });
  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM users WHERE email = ANY($1)', [[...existing, newEmail, `${prefix}invalid@example.invalid`]]);
    await db.query("DELETE FROM departments WHERE code='vv-users-admin-area'");
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('crea un OPERADOR, lista sin hash y audita solo IDs', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/users')
      .set('Cookie', adminCookie).set('Origin', origin).send({
        email: newEmail.toUpperCase(), firstName: 'Eva', lastName: 'Prueba',
        password, departmentIds: [areaId],
      });
    expect(created.status).toBe(201);
    createdId = created.body.id as string;
    expect(created.body).toMatchObject({ email: newEmail, roles: ['OPERADOR'], departmentIds: [areaId] });
    expect(JSON.stringify(created.body)).not.toContain('password');
    const listed = await request(app.getHttpServer()).get('/api/v1/users?page=1&limit=5&q=vv-users-admin-operador')
      .set('Cookie', adminCookie);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].id).toBe(createdId);
    expect(JSON.stringify(listed.body)).not.toContain('password');
    const db = createDataSource(url);
    await db.initialize();
    const audit: { metadata: unknown }[] = await db.query(
      "SELECT metadata FROM audit_logs WHERE action='USER_CREATED' AND metadata->>'userId'=$1", [createdId],
    );
    expect(audit).toEqual([{ metadata: { userId: createdId } }]);
    await db.destroy();
  });

  it('ADMIN_FACE no puede escalar privilegios ni modificar la cuenta de SUPERADMIN', async () => {
    expect((await request(app.getHttpServer()).post('/api/v1/users').set('Cookie', adminCookie)
      .set('Origin', origin).send({ email: `${prefix}bad@example.invalid`, firstName:'Mal',
        lastName:'Rol', password, role:'SUPERADMIN' })).status).toBe(403);
    expect((await request(app.getHttpServer()).put(`/api/v1/users/${createdId}/role`)
      .set('Cookie', adminCookie).set('Origin', origin).send({ role:'ADMIN_FACE' })).status).toBe(403);
    expect((await request(app.getHttpServer()).patch(`/api/v1/users/${superId}`)
      .set('Cookie', adminCookie).set('Origin', origin).send({ active: false })).status).toBe(403);
  });

  it('SUPERADMIN cambia un rol; no puede quitar al último SUPERADMIN', async () => {
    const changed = await request(app.getHttpServer()).put(`/api/v1/users/${createdId}/role`)
      .set('Cookie', superCookie).set('Origin', origin).send({ role: 'RESPONSABLE_AREA' });
    expect(changed.status).toBe(200);
    expect(changed.body.roles).toEqual(['RESPONSABLE_AREA']);
    expect((await request(app.getHttpServer()).put(`/api/v1/users/${superId}/role`)
      .set('Cookie', superCookie).set('Origin', origin).send({ role: 'OPERADOR' })).status).toBe(409);
    expect((await request(app.getHttpServer()).patch(`/api/v1/users/${superId}`)
      .set('Cookie', superCookie).set('Origin', origin).send({ active: false })).status).toBe(409);
  });

  it('revoca sesiones al desactivar un usuario y devuelve roles en me', async () => {
    const userCookie = await sessionCookie(url, newEmail);
    const me = await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', userCookie);
    expect(me.body.roles).toEqual(['RESPONSABLE_AREA']);
    const patch = await request(app.getHttpServer()).patch(`/api/v1/users/${createdId}`)
      .set('Cookie', adminCookie).set('Origin', origin).send({ active: false });
    expect(patch.status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', userCookie)).status).toBe(401);
  });

  it('rechaza nombres vacíos o áreas ajenas a la organización sin guardar una cuenta', async () => {
    const empty = await request(app.getHttpServer()).post('/api/v1/users')
      .set('Cookie', adminCookie).set('Origin', origin).send({
        email: `${prefix}invalid@example.invalid`, firstName: '  ', lastName: 'Prueba', password,
      });
    expect(empty.status).toBe(400);
    const missingDepartment = await request(app.getHttpServer()).post('/api/v1/users')
      .set('Cookie', adminCookie).set('Origin', origin).send({
        email: `${prefix}invalid@example.invalid`, firstName: 'Eva', lastName: 'Prueba', password,
        departmentIds: ['11111111-1111-4111-8111-111111111111'],
      });
    expect(missingDepartment.status).toBe(400);
    expect((await request(app.getHttpServer()).get('/api/v1/users?q=vv-users-admin-invalid')
      .set('Cookie', adminCookie)).body.total).toBe(0);
  });

  it('impide acceso anónimo, edición sin origen y duplicados; no revela un UUID inexistente', async () => {
    expect((await request(app.getHttpServer()).get('/api/v1/users')).status).toBe(401);
    expect((await request(app.getHttpServer()).get(
      '/api/v1/users/11111111-1111-4111-8111-111111111111',
    ).set('Cookie', adminCookie)).status).toBe(404);
    expect((await request(app.getHttpServer()).patch(`/api/v1/users/${createdId}`)
      .set('Cookie', adminCookie).set('Origin', 'https://fuera.invalid')
      .send({ firstName: 'No' })).status).toBe(403);
    expect((await request(app.getHttpServer()).post('/api/v1/users')
      .set('Cookie', adminCookie).set('Origin', origin).send({
        email: newEmail, firstName: 'Duplicado', lastName: 'Prueba', password,
      })).status).toBe(409);
  });

  it('crea una cuenta Google-only sin contraseña y no la expone', async () => {
    const googleOnly = `${prefix}google-only@example.invalid`;
    const response = await request(app.getHttpServer()).post('/api/v1/users')
      .set('Cookie', superCookie).set('Origin', origin).send({
        email: googleOnly, firstName: 'G', lastName: 'Only', departmentIds: [],
      });
    expect(response.status).toBe(201);
    expect(JSON.stringify(response.body)).not.toContain('password');
    const db = createDataSource(url);
    await db.initialize();
    const rows: { password_hash: string | null }[] = await db.query(
      'SELECT password_hash FROM users WHERE email=$1', [googleOnly],
    );
    expect(rows[0]?.password_hash).toBeNull();
    await db.query('DELETE FROM users WHERE email=$1', [googleOnly]);
    await db.destroy();
  });
});
