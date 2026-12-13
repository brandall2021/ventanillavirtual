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
