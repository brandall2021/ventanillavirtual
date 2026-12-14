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

describe('sesiones de operadores', () => {
  let app: INestApplication;
  let userId: string;
  const email = 'operador-vv@example.invalid';
  const password = 'contraseña-local-123!';
  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    await db.query('DELETE FROM users WHERE email = $1', [email]);
    await db.query("INSERT INTO roles(code) VALUES('SUPERADMIN') ON CONFLICT(code) DO NOTHING");
    const rows: { id: string }[] = await db.query(
      'INSERT INTO users (email,password_hash) VALUES ($1,$2) RETURNING id',
      [email, await hash(password)],
    );
    userId = rows[0]!.id;
    await db.query(
      "INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='SUPERADMIN'",
      [userId],
    );
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM users WHERE email = ANY($1)', [[
      email, 'operador-no-super@example.invalid', 'google-only@example.invalid',
    ]]);
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('rechaza el login local de usuarios sin rol SUPERADMIN', async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM users WHERE email=$1', ['operador-no-super@example.invalid']);
    await db.query('INSERT INTO users(email,password_hash) VALUES($1,$2)', [
      'operador-no-super@example.invalid', await hash(password),
    ]);
    await db.destroy();
    const response = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .set('Origin', origin).send({ email: 'operador-no-super@example.invalid', password });
    expect(response.status).toBe(401);
  });

  it('rechaza el login local de cuentas sin contraseña', async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM users WHERE email=$1', ['google-only@example.invalid']);
    await db.query("INSERT INTO users(email,password_hash) VALUES('google-only@example.invalid',NULL)");
    await db.destroy();
    const response = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .set('Origin', origin).send({ email: 'google-only@example.invalid', password });
    expect(response.status).toBe(401);
  });

  it('rechaza contraseña incorrecta sin revelar si el usuario existe', async () => {
    const badPassword = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin).send({ email, password: 'incorrecta' });
    const unknownEmail = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin).send({ email: 'desconocido@example.invalid', password: 'incorrecta' });
    expect(badPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(badPassword.body.message).toBe(unknownEmail.body.message);
  });

  it('entrega cookie HttpOnly y permite consultar la sesión y revocarla', async () => {
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
    expect(login.status).toBe(201);
    const cookieHeader: unknown = login.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? (cookieHeader[0] as string) : String(cookieHeader);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/api/v1');
    expect(cookie).not.toContain('Path=/api/v1/auth');
    expect((await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie)).body.email).toBe(email);
    expect((await request(app.getHttpServer()).post('/api/v1/auth/logout').set('Cookie', cookie).set('Origin', origin)).status).toBe(201);
    expect((await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('no acepta sesiones de usuarios desactivados', async () => {
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin).send({ email, password });
    const cookieHeader: unknown = login.headers['set-cookie'];
    const cookie = Array.isArray(cookieHeader) ? (cookieHeader[0] as string) : String(cookieHeader);
    const db = createDataSource(url);
    await db.initialize();
    await db.query('UPDATE users SET active=false WHERE id=$1', [userId]);
    expect((await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
    await db.query('UPDATE users SET active=true WHERE id=$1', [userId]);
    await db.destroy();
  });

  it('requiere origen permitido en operaciones POST', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', 'https://sitio-externo.invalid').send({ email, password });
    expect(response.status).toBe(403);
  });

  it('rechaza consultas sin cookie', async () => {
    expect((await request(app.getHttpServer()).get('/api/v1/auth/me')).status).toBe(401);
  });

  it('no acepta datos de ingreso malformados', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .set('Origin', origin).send({ email: 'no-es-email', password: '' });
    expect(response.status).toBe(400);
  });

  it('registra accesos sin copiar credenciales al log de auditoría', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin)
      .send({ email, password: 'clave-ultrasecreta-local' });
    const db = createDataSource(url);
    await db.initialize();
    const rows: { action: string; metadata: unknown }[] = await db.query(
      "SELECT action,metadata FROM audit_logs WHERE action='LOGIN_FAILURE' ORDER BY created_at DESC LIMIT 1",
    );
    expect(rows[0]?.action).toBe('LOGIN_FAILURE');
    expect(JSON.stringify(rows[0]?.metadata)).not.toContain('clave-ultrasecreta-local');
    await db.destroy();
  });

  it('limita intentos de acceso repetidos', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin)
        .send({ email: 'fuerza-bruta@example.invalid', password: 'incorrecta' });
      statuses.push(response.status);
    }
    expect(statuses).toContain(429);
  });
});
