import { describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('equipos y categorías locales', () => {
  it('incorpora tablas propias sin eliminar las cuentas y áreas existentes', async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.runMigrations();
      const tables: { name: string | null }[] = await db.query(`
        SELECT to_regclass('public.teams')::text AS name
        UNION ALL SELECT to_regclass('public.user_teams')::text
        UNION ALL SELECT to_regclass('public.categories')::text
      `);
      expect(tables.map(({ name }) => name)).toEqual(['teams', 'user_teams', 'categories']);
      const original: { count: string }[] = await db.query("SELECT count(*)::text AS count FROM information_schema.columns WHERE table_name='users' AND column_name='first_name'");
      expect(original[0]?.count).toBe('1');
      const tx = db.createQueryRunner();
      await tx.connect();
      await tx.startTransaction();
      try {
        const [department]: { id: string }[] = await tx.query(
          "INSERT INTO departments(code,name) VALUES('MIG_2B','Área ficticia') RETURNING id",
        );
        const [team]: { id: string; chatwoot_team_id: number | null }[] = await tx.query(
          'INSERT INTO teams(department_id,name) VALUES($1,$2) RETURNING id,chatwoot_team_id',
          [department!.id, 'Equipo ficticio'],
        );
        expect(team!.chatwoot_team_id).toBeNull();
        await tx.query('SAVEPOINT team_duplicate');
        await expect(tx.query(
          'INSERT INTO teams(department_id,name) VALUES($1,$2)',
          [department!.id, 'EQUIPO FICTICIO'],
        )).rejects.toMatchObject({ driverError: { code: '23505' } });
        await tx.query('ROLLBACK TO SAVEPOINT team_duplicate');
        const [category]: { id: string; default_priority: string }[] = await tx.query(
          'INSERT INTO categories(code,name) VALUES($1,$2) RETURNING id,default_priority',
          ['TRAMITE_PRUEBA', 'Trámite ficticio'],
        );
        expect(category!.default_priority).toBe('NORMAL');
        await tx.query('SAVEPOINT category_duplicate');
        await expect(tx.query('INSERT INTO categories(code,name) VALUES($1,$2)', ['tramite_prueba', 'Otra']))
          .rejects.toMatchObject({ driverError: { code: '23505' } });
        await tx.query('ROLLBACK TO SAVEPOINT category_duplicate');
        await tx.query('SAVEPOINT priority_invalid');
        await expect(tx.query(
          'INSERT INTO categories(code,name,default_priority) VALUES($1,$2,$3)',
          ['TRAMITE_DOS', 'Otra', 'SIN_PRIORIDAD'],
        )).rejects.toMatchObject({ driverError: { code: '23514' } });
        await tx.query('ROLLBACK TO SAVEPOINT priority_invalid');
      } finally {
        await tx.rollbackTransaction();
        await tx.release();
      }
    } finally {
      await db.destroy();
    }
  });
});
