import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { GOOGLE_OAUTH_CLIENT, GoogleIdentity, GoogleOAuthClient } from '../src/auth/google.client';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const email = 'oauth-http@example.invalid';
let identity: GoogleIdentity;
const fake: GoogleOAuthClient = {
  enabled: true,
  authorizationUrl: ({ state, codeChallenge }) =>
    `https://accounts.google.test/auth?state=${state}&code_challenge=${codeChallenge}`,
  exchange: async () => identity,
};

describe('rutas de ingreso con Google', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const seed = createDataSource(url);
    await seed.initialize();
    await seed.runMigrations();
    await seed.query('DELETE FROM users WHERE email=$1', [email]);
    await seed.query('INSERT INTO users(email,password_hash) VALUES($1,NULL)', [email]);
    await seed.query('DELETE FROM oauth_flows');
    await seed.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = 'http://localhost:4200';
    process.env.GOOGLE_CLIENT_ID = 'cliente-ficticio';
    process.env.GOOGLE_CLIENT_SECRET = 'secreto-ficticio';
    process.env.GOOGLE_ALLOWED_DOMAIN = 'example.invalid';
    delete process.env.GOOGLE_REDIRECT_URI;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GOOGLE_OAUTH_CLIENT).useValue(fake)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM users WHERE email=$1', [email]);
    await db.query('DELETE FROM oauth_flows');
    await db.destroy();
    for (const key of ['DATABASE_URL', 'APP_ORIGIN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ALLOWED_DOMAIN']) {
      delete process.env[key];
    }
  });

  it('expone providers y redirige a Google con state', async () => {
    expect((await request(app.getHttpServer()).get('/api/v1/auth/providers')).body).toEqual({ google: true });
    const start = await request(app.getHttpServer()).get('/api/v1/auth/google/start');
    expect(start.status).toBe(302);
    const location = new URL(start.headers.location as string);
    expect(location.origin).toBe('https://accounts.google.test');
    expect(location.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(location.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('completa el flujo, setea cookie y permite consultar me', async () => {
    identity = { sub: 'sub-http', email, emailVerified: true, hostedDomain: 'example.invalid' };
    const start = await request(app.getHttpServer()).get('/api/v1/auth/google/start?returnTo=%2Fsolicitudes');
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const callback = await request(app.getHttpServer())
      .get('/api/v1/auth/google/callback').query({ code: 'codigo', state });
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe('/solicitudes');
    const setCookie = callback.headers['set-cookie'] as unknown;
    const cookie = Array.isArray(setCookie) ? String(setCookie[0]) : String(setCookie);
    expect(cookie).toContain('vv_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/api/v1');
    expect(cookie).toContain('Max-Age=28800');
    expect(cookie).not.toContain('Secure');
    const me = await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);
  });

  it('redirige a login genérico ante state inválido o error de Google', async () => {
    const invalid = await request(app.getHttpServer())
      .get('/api/v1/auth/google/callback').query({ code: 'c', state: 'invalido' });
    expect(invalid.status).toBe(302);
    expect(invalid.headers.location).toBe('/login?error=oauth');
    const denied = await request(app.getHttpServer())
      .get('/api/v1/auth/google/callback').query({ error: 'access_denied' });
    expect(denied.status).toBe(302);
    expect(denied.headers.location).toBe('/login?error=oauth');
  });
});
