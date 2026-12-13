import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { GOOGLE_CONFIG, GOOGLE_OAUTH_CLIENT, GoogleIdentity, GoogleOAuthClient } from '../src/auth/google.client';
import { OAuthService } from '../src/auth/oauth.service';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const emails = {
  active: 'oauth-active@example.invalid',
  inactive: 'oauth-inactive@example.invalid',
  missing: 'oauth-missing@example.invalid',
  linked: 'oauth-linked@example.invalid',
  local: 'oauth-local-super@example.invalid',
};
let identity: GoogleIdentity;
const fake: GoogleOAuthClient = {
  enabled: true,
  authorizationUrl: ({ state, codeChallenge }) =>
    `https://accounts.google.test/auth?state=${state}&code_challenge=${codeChallenge}`,
  exchange: async () => identity,
};

describe('servicio de ingreso con Google', () => {
  let moduleRef: TestingModule;
  let service: OAuthService;
  let db: ReturnType<typeof createDataSource>;

  beforeAll(async () => {
    const seed = createDataSource(url);
    await seed.initialize();
    await seed.runMigrations();
    await seed.query('DELETE FROM users WHERE email = ANY($1)', [Object.values(emails)]);
    await seed.query("INSERT INTO roles(code) VALUES('SUPERADMIN') ON CONFLICT(code) DO NOTHING");
    await seed.query(
      'INSERT INTO users(email,password_hash,active) VALUES($1,$2,true),($3,NULL,false),($4,NULL,true),($5,NULL,true)',
      [emails.active, await hash('clave-local-123456'), emails.inactive, emails.linked, emails.local],
    );
    await seed.query("UPDATE users SET google_sub='otro-sub' WHERE email=$1", [emails.linked]);
    await seed.query(
      "INSERT INTO user_roles(user_id,role_id) SELECT u.id,r.id FROM users u, roles r WHERE u.email=$1 AND r.code='SUPERADMIN'",
      [emails.local],
    );
    await seed.query('DELETE FROM oauth_flows');
    await seed.destroy();

    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = 'http://localhost:4200';
    process.env.GOOGLE_CLIENT_ID = 'cliente-ficticio';
    process.env.GOOGLE_CLIENT_SECRET = 'secreto-ficticio';
    process.env.GOOGLE_ALLOWED_DOMAIN = 'example.invalid';
    delete process.env.GOOGLE_REDIRECT_URI;

    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GOOGLE_OAUTH_CLIENT).useValue(fake)
      .compile();
    await moduleRef.init();
    service = moduleRef.get(OAuthService);
    db = createDataSource(url);
    await db.initialize();
    expect(moduleRef.get(GOOGLE_CONFIG)).toMatchObject({ allowedDomain: 'example.invalid' });
  });

  afterAll(async () => {
    await db?.destroy();
    await moduleRef?.close();
    const cleanup = createDataSource(url);
    await cleanup.initialize();
    await cleanup.query('DELETE FROM users WHERE email = ANY($1)', [Object.values(emails)]);
    await cleanup.query('DELETE FROM oauth_flows');
    await cleanup.destroy();
    for (const key of ['DATABASE_URL', 'APP_ORIGIN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ALLOWED_DOMAIN']) {
      delete process.env[key];
    }
  });

  const flow = async (email = emails.active, sub = 'google-sub-active') => {
    identity = { sub, email, emailVerified: true, hostedDomain: 'example.invalid' };
    const created = await service.begin('/', `ip-${sub}`);
    return created.state;
  };

  it('vincula google_sub en el primer ingreso y crea sesión', async () => {
    const state = await flow();
    const result = await service.complete({ code: 'codigo', state, clientIp: 'ip-happy' });
    expect(result.returnTo).toBe('/');
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows: { google_sub: string }[] = await db.query('SELECT google_sub FROM users WHERE email=$1', [emails.active]);
    expect(rows[0]?.google_sub).toBe('google-sub-active');
    const user: { id: string }[] = await db.query('SELECT id FROM users WHERE email=$1', [emails.active]);
    const session = await moduleRef.get(AuthService).userForToken(result.token);
    expect(session.id).toBe(user[0]!.id);
  });

  it('rechaza state inválido o reutilizado', async () => {
    await expect(service.complete({ code: 'c', state: 'invalido', clientIp: 'ip-state' })).rejects.toThrow();
    const state = await flow(emails.active, 'google-sub-active');
    await service.complete({ code: 'c', state, clientIp: 'ip-reuse' });
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-reuse-2' })).rejects.toThrow();
  });

  it('rechaza correo no verificado, dominio ajeno o usuario no pre-alta', async () => {
    let state = await flow(emails.active, 'google-sub-active');
    identity = { sub: 's1', email: emails.active, emailVerified: false, hostedDomain: 'example.invalid' };
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-unverified' })).rejects.toThrow();
    state = await flow('persona@gmail.com', 's2');
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-domain' })).rejects.toThrow();
    state = await flow('nadie@example.invalid', 's3');
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-missing' })).rejects.toThrow();
  });

  it('rechaza usuario inactivo y sub vinculado a otra cuenta', async () => {
    let state = await flow(emails.inactive, 'google-sub-inactive');
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-inactive' })).rejects.toThrow();
    state = await flow(emails.linked, 'google-sub-linked-try');
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-conflict' })).rejects.toThrow();
  });

  it('audita solo códigos de motivo, sin correo ni sub', async () => {
    const rows: { action: string; metadata: unknown }[] = await db.query(
      "SELECT action,metadata FROM audit_logs WHERE action='OAUTH_LOGIN_FAILURE' ORDER BY created_at DESC LIMIT 20",
    );
    expect(rows.length).toBeGreaterThan(0);
    const raw = JSON.stringify(rows);
    expect(raw).not.toContain('@example.invalid');
    expect(raw).not.toContain('google-sub');
    expect(rows.some((row) => JSON.stringify(row.metadata).includes('reason'))).toBe(true);
  });
});
