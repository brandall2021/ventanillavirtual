import { hash } from '@node-rs/argon2';
import { DataSource } from 'typeorm';

/** Operación de una sola vez. Nunca exponer este flujo como endpoint HTTP. */
export async function bootstrapSuperadmin(db: DataSource, email: string, password: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Correo inválido');
  if (password.length < 16) throw new Error('La contraseña debe tener al menos 16 caracteres');
  const passwordHash = await hash(password);
  return db.transaction(async (manager) => {
    // Serializa ejecuciones concurrentes de este comando en la misma base.
    await manager.query('SELECT pg_advisory_xact_lock($1)', [20261205]);
    const existing: { id: string }[] = await manager.query(`
      SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id
      JOIN roles r ON r.id=ur.role_id WHERE r.code='SUPERADMIN' LIMIT 1
    `);
    if (existing.length) throw new Error('Ya existe un SUPERADMIN; gestione altas con el proceso institucional');
    const roles: { id: string }[] = await manager.query(
      "INSERT INTO roles (code) VALUES ('SUPERADMIN') ON CONFLICT (code) DO UPDATE SET code=EXCLUDED.code RETURNING id",
    );
    const users: { id: string }[] = await manager.query(
      'INSERT INTO users (email,password_hash) VALUES ($1,$2) RETURNING id',
      [normalized, passwordHash],
    );
    const userId = users[0]!.id;
    await manager.query('INSERT INTO user_roles (user_id,role_id) VALUES ($1,$2)', [userId, roles[0]!.id]);
    await manager.query('INSERT INTO audit_logs (actor_user_id,action) VALUES ($1,$2)', [userId, 'BOOTSTRAP_SUPERADMIN']);
    return userId;
  });
}
