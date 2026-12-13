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
