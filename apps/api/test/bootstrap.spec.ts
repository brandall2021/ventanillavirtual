import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';
import { bootstrapSuperadmin } from '../src/database/bootstrap-superadmin';

const databaseUrl = process.env.VV_TEST_DATABASE_URL;
if (!databaseUrl || new URL(databaseUrl).hostname !== '127.0.0.1' || new URL(databaseUrl).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const db = createDataSource(databaseUrl);

beforeAll(async () => {
  await db.initialize();
  await db.runMigrations();
  await db.query("DELETE FROM audit_logs WHERE action='BOOTSTRAP_SUPERADMIN'");
  await db.query("DELETE FROM users WHERE email LIKE '%@bootstrap-vv.invalid'");
});

afterAll(async () => {
  if (db.isInitialized) {
    await db.query("DELETE FROM users WHERE email LIKE '%@bootstrap-vv.invalid'");
    await db.destroy();
  }
});

describe('bootstrap del primer SUPERADMIN', () => {
  it('crea usuario, rol y auditoría sin guardar contraseña en claro', async () => {
    const email = 'admin@bootstrap-vv.invalid';
    const password = 'contraseña-local-muy-larga-123';
    const id = await bootstrapSuperadmin(db, email, password);
    const rows: { email: string; password_hash: string; code: string; action: string }[] = await db.query(`
      SELECT u.email,u.password_hash,r.code,a.action
      FROM users u
      JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
      JOIN audit_logs a ON a.actor_user_id=u.id
      WHERE u.id=$1
    `, [id]);
    expect(rows).toMatchObject([{ email, code: 'SUPERADMIN', action: 'BOOTSTRAP_SUPERADMIN' }]);
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(rows)).not.toContain(password);
    await expect(bootstrapSuperadmin(db, 'other@bootstrap-vv.invalid', password))
      .rejects.toThrow('Ya existe un SUPERADMIN');
  });

  it('rechaza contraseñas débiles antes de modificar la base', async () => {
    await expect(bootstrapSuperadmin(db, 'otro@bootstrap-vv.invalid', 'corta')).rejects.toThrow('16');
  });
});
