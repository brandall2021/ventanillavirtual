import { describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('referencias externas Chatwoot', () => {
  it('permite varios vínculos por solicitud y evita duplicados sin tocar datos previos', async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.runMigrations();
      const tables: { name: string | null }[] = await db.query(`
        SELECT to_regclass('public.request_conversations')::text AS name
        UNION ALL SELECT to_regclass('public.chatwoot_conversations')::text
        UNION ALL SELECT to_regclass('public.chatwoot_deliveries')::text
      `);
      expect(tables.map((row) => row.name)).toEqual([
        'request_conversations', 'chatwoot_conversations', 'chatwoot_deliveries',
      ]);

      const tx = db.createQueryRunner();
      await tx.connect();
      await tx.startTransaction();
      try {
        const [user]: { id: string }[] = await tx.query(
          "INSERT INTO users(email,password_hash) VALUES('chatwoot-migration@example.invalid','fake') RETURNING id",
        );
        const [area]: { id: string }[] = await tx.query(
          "INSERT INTO departments(code,name) VALUES('CHATWOOT_MIG_TEST','Área ficticia') RETURNING id",
        );
        const [solicitud]: { id: string }[] = await tx.query(
          `INSERT INTO requests(number,title,description,department_id,created_by)
           VALUES('VV-2026-999998','Prueba','Texto ficticio',$1,$2) RETURNING id`,
          [area!.id, user!.id],
        );
        for (const [accountId, displayId] of [[1, 42], [2, 42]]) {
          await tx.query(
            'INSERT INTO request_conversations(request_id,account_id,display_id,created_by) VALUES($1,$2,$3,$4)',
            [solicitud!.id, accountId, displayId, user!.id],
          );
        }
        const links: { account_id: string; display_id: string }[] = await tx.query(
          'SELECT account_id,display_id FROM request_conversations WHERE request_id=$1 ORDER BY account_id',
          [solicitud!.id],
        );
        expect(links).toMatchObject([{ account_id: '1', display_id: '42' }, { account_id: '2', display_id: '42' }]);

        await tx.query('SAVEPOINT duplicate_chatwoot_link');
        await expect(tx.query(
          'INSERT INTO request_conversations(request_id,account_id,display_id,created_by) VALUES($1,1,42,$2)',
          [solicitud!.id, user!.id],
        )).rejects.toMatchObject({ driverError: { code: '23505' } });
        await tx.query('ROLLBACK TO SAVEPOINT duplicate_chatwoot_link');

        await tx.query('SAVEPOINT invalid_chatwoot_link');
        await expect(tx.query(
          'INSERT INTO request_conversations(request_id,account_id,display_id,created_by) VALUES(gen_random_uuid(),1,43,$1)',
          [user!.id],
        )).rejects.toMatchObject({ driverError: { code: '23503' } });
        await tx.query('ROLLBACK TO SAVEPOINT invalid_chatwoot_link');

        await tx.query("INSERT INTO chatwoot_deliveries(account_id,delivery_key,event,display_id) VALUES(1,$1,'conversation_updated',42)", ['a'.repeat(64)]);
        await tx.query('SAVEPOINT duplicate_chatwoot_delivery');
        await expect(tx.query(
          "INSERT INTO chatwoot_deliveries(account_id,delivery_key,event,display_id) VALUES(1,$1,'conversation_updated',42)",
          ['a'.repeat(64)],
        )).rejects.toMatchObject({ driverError: { code: '23505' } });
        await tx.query('ROLLBACK TO SAVEPOINT duplicate_chatwoot_delivery');
      } finally {
        await tx.rollbackTransaction();
        await tx.release();
      }
    } finally {
      await db.destroy();
    }
  });
});
