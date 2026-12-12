# Ingreso con Google (OAuth) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir el ingreso con cuentas institucionales de Google a usuarios pre-alta, dejando el login local solo como break-glass de SUPERADMIN.

**Architecture:** NestJS expone `start`/`callback` OAuth con state+PKCE persistidos en PostgreSQL; `google-auth-library` valida el ID token. Al volver, se vincula `google_sub` la primera vez y se crea la misma sesión de BD que ya usa el login local. Angular muestra un botón de Google en `/login` y conserva el formulario local oculto en `/login/local`.

**Tech Stack:** Node 22, NestJS 11, TypeORM 0.3, PostgreSQL 16, `google-auth-library@^11.4.0`, Angular 20 + Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-google-oauth-design.md`

**Prerrequisito ya aplicado (`c3d1e57`):** nginx conserva `/api/v1` al proxyear y
solo quita `/api` para `/health` y `/ready`. Sin ese arreglo, el callback
`/api/v1/auth/google/callback` devolvía `404` en staging.

## Global Constraints

- BasicAuth de Traefik **no se retira**; Google OAuth es login de aplicación.
- Sin auto-registro: el usuario debe existir y estar activo.
- Login local acepta solo `SUPERADMIN` activo con contraseña.
- Solo dominio institucional configurado en `GOOGLE_ALLOWED_DOMAIN`.
- `users.password_hash` nullable; nunca devolverlo por API.
- Secretos solo en Dokploy/gestor; jamás en Git, tests, logs ni chat.
- Errores OAuth genéricos; auditoría solo con códigos de motivo.
- No usar datos reales ni credenciales institucionales en tests.
- Antes de cada push, confirmar rama destino con el custodio.

---

### Task 1: Migración de datos OAuth

**Files:**
- Create: `database/migrations/oauth.migration.ts`
- Modify: `apps/api/src/database/data-source.ts`
- Test: `apps/api/test/oauth-migration.spec.ts`

**Interfaces:**
- Produces: tabla `oauth_flows(state_hash, code_verifier, return_to, created_at, expires_at, consumed_at)`; columna `users.google_sub`; índice único `users_google_sub_unique`; `users.password_hash` nullable.

- [ ] **Step 1: Write the failing test**

```ts
// apps/api/test/oauth-migration.spec.ts
import { describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('migración de ingreso con Google', () => {
  it('agrega google_sub, permite contraseña nula y crea oauth_flows', async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.runMigrations();
      const cols: { column_name: string; is_nullable: string }[] = await db.query(
        `SELECT column_name,is_nullable FROM information_schema.columns
         WHERE table_name='users' AND column_name IN ('google_sub','password_hash')
         ORDER BY column_name`,
      );
      expect(cols).toEqual([
        { column_name: 'google_sub', is_nullable: 'YES' },
        { column_name: 'password_hash', is_nullable: 'YES' },
      ]);
      const idx: { indexname: string }[] = await db.query(
        "SELECT indexname FROM pg_indexes WHERE tablename='users' AND indexname='users_google_sub_unique'",
      );
      expect(idx).toHaveLength(1);
      const flows: { name: string | null }[] = await db.query(
        "SELECT to_regclass('public.oauth_flows')::text AS name",
      );
      expect(flows[0]?.name).toBe('oauth_flows');
      const inserted: { id: string }[] = await db.query(
        "INSERT INTO users(email,password_hash) VALUES('oauth-migration@example.invalid',NULL) RETURNING id",
      );
      expect(inserted[0]?.id).toBeTruthy();
      await db.query('DELETE FROM users WHERE id=$1', [inserted[0]!.id]);
    } finally {
      await db.destroy();
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/api && npm test -- oauth-migration`
Expected: FAIL (columna `google_sub` inexistente o `password_hash` NOT NULL).

- [ ] **Step 3: Write the migration**

```ts
// database/migrations/oauth.migration.ts
import { MigrationInterface, QueryRunner } from 'typeorm';

export class OAuthMigration2026121200007 implements MigrationInterface {
  name = 'OAuthMigration2026121200007';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN google_sub text');
    await queryRunner.query(
      'CREATE UNIQUE INDEX users_google_sub_unique ON users (google_sub) WHERE google_sub IS NOT NULL',
    );
    await queryRunner.query('ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL');
    await queryRunner.query(`
      CREATE TABLE oauth_flows (
        state_hash char(64) PRIMARY KEY,
        code_verifier text NOT NULL,
        return_to text,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz
      )
    `);
    await queryRunner.query('CREATE INDEX oauth_flows_expires_at_idx ON oauth_flows (expires_at)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Solo para base vacía/local: falla si existen usuarios sin contraseña.
    await queryRunner.query('DROP TABLE oauth_flows');
    await queryRunner.query('DROP INDEX users_google_sub_unique');
    await queryRunner.query('ALTER TABLE users DROP COLUMN google_sub');
    await queryRunner.query('ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL');
  }
}
```

- [ ] **Step 4: Register the migration**

En `apps/api/src/database/data-source.ts`: importar `OAuthMigration2026121200007` y agregarla al final del arreglo `migrations`.

- [ ] **Step 5: Run test to verify it passes**

Run: `cd apps/api && npm test -- oauth-migration`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add database/migrations/oauth.migration.ts apps/api/src/database/data-source.ts apps/api/test/oauth-migration.spec.ts
git commit -m "feat(auth): migración para ingreso con Google"
```

---

### Task 2: Configuración validada de Google

**Files:**
- Modify: `apps/api/src/config/env.ts`
- Test: `apps/api/test/config.spec.ts`

**Interfaces:**
- Produces: `GoogleConfig { clientId; clientSecret; allowedDomain; redirectUri }`; `RuntimeConfig.google: GoogleConfig | null`; `validateEnv` valida el set completo o lo deshabilita.

- [ ] **Step 1: Write the failing tests**

Agregar a `apps/api/test/config.spec.ts`:

```ts
it('deshabilita Google sin variables y exige el set completo', () => {
  const base = { DATABASE_URL: validDb, APP_ORIGIN: 'http://localhost:4200' };
  expect(validateEnv(base).google).toBeNull();
  expect(() => validateEnv({ ...base, GOOGLE_CLIENT_ID: 'id' })).toThrow();
  expect(() => validateEnv({
    ...base, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secreto',
  })).toThrow();
});

it('normaliza el dominio y calcula el redirect por defecto', () => {
  const config = validateEnv({
    DATABASE_URL: validDb,
    APP_ORIGIN: 'https://vvirtual.face-unt.ar',
    NODE_ENV: 'production',
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secreto',
    GOOGLE_ALLOWED_DOMAIN: 'Face.UNT.edu.ar',
  }).google;
  expect(config).toEqual({
    clientId: 'id',
    clientSecret: 'secreto',
    allowedDomain: 'face.unt.edu.ar',
    redirectUri: 'https://vvirtual.face-unt.ar/api/v1/auth/google/callback',
  });
});

it('rechaza redirect de otro origen o HTTP en producción', () => {
  const base = {
    DATABASE_URL: validDb,
    APP_ORIGIN: 'https://vvirtual.face-unt.ar',
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secreto',
    GOOGLE_ALLOWED_DOMAIN: 'face.unt.edu.ar',
  };
  expect(() => validateEnv({
    ...base, NODE_ENV: 'production', GOOGLE_REDIRECT_URI: 'http://vvirtual.face-unt.ar/api/v1/auth/google/callback',
  })).toThrow();
  expect(() => validateEnv({
    ...base, GOOGLE_REDIRECT_URI: 'https://otro.example.invalid/api/v1/auth/google/callback',
  })).toThrow();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd apps/api && npm test -- config`
Expected: FAIL (`google` no existe / no valida).

- [ ] **Step 3: Implement config**

```ts
// apps/api/src/config/env.ts: reemplazar la interfaz RuntimeConfig existente.
export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  allowedDomain: string;
  redirectUri: string;
}

export interface RuntimeConfig {
  databaseUrl: string;
  appOrigin: string;
  exposeDocs: boolean;
  google: GoogleConfig | null;
}

function readGoogleConfig(env: NodeJS.ProcessEnv, appOrigin?: string): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const allowedDomain = (env.GOOGLE_ALLOWED_DOMAIN?.trim() ?? '').toLowerCase();
  const explicitRedirect = env.GOOGLE_REDIRECT_URI?.trim() ?? '';
  if (!clientId && !clientSecret && !allowedDomain && !explicitRedirect) return null;
  if (!clientId || !clientSecret || !allowedDomain) {
    throw new Error('Configuración de Google OAuth incompleta');
  }
  if (!appOrigin) throw new Error('APP_ORIGIN es obligatorio para Google OAuth');
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(allowedDomain)) {
    throw new Error('GOOGLE_ALLOWED_DOMAIN inválido');
  }
  let redirect: URL;
  try {
    redirect = new URL(explicitRedirect || `${appOrigin}/api/v1/auth/google/callback`);
  } catch {
    throw new Error('GOOGLE_REDIRECT_URI inválido');
  }
  if (redirect.origin !== appOrigin) {
    throw new Error('GOOGLE_REDIRECT_URI debe pertenecer a APP_ORIGIN');
  }
  if (env.NODE_ENV === 'production' && redirect.protocol !== 'https:') {
    throw new Error('GOOGLE_REDIRECT_URI debe ser HTTPS en producción');
  }
  return { clientId, clientSecret, allowedDomain, redirectUri: redirect.toString() };
}

// Exportada para que el módulo de auth no dependa de DATABASE_URL en tests de salud.
export function googleConfigFromEnv(env: NodeJS.ProcessEnv): GoogleConfig | null {
  return readGoogleConfig(env, env.APP_ORIGIN);
}
```

Y al final de `validateEnv`, antes del `return`:

```ts
const google = readGoogleConfig(env, env.APP_ORIGIN);
return { databaseUrl: env.DATABASE_URL, appOrigin: env.APP_ORIGIN, exposeDocs, google };
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd apps/api && npm test -- config`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/config/env.ts apps/api/test/config.spec.ts
git commit -m "feat(auth): validar configuración de Google OAuth"
```

---

### Task 3: Almacén de flujos OAuth (state + PKCE)

**Files:**
- Create: `apps/api/src/auth/oauth-flow.store.ts`
- Test: `apps/api/test/oauth-flow.spec.ts`

**Interfaces:**
- Produces:
  - `OAuthFlowStore.create(returnTo: string | null): Promise<{ state: string; codeChallenge: string }>`
  - `OAuthFlowStore.consume(state: string): Promise<{ codeVerifier: string; returnTo: string | null }>`
  - `safeReturnTo(value: unknown): string | null`

- [ ] **Step 1: Write the failing tests**

```ts
// apps/api/test/oauth-flow.spec.ts
import { Test, TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OAuthFlowStore, safeReturnTo } from '../src/auth/oauth-flow.store';
import { DatabaseService } from '../src/database/database.service';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('flujos OAuth', () => {
  let moduleRef: TestingModule;
  let store: OAuthFlowStore;
  let db: DatabaseService;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    moduleRef = await Test.createTestingModule({ providers: [DatabaseService, OAuthFlowStore] }).compile();
    await moduleRef.init();
    store = moduleRef.get(OAuthFlowStore);
    db = moduleRef.get(DatabaseService);
    await db.connection().runMigrations();
    await db.connection().query('DELETE FROM oauth_flows');
  });

  afterAll(async () => {
    await db?.connection().query('DELETE FROM oauth_flows');
    await moduleRef?.close();
    delete process.env.DATABASE_URL;
  });

  it('crea state+PKCE y consume una sola vez', async () => {
    const { state, codeChallenge } = await store.create('/solicitudes');
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await store.consume(state)).toMatchObject({ returnTo: '/solicitudes' });
    await expect(store.consume(state)).rejects.toThrow();
  });

  it('rechaza flujos vencidos', async () => {
    const { state } = await store.create('/');
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(state).digest('hex');
    await db.connection().query("UPDATE oauth_flows SET expires_at=now()-interval '1 minute' WHERE state_hash=$1", [hash]);
    await expect(store.consume(state)).rejects.toThrow();
  });

  it('solo acepta rutas relativas como returnTo', () => {
    expect(safeReturnTo('/solicitudes/1')).toBe('/solicitudes/1');
    expect(safeReturnTo('//evil.example')).toBeNull();
    expect(safeReturnTo('/\\evil.example')).toBeNull();
    expect(safeReturnTo('https://evil.example')).toBeNull();
    expect(safeReturnTo('/ruta\nLocation: https://evil.example')).toBeNull();
    expect(safeReturnTo('')).toBeNull();
    expect(safeReturnTo(undefined)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/api && npm test -- oauth-flow`
Expected: FAIL (módulo no existe).

- [ ] **Step 3: Implement the store**

```ts
// apps/api/src/auth/oauth-flow.store.ts
import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')
    || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value) || value.length > 200) {
    return null;
  }
  return value;
}

@Injectable()
export class OAuthFlowStore {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async create(returnTo: string | null): Promise<{ state: string; codeChallenge: string }> {
    const state = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    await this.database.connection().query(
      "DELETE FROM oauth_flows WHERE expires_at < now() - interval '1 hour'",
    );
    await this.database.connection().query(
      `INSERT INTO oauth_flows (state_hash, code_verifier, return_to, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')`,
      [sha256(state), codeVerifier, returnTo],
    );
    return { state, codeChallenge };
  }

  async consume(state: string): Promise<{ codeVerifier: string; returnTo: string | null }> {
    const rows: { code_verifier: string; return_to: string | null }[] = await this.database.connection().query(
      `UPDATE oauth_flows SET consumed_at=now()
       WHERE state_hash=$1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING code_verifier, return_to`,
      [sha256(state)],
    );
    if (!rows[0]) throw new UnauthorizedException('Flujo OAuth inválido');
    return { codeVerifier: rows[0].code_verifier, returnTo: rows[0].return_to };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd apps/api && npm test -- oauth-flow`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/auth/oauth-flow.store.ts apps/api/test/oauth-flow.spec.ts
git commit -m "feat(auth): flujos OAuth con state y PKCE en base"
```

---

### Task 4: Cliente de Google

**Files:**
- Create: `apps/api/src/auth/google.client.ts`
- Modify: `package.json` (dependencia en el workspace API), `apps/api/package.json`
- Test: `apps/api/test/google-client.spec.ts`

**Interfaces:**
- Produces:
  - tokens `GOOGLE_CONFIG` y `GOOGLE_OAUTH_CLIENT`
  - `GoogleIdentity { sub; email; emailVerified; hostedDomain }`
  - `GoogleOAuthClient { enabled; authorizationUrl(input); exchange(code, verifier) }`
  - `GoogleOAuthClientImpl`

- [ ] **Step 1: Install dependency**

Run: `cd /root/ventanillavirtual && npm install --workspace apps/api google-auth-library@^11.4.0`
Expected: agrega la dependencia al `apps/api/package.json` y al lockfile.

- [ ] **Step 2: Write the failing test**

```ts
// apps/api/test/google-client.spec.ts
import { describe, expect, it } from 'vitest';
import { GoogleOAuthClientImpl } from '../src/auth/google.client';

describe('cliente de Google', () => {
  const config = {
    clientId: 'cliente-ficticio',
    clientSecret: 'secreto-ficticio',
    allowedDomain: 'face.unt.edu.ar',
    redirectUri: 'http://localhost:4200/api/v1/auth/google/callback',
  };

  it('arma la URL con PKCE, dominio sugerido y selección de cuenta', () => {
    const client = new GoogleOAuthClientImpl(config);
    const url = new URL(client.authorizationUrl({ state: 'estado', codeChallenge: 'desafio' }));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('client_id')).toBe('cliente-ficticio');
    expect(url.searchParams.get('redirect_uri')).toBe(config.redirectUri);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('state')).toBe('estado');
    expect(url.searchParams.get('code_challenge')).toBe('desafio');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('hd')).toBe('face.unt.edu.ar');
    expect(url.searchParams.get('prompt')).toBe('select_account');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd apps/api && npm test -- google-client`
Expected: FAIL (módulo no existe).

- [ ] **Step 4: Implement the adapter**

```ts
// apps/api/src/auth/google.client.ts
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { GoogleConfig } from '../config/env';

export const GOOGLE_CONFIG = Symbol('GOOGLE_CONFIG');
export const GOOGLE_OAUTH_CLIENT = Symbol('GOOGLE_OAUTH_CLIENT');

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  hostedDomain: string | null;
}

export interface GoogleOAuthClient {
  readonly enabled: boolean;
  authorizationUrl(input: { state: string; codeChallenge: string }): string;
  exchange(code: string, codeVerifier: string): Promise<GoogleIdentity>;
}

export class GoogleOAuthClientImpl implements GoogleOAuthClient {
  readonly enabled = true;
  private readonly oauth: OAuth2Client;

  constructor(private readonly config: GoogleConfig) {
    this.oauth = new OAuth2Client({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
    });
  }

  authorizationUrl(input: { state: string; codeChallenge: string }): string {
    return this.oauth.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      state: input.state,
      code_challenge: input.codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      hd: this.config.allowedDomain,
      prompt: 'select_account',
    });
  }

  async exchange(code: string, codeVerifier: string): Promise<GoogleIdentity> {
    const { tokens } = await this.oauth.getToken({
      code,
      codeVerifier,
      redirect_uri: this.config.redirectUri,
    });
    if (!tokens.id_token) throw new Error('Google no devolvió ID token');
    const ticket = await this.oauth.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.config.clientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email) throw new Error('ID token incompleto');
    return {
      sub: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
      hostedDomain: payload.hd ?? null,
    };
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd apps/api && npm test -- google-client`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/package.json package-lock.json apps/api/src/auth/google.client.ts apps/api/test/google-client.spec.ts
git commit -m "feat(auth): cliente OAuth oficial de Google"
```

---

### Task 5: Servicio OAuth y sesión

**Files:**
- Create: `apps/api/src/auth/oauth.service.ts`
- Modify: `apps/api/src/auth/auth.service.ts` (extraer `createSession`)
- Modify: `apps/api/src/audit/audit.service.ts` (acciones y metadata)
- Modify: `apps/api/src/auth/auth.module.ts`
- Test: `apps/api/test/oauth.spec.ts`

**Interfaces:**
- Consumes: `OAuthFlowStore`, `GoogleOAuthClient`, `GoogleConfig`, `AuthService.createSession`.
- Produces:
  - `OAuthService.enabled(): boolean`
  - `OAuthService.begin(returnTo: unknown, clientIp: string): Promise<{ state; codeChallenge }>`
  - `OAuthService.authorizationUrl(state, codeChallenge): string`
  - `OAuthService.complete(input): Promise<{ token: string; returnTo: string }>`
  - `AuthService.createSession(userId: string): Promise<string>`
  - `AuditAction` y `AuditService.record(action, actorId, metadata?)`

- [ ] **Step 1: Write the failing tests**

```ts
// apps/api/test/oauth.spec.ts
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
  active: 'oauth-active@face.unt.edu.ar',
  inactive: 'oauth-inactive@face.unt.edu.ar',
  missing: 'oauth-missing@face.unt.edu.ar',
  linked: 'oauth-linked@face.unt.edu.ar',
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
    process.env.GOOGLE_ALLOWED_DOMAIN = 'face.unt.edu.ar';
    delete process.env.GOOGLE_REDIRECT_URI;

    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GOOGLE_OAUTH_CLIENT).useValue(fake)
      .compile();
    await moduleRef.init();
    service = moduleRef.get(OAuthService);
    db = createDataSource(url);
    await db.initialize();
    expect(moduleRef.get(GOOGLE_CONFIG)).toMatchObject({ allowedDomain: 'face.unt.edu.ar' });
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
    identity = { sub, email, emailVerified: true, hostedDomain: 'face.unt.edu.ar' };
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
    identity = { sub: 's1', email: emails.active, emailVerified: false, hostedDomain: 'face.unt.edu.ar' };
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-unverified' })).rejects.toThrow();
    state = await flow('persona@gmail.com', 's2');
    await expect(service.complete({ code: 'c', state, clientIp: 'ip-domain' })).rejects.toThrow();
    state = await flow('nadie@face.unt.edu.ar', 's3');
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
    expect(raw).not.toContain('@face.unt.edu.ar');
    expect(raw).not.toContain('google-sub');
    expect(rows.some((row) => JSON.stringify(row.metadata).includes('reason'))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/api && npm test -- oauth.spec`
Expected: FAIL (módulos/servicios no existen).

- [ ] **Step 3: Extend audit service**

```ts
// apps/api/src/audit/audit.service.ts
export type AuditAction =
  | 'LOGIN_SUCCESS' | 'LOGIN_FAILURE' | 'LOGOUT'
  | 'OAUTH_LOGIN_SUCCESS' | 'OAUTH_LOGIN_FAILURE' | 'OAUTH_LINK';

async record(
  action: AuditAction,
  actorId: string | null,
  metadata: Record<string, string> = {},
): Promise<void> {
  await this.database.connection().query(
    'INSERT INTO audit_logs (actor_user_id, action, metadata) VALUES ($1, $2, $3)',
    [actorId, action, JSON.stringify(metadata)],
  );
}
```

- [ ] **Step 4: Extract session creation**

En `AuthService`, agregar:

```ts
async createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await this.database.connection().query(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '8 hours')",
    [userId, this.tokenHash(token)],
  );
  return token;
}
```

Y en `login`, reemplazar la creación inline por `const token = await this.createSession(user.id);`.
Cambiar `UserRow.password_hash` a `string | null`.

- [ ] **Step 5: Implement OAuthService**

```ts
// apps/api/src/auth/oauth.service.ts
import { createHash } from 'node:crypto';
import {
  HttpException, HttpStatus, Inject, Injectable, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { GoogleConfig } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { AuthService } from './auth.service';
import { GOOGLE_CONFIG, GOOGLE_OAUTH_CLIENT, GoogleIdentity, GoogleOAuthClient } from './google.client';
import { OAuthFlowStore, safeReturnTo } from './oauth-flow.store';

type UserRow = { id: string; active: boolean; google_sub: string | null };

@Injectable()
export class OAuthService {
  private readonly attempts = new Map<string, { count: number; expiresAt: number }>();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(OAuthFlowStore) private readonly flows: OAuthFlowStore,
    @Inject(GOOGLE_CONFIG) private readonly config: GoogleConfig | null,
    @Inject(GOOGLE_OAUTH_CLIENT) private readonly google: GoogleOAuthClient | null,
  ) {}

  enabled(): boolean {
    return this.google !== null && this.config !== null;
  }

  async begin(returnTo: unknown, clientIp: string): Promise<{ state: string; codeChallenge: string }> {
    this.limit(clientIp);
    if (!this.enabled()) throw new ServiceUnavailableException('Ingreso con Google no configurado');
    return this.flows.create(safeReturnTo(returnTo));
  }

  authorizationUrl(state: string, codeChallenge: string): string {
    if (!this.google) throw new ServiceUnavailableException('Ingreso con Google no configurado');
    return this.google.authorizationUrl({ state, codeChallenge });
  }

  async complete(input: { code: string; state: string; clientIp: string }): Promise<{ token: string; returnTo: string }> {
    this.limit(input.clientIp);
    const config = this.config;
    const google = this.google;
    if (!config || !google) {
      throw new ServiceUnavailableException('Ingreso con Google no configurado');
    }
    let flow: { codeVerifier: string; returnTo: string | null };
    try {
      flow = await this.flows.consume(input.state);
    } catch {
      return this.reject('state');
    }
    let identity: GoogleIdentity;
    try {
      identity = await google.exchange(input.code, flow.codeVerifier);
    } catch {
      return this.reject('token');
    }
    const email = identity.email.trim().toLowerCase();
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (!identity.emailVerified) return this.reject('email_unverified');
    if (!email.includes('@') || domain !== config.allowedDomain
      || (identity.hostedDomain !== null && identity.hostedDomain.toLowerCase() !== config.allowedDomain)) {
      return this.reject('domain');
    }

    const linked: UserRow[] = await this.database.connection().query(
      'SELECT id,active,google_sub FROM users WHERE google_sub=$1', [identity.sub],
    );
    let user = linked[0];
    if (!user) {
      const byEmail: UserRow[] = await this.database.connection().query(
        'SELECT id,active,google_sub FROM users WHERE lower(email)=$1', [email],
      );
      user = byEmail[0];
      if (!user) return this.reject('not_provisioned');
      if (!user.active) return this.reject('inactive', user.id);
      if (user.google_sub && user.google_sub !== identity.sub) return this.reject('sub_mismatch', user.id);
      if (!user.google_sub) {
        try {
          const rows: { id: string }[] = await this.database.connection().query(
            'UPDATE users SET google_sub=$2 WHERE id=$1 AND google_sub IS NULL RETURNING id',
            [user.id, identity.sub],
          );
          if (!rows[0]) return this.reject('link_conflict', user.id);
        } catch (error) {
          if (error instanceof QueryFailedError
            && (error.driverError as { code?: string }).code === '23505') {
            return this.reject('link_conflict', user.id);
          }
          throw error;
        }
        await this.audit.record('OAUTH_LINK', user.id);
      }
    }
    if (!user.active) return this.reject('inactive', user.id);
    const token = await this.auth.createSession(user.id);
    await this.audit.record('OAUTH_LOGIN_SUCCESS', user.id);
    return { token, returnTo: flow.returnTo ?? '/' };
  }

  private async reject(reason: string, actorId: string | null = null): Promise<never> {
    await this.audit.record('OAUTH_LOGIN_FAILURE', actorId, { reason });
    throw new UnauthorizedException('No se pudo iniciar sesión');
  }

  private limit(clientIp: string): void {
    const now = Date.now();
    for (const [key, entry] of this.attempts) {
      if (entry.expiresAt <= now) this.attempts.delete(key);
    }
    const key = createHash('sha256').update(`oauth:${clientIp}`).digest('hex');
    const previous = this.attempts.get(key);
    if (previous && previous.count >= 20) {
      throw new HttpException('Demasiados intentos', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.attempts.size >= 10_000 && !previous) {
      throw new HttpException('Demasiados intentos', HttpStatus.TOO_MANY_REQUESTS);
    }
    this.attempts.set(key, {
      count: (previous?.count ?? 0) + 1,
      expiresAt: previous?.expiresAt ?? now + 60_000,
    });
  }
}
```

- [ ] **Step 6: Wire the module**

```ts
// apps/api/src/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { googleConfigFromEnv } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  GOOGLE_CONFIG, GOOGLE_OAUTH_CLIENT, GoogleOAuthClientImpl,
} from './google.client';
import { OAuthFlowStore } from './oauth-flow.store';
import { OAuthService } from './oauth.service';
import { OriginGuard } from './origin.guard';
import { SessionGuard } from './session.guard';

@Module({
  controllers: [AuthController],
  providers: [
    DatabaseService, AuditService, AuthService, OriginGuard, SessionGuard,
    OAuthFlowStore, OAuthService,
    { provide: GOOGLE_CONFIG, useFactory: () => googleConfigFromEnv(process.env) },
    {
      provide: GOOGLE_OAUTH_CLIENT,
      useFactory: (config: ReturnType<typeof googleConfigFromEnv>) =>
        config ? new GoogleOAuthClientImpl(config) : null,
      inject: [GOOGLE_CONFIG],
    },
  ],
  exports: [DatabaseService, AuthService, SessionGuard],
})
export class AuthModule {}
```

- [ ] **Step 7: Run test to verify it passes**

Run: `cd apps/api && npm test -- oauth.spec`
Expected: PASS. Si falla por rate limit entre tests, usar un `clientIp` distinto en cada llamada (ya se hace).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/auth/oauth.service.ts apps/api/src/auth/auth.service.ts apps/api/src/audit/audit.service.ts apps/api/src/auth/auth.module.ts apps/api/test/oauth.spec.ts
git commit -m "feat(auth): servicio de login con Google y vínculo de identidad"
```

---

### Task 6: Rutas HTTP de OAuth

**Files:**
- Create: `apps/api/src/auth/auth-cookie.ts`
- Modify: `apps/api/src/auth/auth.controller.ts`
- Test: `apps/api/test/oauth-http.spec.ts`

**Interfaces:**
- Consumes: `OAuthService`.
- Produces: `GET /api/v1/auth/providers`, `GET /api/v1/auth/google/start`, `GET /api/v1/auth/google/callback`; helpers `setSessionCookie`/`clearSessionCookie`.

- [ ] **Step 1: Write the failing tests**

```ts
// apps/api/test/oauth-http.spec.ts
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
const email = 'oauth-http@face.unt.edu.ar';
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
    process.env.GOOGLE_ALLOWED_DOMAIN = 'face.unt.edu.ar';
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
    identity = { sub: 'sub-http', email, emailVerified: true, hostedDomain: 'face.unt.edu.ar' };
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/api && npm test -- oauth-http`
Expected: FAIL (rutas 404).

- [ ] **Step 3: Implement cookie helpers**

```ts
// apps/api/src/auth/auth-cookie.ts
import { Response } from 'express';

const base = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/api/v1',
};

export function setSessionCookie(response: Response, token: string): void {
  response.cookie('vv_session', token, { ...base, maxAge: 8 * 60 * 60 * 1000 });
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie('vv_session', base);
}
```

- [ ] **Step 4: Add routes and reuse the helpers**

En `AuthController`:

```ts
import { Body, Controller, Get, Inject, Post, Query, Req, Res, UseGuards, ValidationPipe } from '@nestjs/common';
import { Request, Response } from 'express';
import { clearSessionCookie, setSessionCookie } from './auth-cookie';
import { OAuthService } from './oauth.service';

constructor(
  @Inject(AuthService) private readonly auth: AuthService,
  @Inject(OAuthService) private readonly oauth: OAuthService,
) {}

@Get('providers')
providers(): { google: boolean } {
  return { google: this.oauth.enabled() };
}

@Get('google/start')
async googleStart(
  @Query('returnTo') returnTo: string | undefined,
  @Req() request: Request,
  @Res() response: Response,
): Promise<void> {
  const { state, codeChallenge } = await this.oauth.begin(returnTo, request.ip ?? 'unknown');
  response.redirect(302, this.oauth.authorizationUrl(state, codeChallenge));
}

@Get('google/callback')
async googleCallback(
  @Query('code') code: string | undefined,
  @Query('state') state: string | undefined,
  @Query('error') error: string | undefined,
  @Req() request: Request,
  @Res() response: Response,
): Promise<void> {
  if (error || !code || !state) {
    response.redirect(302, '/login?error=oauth');
    return;
  }
  try {
    const { token, returnTo } = await this.oauth.complete({
      code, state, clientIp: request.ip ?? 'unknown',
    });
    setSessionCookie(response, token);
    response.redirect(302, returnTo);
  } catch {
    response.redirect(302, '/login?error=oauth');
  }
}
```

Reemplazar en `login`/`logout` el bloque de cookie por `setSessionCookie(response, token)` y `clearSessionCookie(response)` respectivamente.

- [ ] **Step 5: Run test to verify it passes**

Run: `cd apps/api && npm test -- oauth-http`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/auth/auth-cookie.ts apps/api/src/auth/auth.controller.ts apps/api/test/oauth-http.spec.ts
git commit -m "feat(auth): endpoints de inicio y callback de Google"
```

---

### Task 7: Login local solo break-glass

**Files:**
- Modify: `apps/api/src/auth/auth.service.ts`
- Create: `apps/api/test/session.helper.ts`
- Test: `apps/api/test/auth.spec.ts` y las 14 suites de integración que hoy inician sesión como rol no SUPERADMIN (ver Step 5).

**Interfaces:**
- Consumes: roles `SUPERADMIN`.
- Produces: `POST /auth/login` rechaza no-SUPERADMIN y usuarios sin contraseña con `401` genérico; `sessionCookie(url, email)` para bootstrap de sesiones en tests de autorización.

- [ ] **Step 1: Update the existing fixture and add failing tests**

En `apps/api/test/auth.spec.ts`:
- Al crear el usuario de prueba, insertar el rol y vincularlo:

```ts
await db.query("INSERT INTO roles(code) VALUES('SUPERADMIN') ON CONFLICT(code) DO NOTHING");
const rows: { id: string }[] = await db.query(
  'INSERT INTO users (email,password_hash) VALUES ($1,$2) RETURNING id',
  [email, await hash(password)],
);
await db.query(
  "INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='SUPERADMIN'",
  [rows[0]!.id],
);
```

- Agregar tests:

```ts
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
```

- En `afterAll`, reemplazar el `DELETE FROM users WHERE id=$1` por un borrado
  por correo que incluya las cuentas nuevas:

```ts
await db.query('DELETE FROM users WHERE email = ANY($1)', [[
  email, 'operador-no-super@example.invalid', 'google-only@example.invalid',
]]);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/api && npm test -- auth.spec`
Expected: FAIL (el usuario no-SUPERADMIN puede ingresar).

- [ ] **Step 3: Implement the restriction**

En `AuthService.login`, después de `const matches = ...`:

```ts
if (user?.active && matches) {
  const superRows: { id: string }[] = await this.database.connection().query(
    `SELECT u.id FROM user_roles ur JOIN roles r ON r.id=ur.role_id
     WHERE ur.user_id=$1 AND r.code='SUPERADMIN' LIMIT 1`,
    [user.id],
  );
  if (!superRows[0]) {
    await this.audit.record('LOGIN_FAILURE', null);
    throw new UnauthorizedException('Credenciales inválidas');
  }
}
```

Mantener el chequeo existente `if (!user?.active || !matches)` antes o después, sin cambiar el mensaje.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd apps/api && npm test -- auth.spec`
Expected: PASS.

- [ ] **Step 5: Migrar las suites de integración a sesiones sembradas**

El login local ya no sirve para iniciar sesión como `ADMIN_FACE`,
`RESPONSABLE_AREA` u `OPERADOR`. Las suites que usaban `/auth/login` solo para
obtener una cookie deben crear la sesión directamente contra la base de test.

Crear `apps/api/test/session.helper.ts`:

```ts
import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import { createDataSource } from '../src/database/data-source';

/**
 * Crea una sesión válida sin pasar por /auth/login, que ahora es solo
 * break-glass de SUPERADMIN. No usar en pruebas de autenticación.
 */
export async function sessionCookie(url: string, email: string): Promise<string> {
  const db = createDataSource(url);
  await db.initialize();
  try {
    const rows: { id: string }[] = await db.query(
      'SELECT id FROM users WHERE lower(email)=lower($1)', [email],
    );
    if (!rows[0]) throw new Error(`Usuario de prueba inexistente: ${email}`);
    const token = randomBytes(32).toString('base64url');
    await db.query(
      "INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '8 hours')",
      [rows[0].id, createHash('sha256').update(token).digest('hex')],
    );
    return `vv_session=${token}`;
  } finally {
    await db.destroy();
  }
}
```

Reemplazar el bootstrap de cookies en:

- `apps/api/test/access.spec.ts`
- `apps/api/test/categories-admin.spec.ts`
- `apps/api/test/chatwoot-links.spec.ts`
- `apps/api/test/dashboard-access.spec.ts`
- `apps/api/test/dashboard-export.spec.ts`
- `apps/api/test/dashboard-metrics.spec.ts`
- `apps/api/test/departments-admin.spec.ts`
- `apps/api/test/faq-admin.spec.ts`
- `apps/api/test/faq-lifecycle.spec.ts`
- `apps/api/test/requests-access.spec.ts`
- `apps/api/test/requests-create.spec.ts`
- `apps/api/test/requests-workflow.spec.ts`
- `apps/api/test/teams-admin.spec.ts`
- `apps/api/test/users-admin.spec.ts`

Patrón general (los nombres de variables cambian por archivo):

```ts
// Antes: POST /api/v1/auth/login y leer set-cookie.
cookies.push(await sessionCookie(url, email));
```

En `users-admin.spec.ts`:
- `superCookie` puede seguir usando `/auth/login` porque ese usuario es
  `SUPERADMIN` y prueba el camino de contingencia.
- `adminCookie` y la cookie de `newEmail` (rol `RESPONSABLE_AREA`) deben usar
  `sessionCookie(url, ...)`.
- En el test de revocación por desactivación, reemplazar el `POST /auth/login`
  de `newEmail` por `sessionCookie(url, newEmail)`: la sesión sembrada se revoca
  igual al desactivar la cuenta.

No cambiar los usuarios ni los roles sembrados: solo el mecanismo de sesión.

- [ ] **Step 6: Run the whole API suite**

Run: `cd apps/api && npm test`
Expected: PASS. Si alguna suite sigue usando `/auth/login` para un rol no
SUPERADMIN, devolverá `401` y deberá migrarse con el helper.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/auth/auth.service.ts apps/api/test/auth.spec.ts \
  apps/api/test/session.helper.ts apps/api/test/access.spec.ts \
  apps/api/test/categories-admin.spec.ts apps/api/test/chatwoot-links.spec.ts \
  apps/api/test/dashboard-access.spec.ts apps/api/test/dashboard-export.spec.ts \
  apps/api/test/dashboard-metrics.spec.ts apps/api/test/departments-admin.spec.ts \
  apps/api/test/faq-admin.spec.ts apps/api/test/faq-lifecycle.spec.ts \
  apps/api/test/requests-access.spec.ts apps/api/test/requests-create.spec.ts \
  apps/api/test/requests-workflow.spec.ts apps/api/test/teams-admin.spec.ts \
  apps/api/test/users-admin.spec.ts
git commit -m "feat(auth): login local restringido a SUPERADMIN de contingencia"
```

---

### Task 8: Alta de usuarios sin contraseña

**Files:**
- Modify: `apps/api/src/users/users.dto.ts`
- Modify: `apps/api/src/users/users.service.ts`
- Modify: `apps/web/src/app/features/admin/users.component.ts`
- Modify: `apps/web/src/app/features/admin/organization.service.ts`
- Test: `apps/api/test/users-admin.spec.ts`, `apps/web/src/app/features/admin/users.component.spec.ts`

**Interfaces:**
- Produces: `POST /api/v1/users` acepta `password` omitido; guarda `password_hash = NULL`; la UI envía el campo solo si no está vacío.

- [ ] **Step 1: Add failing API test**

En `apps/api/test/users-admin.spec.ts`, agregar dentro del `describe` (usa `superCookie` y `newEmail` ya existentes):

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/api && npm test -- users-admin`
Expected: FAIL (400 por `password` obligatoria).

- [ ] **Step 3: Make the field optional**

En `users.dto.ts`:

```ts
@IsOptional() @IsString() @MinLength(12) @MaxLength(512)
password?: string;
```

En `users.service.ts`, en el `INSERT`:

```ts
const passwordHash = data.password ? await hash(data.password) : null;
const rows: { id: string }[] = await runner.query(
  `INSERT INTO users(email,password_hash,first_name,last_name)
   VALUES($1,$2,$3,$4) RETURNING id`,
  [data.email.trim().toLowerCase(), passwordHash, data.firstName.trim(), data.lastName.trim()],
);
```

- [ ] **Step 4: Add failing UI test**

En `apps/web/src/app/features/admin/users.component.spec.ts`:

```ts
it('permite crear una cuenta sin contraseña y omite el campo', () => {
  TestBed.inject(AuthService).currentUser.set({ id: '1', email: 'admin@example.invalid', roles: ['ADMIN_FACE'] });
  const fixture = TestBed.createComponent(UsersComponent);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({ items: [], total: 0, page: 1, limit: 20 });
  http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
    .flush({ items: [], total: 0, page: 1, limit: 50 });
  fixture.componentInstance.form.setValue({
    email: 'google-only@example.invalid', firstName: 'G', lastName: 'Only',
    password: '', departmentIds: [], active: true,
  });
  expect(fixture.componentInstance.form.valid).toBe(true);
  fixture.componentInstance.guardar();
  const save = http.expectOne('/api/v1/users');
  expect(save.request.body.password).toBeUndefined();
  save.flush({ id: 'g' });
  http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({ items: [], total: 0, page: 1, limit: 20 });
  http.verify();
});
```

- [ ] **Step 5: Run test to verify it fails**

Run: `cd apps/web && npm test -- --watch=false`
Expected: FAIL (form inválido por contraseña requerida).

- [ ] **Step 6: Implement UI changes**

En `organization.service.ts`: cambiar `password: string;` por `password?: string;` en `UserDraft`.

En `users.component.ts`:
- Reemplazar el texto de ayuda del alta por
  `La contraseña es opcional: sin contraseña, la persona ingresa con Google.`
- Cambiar la etiqueta del campo a `Contraseña local (opcional)`.
- En la declaración del `FormGroup`, reemplazar el validador de `password` por
  `[Validators.pattern(/^$|^.{12,}$/), Validators.maxLength(512)]`.
- En `nueva()`, setear el mismo validador:
  `this.form.controls.password.setValidators([Validators.pattern(/^$|^.{12,}$/), Validators.maxLength(512)]);`
- En `guardar()`, construir el payload de alta:

```ts
const password = value.password;
const operation = selectedId
  ? this.api.updateUser(selectedId, {
    firstName: value.firstName, lastName: value.lastName, active: value.active, departmentIds: value.departmentIds,
  })
  : this.api.createUser({
    email: value.email, firstName: value.firstName, lastName: value.lastName,
    ...(password ? { password } : {}),
    departmentIds: value.departmentIds,
    ...(this.esSuperadmin() ? { role: this.role.value } : {}),
  });
```

- [ ] **Step 7: Run both tests**

Run: `cd apps/api && npm test -- users-admin`
Expected: PASS.
Run: `cd apps/web && npm test -- --watch=false`
Expected: PASS (o el comando equivalente del repo).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/users/users.dto.ts apps/api/src/users/users.service.ts apps/api/test/users-admin.spec.ts apps/web/src/app/features/admin/users.component.ts apps/web/src/app/features/admin/organization.service.ts apps/web/src/app/features/admin/users.component.spec.ts
git commit -m "feat(users): alta de cuentas Google-only sin contraseña"
```

---

### Task 9: Pantallas de ingreso en Angular

**Files:**
- Modify: `apps/web/src/app/core/auth.service.ts`
- Modify: `apps/web/src/app/features/login/login.component.ts`
- Create: `apps/web/src/app/features/login/local-login.component.ts` (mover el formulario actual)
- Modify: `apps/web/src/app/app.routes.ts`
- Test: `apps/web/src/app/features/login/login.component.spec.ts`, `apps/web/src/app/features/login/local-login.component.spec.ts`

**Interfaces:**
- Produces:
  - `AuthService.providers(): Observable<{ google: boolean }>`
  - `AuthService.loginWithGoogle(): void`
  - ruta `/login/local` con `LocalLoginComponent`.

- [ ] **Step 1: Move the current local form**

```bash
cd /root/ventanillavirtual
git mv apps/web/src/app/features/login/login.component.ts apps/web/src/app/features/login/local-login.component.ts
git mv apps/web/src/app/features/login/login.component.spec.ts apps/web/src/app/features/login/local-login.component.spec.ts
```

En el archivo movido: cambiar `selector: 'app-login'` por `selector: 'app-local-login'`, `export class LoginComponent` por `export class LocalLoginComponent`, y el texto de ayuda por
`Acceso de contingencia para el SUPERADMIN. Si tu cuenta es institucional, volvé a /login e ingresá con Google.`
En el spec movido: importar `LocalLoginComponent` y renombrar el `describe` a `inicio de sesión local de contingencia`.

- [ ] **Step 2: Write failing tests for the new Google login**

```ts
// apps/web/src/app/features/login/login.component.spec.ts
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { LoginComponent } from './login.component';

describe('ingreso con Google', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
  });

  it('muestra el botón cuando Google está configurado y navega al inicio OAuth', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toContain('Google');
    const spy = vi.spyOn(TestBed.inject(AuthService), 'loginWithGoogle').mockImplementation(() => undefined);
    button.click();
    expect(spy).toHaveBeenCalled();
    http.verify();
  });

  it('sin Google configurado avisa y ofrece el acceso local de contingencia', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/auth/providers').flush({ google: false });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('no está configurado');
    expect(element.querySelector('a[href="/login/local"]')).not.toBeNull();
    http.verify();
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cd apps/web && npm test -- --watch=false`
Expected: FAIL (componente nuevo inexistente / métodos faltantes).

- [ ] **Step 4: Extend AuthService**

```ts
providers(): Observable<{ google: boolean }> {
  return this.http.get<{ google: boolean }>('/api/v1/auth/providers');
}

loginWithGoogle(): void {
  window.location.assign('/api/v1/auth/google/start');
}
```

- [ ] **Step 5: Implement the Google login component**

```ts
// apps/web/src/app/features/login/login.component.ts
import { Component, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [MatButtonModule, RouterLink],
  template: `
    <main class="login-page">
      <section class="login-content" aria-labelledby="login-title">
        <div class="form-wrap">
          <p class="eyebrow">Cuenta institucional</p>
          <h2 id="login-title">Ingresar al sistema</h2>
          <p class="help">Usá tu cuenta institucional de Google.</p>
          @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
          @if (google() === null) {
            <p role="status">Verificando el acceso con Google…</p>
          } @else if (google()) {
            <button mat-flat-button type="button" [disabled]="loading()" (click)="ingresar()">
              {{ loading() ? 'Redirigiendo…' : 'Ingresar con Google' }}
            </button>
            <p class="assistance">Si no podés ingresar, comunicate con el equipo administrador.</p>
          } @else {
            <p role="alert" class="error">El ingreso con Google no está configurado en este entorno.</p>
            <a mat-button routerLink="/login/local">Acceso local de contingencia</a>
          }
        </div>
      </section>
    </main>
  `,
  styles: [`
    :host { display:block; min-height:100vh; background:#f3f7f9; }
    .login-page { display:flex; align-items:center; justify-content:center; min-height:100vh; padding:52px 32px; }
    .form-wrap { width:min(100%,440px); background:#fff; border:1px solid #d7e2e7; padding:clamp(24px,4vw,40px); }
    .eyebrow { color:#3892a0; font-weight:700; letter-spacing:.14em; font-size:.72rem; text-transform:uppercase; }
    h2 { font:normal clamp(2.2rem,4vw,3.3rem)/1.12 Georgia,serif; color:#163a50; margin:10px 0; letter-spacing:-.04em; }
    .help { color:#536775; line-height:1.6; margin-bottom:28px; }
    button[type=button] { min-height:52px; width:100%; font-weight:700; }
    .assistance { color:#627784; font-size:.86rem; line-height:1.6; margin-top:28px; }
    .error { color:#a12740; padding:12px 14px; border-left:3px solid #a12740; background:#fff2f2; }
    a { margin-top:14px; }
  `],
})
export class LoginComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  readonly google = signal<boolean | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.get('error') === 'oauth') {
      this.error.set('No pudimos completar el ingreso con Google. Intentá nuevamente.');
    }
    this.auth.providers().subscribe({
      next: ({ google }) => this.google.set(google),
      error: () => this.google.set(false),
    });
  }

  ingresar(): void {
    if (!this.google() || this.loading()) return;
    this.loading.set(true);
    this.auth.loginWithGoogle();
  }
}
```

- [ ] **Step 6: Add the hidden route**

```ts
// apps/web/src/app/app.routes.ts
// La ruta más específica primero para evitar ambigüedad de prefijos.
{ path: 'login/local', loadComponent: () => import('./features/login/local-login.component').then((m) => m.LocalLoginComponent) },
{ path: 'login', loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent) },
```

No enlazar `/login/local` desde `/login` cuando Google está habilitado.

- [ ] **Step 7: Run tests to verify they pass**

Run: `cd apps/web && npm test -- --watch=false`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/app/core/auth.service.ts apps/web/src/app/features/login apps/web/src/app/app.routes.ts
git commit -m "feat(web): ingreso con Google y formulario local de contingencia"
```

---

### Task 10: Documentación, variables y Compose

**Files:**
- Create: `docs/deployment/google-oauth.md`
- Modify: `.env.example`
- Modify: `infra/dokploy/staging.compose.yml`
- Modify: `infra/dokploy/README.md`
- Modify: `docs/deployment/staging.md`
- Modify: `docs/api/README.md`
- Modify: `docs/architecture/authorization.md`
- Modify: `README.md`
- Modify: `infra/dokploy/staging-check.mjs`

**Interfaces:**
- Produces: variables documentadas y pasadas al servicio `api`; guía operativa de Google Cloud; verificador actualizado.

- [ ] **Step 1: Pass variables in Compose**

En `infra/dokploy/staging.compose.yml`, dentro de `api.environment`:

```yaml
      GOOGLE_CLIENT_ID: ${GOOGLE_CLIENT_ID:-}
      GOOGLE_CLIENT_SECRET: ${GOOGLE_CLIENT_SECRET:-}
      GOOGLE_ALLOWED_DOMAIN: ${GOOGLE_ALLOWED_DOMAIN:-}
      GOOGLE_REDIRECT_URI: ${GOOGLE_REDIRECT_URI:-}
```

- [ ] **Step 2: Add the regression assertion**

En `infra/dokploy/staging-check.mjs`, después de las aserciones de `api.networks`:

```js
for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ALLOWED_DOMAIN', 'GOOGLE_REDIRECT_URI']) {
  assert.ok(key in config.services.api.environment, `falta ${key} en api.environment`);
}
```

- [ ] **Step 3: Update `.env.example`**

```bash
# Ingreso con Google (opcional). Si se define una, deben estar las tres primeras.
# Sin variables, el ingreso con Google queda deshabilitado.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_ALLOWED_DOMAIN=
# Opcional; por defecto ${APP_ORIGIN}/api/v1/auth/google/callback
GOOGLE_REDIRECT_URI=
```

- [ ] **Step 4: Create the operational guide**

`docs/deployment/google-oauth.md` debe contener, como mínimo:

````markdown
# Ingreso con Google — operación

## Prerrequisitos
- Proyecto de Google Cloud/Workspace de FACE con pantalla de consentimiento **Internal**.
- Credenciales OAuth **Web application**.
- Redirect URI exacto: `https://vvirtual.face-unt.ar/api/v1/auth/google/callback`.

## Variables (solo Dokploy/gestor de secretos)
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ALLOWED_DOMAIN`,
`GOOGLE_REDIRECT_URI` (opcional).

Si falta una de las tres obligatorias, la API no arranca (fail closed). Sin
ninguna, Google queda deshabilitado y el login local de SUPERADMIN sigue
disponible.

## Alta de una persona
1. Crear la cuenta con `POST /api/v1/users` **sin** `password` y asignar área/rol.
2. La persona ingresa en `/login` con su cuenta del dominio permitido.
3. El primer ingreso vincula `google_sub`. Si el correo ya estaba vinculado a
   otra identidad, se rechaza y se audita.

## Verificación
```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/            # 401
curl -sS -o /dev/null -w '%{ssl_verify_result}\n' https://vvirtual.face-unt.ar/    # 0
curl --user staging https://vvirtual.face-unt.ar/api/v1/auth/providers             # {"google":true}
```

## Rollback
Quitar las variables `GOOGLE_*` del entorno de Dokploy y redeploy. Google queda
deshabilitado; no borrar `google_sub` ni `oauth_flows`. El SUPERADMIN conserva
el login local de contingencia.

## Seguridad
- BasicAuth sigue activo delante de todo el sitio.
- Nunca pegar client ID/secret en Git, chat, tickets o logs.
- Errores al usuario siempre genéricos.
````

- [ ] **Step 5: Update API/architecture/staging docs**

- `docs/api/README.md`: agregar filas para `GET /api/v1/auth/providers`,
  `GET /api/v1/auth/google/start`, `GET /api/v1/auth/google/callback`; aclarar
  que `POST /auth/login` es solo SUPERADMIN y que `password` es opcional al
  crear usuarios.
- `docs/architecture/authorization.md`: agregar sección “Identidad Google”
  con pre-alta obligatoria, dominio permitido, `google_sub` único, sin
  auto-registro y break-glass.
- `docs/deployment/staging.md`: agregar el callback de staging y el pendiente de
  cargar credenciales; mantener BasicAuth.
- `infra/dokploy/README.md` y `README.md`: documentar las variables y el flujo.

- [ ] **Step 6: Run the manifest check**

Run: `cd /root/ventanillavirtual && npm run staging:check`
Expected: `Manifiesto de staging privado validado`.

- [ ] **Step 7: Commit**

```bash
git add .env.example infra/dokploy docs README.md
git commit -m "docs(auth): operación y configuración del ingreso con Google"
```

---

### Task 11: Validación integral local

**Files:** sin cambios nuevos (solo verificación).

- [ ] **Step 1: Run API tests**

Run: `cd /root/ventanillavirtual && npm test --workspace apps/api`
Expected: toda la suite PASS.

- [ ] **Step 2: Run web tests**

Run: `cd /root/ventanillavirtual && npm test --workspace apps/web -- --watch=false`
Expected: toda la suite PASS.

- [ ] **Step 3: Run lint/build**

Run:

```bash
cd /root/ventanillavirtual
npm run lint
npm run build
npm run staging:check
```

Expected: sin errores; build de API y web OK.

- [ ] **Step 4: Fix any regression**

Si algo falla, corregir y repetir los pasos 1–3. No avanzar con fallos
abiertos.

- [ ] **Step 5: Commit only if there were fixes**

```bash
git add -A
git commit -m "test(auth): ajustes de verificación integral"
```

---

### Task 12: Rollout controlado a staging (manual, con credenciales)

**Files:** ninguno en el repositorio (configuración en Dokploy).

**Prerrequisito bloqueante:** credenciales OAuth creadas por el custodio en
Google Cloud/Workspace. Sin ellas, esta tarea queda pendiente y el sitio sigue
funcionando con login local de SUPERADMIN.

**Prerrequisito de contingencia:** antes de desplegar, confirmar que existe al
menos un SUPERADMIN activo con contraseña local conocida por el custodio
(`bootstrap:admin` crea el primero; no crear usuarios reales de prueba). Sin ese
acceso, un fallo de Google dejaría el sitio sin entrada.

- [ ] **Step 1: Confirmar rama y publicar**

Confirmar con el custodio que el destino es `master`. Luego:

```bash
cd /root/ventanillavirtual
git push origin master
```

- [ ] **Step 2: Cargar variables en Dokploy**

En el entorno cifrado del compose `vv-staging` agregar:

```
GOOGLE_CLIENT_ID=<valor>
GOOGLE_CLIENT_SECRET=<valor>
GOOGLE_ALLOWED_DOMAIN=face.unt.edu.ar
GOOGLE_REDIRECT_URI=https://vvirtual.face-unt.ar/api/v1/auth/google/callback
```

No editar solo `infra/dokploy/.env`: Dokploy lo regenera en cada deploy.

- [ ] **Step 3: Redeploy y verificación de puertas**

```bash
for p in / /api/health /api/v1/auth/me; do
  curl -sS -o /dev/null -w "unauth $p -> %{http_code}\n" --max-time 20 "https://vvirtual.face-unt.ar$p"
done
curl -sS -o /dev/null -w 'tls=%{ssl_verify_result}\n' https://vvirtual.face-unt.ar/
curl --user staging https://vvirtual.face-unt.ar/api/v1/auth/providers
```

Expected: `401`, `401`, `401`, `tls=0`, `{"google":true}`. Un `404` en
`/api/v1/auth/me` indica que nginx volvió a quitar `/api` de las rutas
versionadas (ver prerrequisito `c3d1e57`).

- [ ] **Step 4: Prueba real con una cuenta de prueba**

1. Crear una cuenta de prueba pre-alta **sin** `password` (API de usuarios).
2. Abrir `https://vvirtual.face-unt.ar/login` con BasicAuth ya autenticado.
3. Ingresar con la cuenta institucional de prueba.
4. Verificar `/api/v1/auth/me` (rol correcto), navegación y logout.
5. Confirmar que `users.google_sub` quedó vinculado y que la auditoría no
   contiene correo ni `sub`.

- [ ] **Step 5: Verificar persistencia tras redeploy**

Repetir las comprobaciones de `401`, TLS y `providers` después de un segundo
redeploy. Confirmar que el `.env` regenerado conserva las variables.

- [ ] **Step 6: Rollback si falla**

Quitar las variables `GOOGLE_*` del entorno de Dokploy y redeploy. Verificar
que `/api/v1/auth/providers` responde `{"google":false}` y que el login local de
SUPERADMIN sigue funcionando. No borrar datos.

- [ ] **Step 7: Registrar el resultado**

Actualizar `docs/deployment/staging.md` con fecha, resultado y responsable del
custodio. Nunca registrar secretos ni correos reales.
