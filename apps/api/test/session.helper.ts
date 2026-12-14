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
