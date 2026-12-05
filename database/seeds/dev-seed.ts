import { DataSource } from 'typeorm';
import { createDataSource } from '../../apps/api/src/database/data-source';
import { ROLE_PERMISSIONS, RoleCode } from '../../apps/api/src/access/permissions';

export async function seedDevelopment(db: DataSource, url: string, environment: string): Promise<void> {
  const host = new URL(url).hostname;
  if (environment !== 'development' || !['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error('La semilla se permite exclusivamente en una base de desarrollo local');
  }
  await db.transaction(async (tx) => {
    for (const [role, permissions] of Object.entries(ROLE_PERMISSIONS) as [RoleCode, readonly string[]][]) {
      await tx.query('INSERT INTO roles(code) VALUES ($1) ON CONFLICT (code) DO NOTHING', [role]);
      for (const permission of permissions) {
        await tx.query('INSERT INTO permissions(code) VALUES ($1) ON CONFLICT (code) DO NOTHING', [permission]);
        await tx.query(`
          INSERT INTO role_permissions(role_id,permission_id)
          SELECT r.id,p.id FROM roles r,permissions p WHERE r.code=$1 AND p.code=$2
          ON CONFLICT DO NOTHING
        `, [role, permission]);
      }
    }
    await tx.query(`
      INSERT INTO departments(code,name) VALUES ('DEV_MESA','Mesa de prueba (ficticia)')
      ON CONFLICT (code) DO NOTHING
    `);
  });
}

if (require.main === module) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL requerida');
  // La guarda se evalúa antes de abrir conexión a cualquier host remoto.
  if (process.env.NODE_ENV !== 'development' || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    throw new Error('La semilla se permite exclusivamente en una base de desarrollo local');
  }
  const db = createDataSource(url);
  void db.initialize().then(async () => {
    try {
      await seedDevelopment(db, url, 'development');
    } finally {
      await db.destroy();
    }
  });
}
