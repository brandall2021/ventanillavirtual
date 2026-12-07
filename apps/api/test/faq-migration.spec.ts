import { describe, expect, it } from 'vitest';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}

describe('integridad de preguntas frecuentes', () => {
  it('evita publicar sin respuesta o con una versión de otra pregunta', async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.runMigrations();
      const tables: { name: string | null }[] = await db.query(`
        SELECT to_regclass('public.faq_categories')::text AS name
        UNION ALL SELECT to_regclass('public.faq_questions')::text
        UNION ALL SELECT to_regclass('public.faq_answers')::text
      `);
      expect(tables.map(({ name }) => name)).toEqual(['faq_categories', 'faq_questions', 'faq_answers']);

      const tx = db.createQueryRunner();
      await tx.connect();
      await tx.startTransaction();
      try {
        const [user]: { id: string }[] = await tx.query(
          "INSERT INTO users(email,password_hash) VALUES('faq-migration@example.invalid','ficticia') RETURNING id",
        );
        const [category]: { id: string }[] = await tx.query(
          "INSERT INTO faq_categories(name) VALUES('FAQ migración ficticia') RETURNING id",
        );
        const [first]: { id: string }[] = await tx.query(
          'INSERT INTO faq_questions(category_id,question,created_by) VALUES($1,$2,$3) RETURNING id',
          [category!.id, '¿Primera pregunta?', user!.id],
        );
        const [second]: { id: string }[] = await tx.query(
          'INSERT INTO faq_questions(category_id,question,created_by) VALUES($1,$2,$3) RETURNING id',
          [category!.id, '¿Segunda pregunta?', user!.id],
        );
        const [answer]: { id: string }[] = await tx.query(
          'INSERT INTO faq_answers(question_id,version,body,authored_by) VALUES($1,1,$2,$3) RETURNING id',
          [first!.id, 'Respuesta de prueba', user!.id],
        );

        await tx.query('SAVEPOINT missing_faq_answer');
        await expect(tx.query("UPDATE faq_questions SET status='PUBLICADA' WHERE id=$1", [first!.id]))
          .rejects.toMatchObject({ driverError: { code: '23514' } });
        await tx.query('ROLLBACK TO SAVEPOINT missing_faq_answer');
        await tx.query('SAVEPOINT foreign_faq_answer');
        await expect(tx.query(
          "UPDATE faq_questions SET status='PUBLICADA',published_answer_id=$2 WHERE id=$1",
          [second!.id, answer!.id],
        )).rejects.toMatchObject({ driverError: { code: '23503' } });
        await tx.query('ROLLBACK TO SAVEPOINT foreign_faq_answer');
      } finally {
        await tx.rollbackTransaction();
        await tx.release();
      }
    } finally {
      await db.destroy();
    }
  });
});
