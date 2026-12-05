import { describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('ampliación de usuarios y áreas', () => {
  it('preserva cuentas de la fase anterior y permite perfiles nuevos', async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.runMigrations();
      await db.query(
        "INSERT INTO users(email,password_hash) VALUES('legacy-organization@example.invalid','hash-ficticio') ON CONFLICT(email) DO NOTHING",
      );
      const rows: { email: string; first_name: string | null; last_name: string | null; username: string | null }[] =
        await db.query("SELECT email,first_name,last_name,username FROM users WHERE email='legacy-organization@example.invalid'");
      expect(rows).toEqual([{
        email: 'legacy-organization@example.invalid',
        first_name: null,
        last_name: null,
        username: null,
      }]);
      const columns: { column_name: string }[] = await db.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name='departments' AND column_name IN ('description','display_order')",
      );
      expect(columns.map((row) => row.column_name).sort()).toEqual(['description', 'display_order']);
    } finally {
      await db.query("DELETE FROM users WHERE email='legacy-organization@example.invalid'");
      await db.destroy();
    }
  });
});
