import { describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('solicitudes e historial local', () => {
  it('persiste solicitudes con número único e historial sin modificar tablas previas', async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.runMigrations();
      const tables: { name: string | null }[] = await db.query(`
        SELECT to_regclass('public.request_counters')::text AS name
        UNION ALL SELECT to_regclass('public.requests')::text
        UNION ALL SELECT to_regclass('public.request_history')::text
      `);
      expect(tables.map(({ name }) => name)).toEqual(['request_counters', 'requests', 'request_history']);
      const userColumns: { count: string }[] = await db.query(
        "SELECT count(*)::text AS count FROM information_schema.columns WHERE table_name='users' AND column_name='first_name'",
      );
      expect(userColumns[0]?.count).toBe('1');

      const tx = db.createQueryRunner();
      await tx.connect();
      await tx.startTransaction();
      try {
        const [actor]: { id: string }[] = await tx.query(
          "INSERT INTO users(email,password_hash) VALUES('requests-migration@example.invalid','fake') RETURNING id",
        );
        const [area]: { id: string }[] = await tx.query(
          "INSERT INTO departments(code,name) VALUES('REQUEST_MIG_TEST','Área de prueba') RETURNING id",
        );
        const [row]: { id: string; priority: string; status: string; version: number }[] = await tx.query(
          `INSERT INTO requests(number,title,description,department_id,created_by)
           VALUES('VV-2026-000001','Prueba','Texto ficticio',$1,$2)
           RETURNING id,priority,status,version`,
          [area!.id, actor!.id],
        );
        expect(row).toMatchObject({ priority: 'NORMAL', status: 'RECIBIDA', version: 1 });
        await tx.query(
          "INSERT INTO request_history(request_id,actor_user_id,action) VALUES($1,$2,'CREATED')",
          [row!.id, actor!.id],
        );
        await tx.query('SAVEPOINT request_duplicate');
        await expect(tx.query(
          "INSERT INTO requests(number,title,description,department_id,created_by) VALUES('VV-2026-000001','Otra','Texto',$1,$2)",
          [area!.id, actor!.id],
        )).rejects.toMatchObject({ driverError: { code: '23505' } });
        await tx.query('ROLLBACK TO SAVEPOINT request_duplicate');
      } finally {
        await tx.rollbackTransaction();
        await tx.release();
      }
    } finally {
      await db.destroy();
    }
  });
});
