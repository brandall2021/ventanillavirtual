import { afterAll, describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

// Esta URL debe pertenecer a una instancia separada: jamás FACE ni Dokploy.
const databaseUrl = process.env.VV_TEST_DATABASE_URL;
if (!databaseUrl || new URL(databaseUrl).hostname !== '127.0.0.1' || new URL(databaseUrl).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const db = createDataSource(databaseUrl);

afterAll(async () => {
  if (db.isInitialized) await db.destroy();
});

describe('migración inicial', () => {
  it('crea tablas propias para sesiones y auditoría', async () => {
    await db.initialize();
    await db.runMigrations();
    const rows: { table_name: string }[] = await db.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('users','sessions','audit_logs')",
    );
    expect(rows.map((row) => row.table_name).sort()).toEqual(['audit_logs', 'sessions', 'users']);
  });
});
