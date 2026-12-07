import 'reflect-metadata';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const password = 'clave-ficticia-local';
const emails = ['faq-author@example.invalid', 'faq-approver@example.invalid', 'faq-reader@example.invalid'];
const secretText = 'RESPUESTA_PRIVADA_SOLO_FAQ';

describe('versiones y publicación FAQ interna', () => {
  let app: INestApplication;
  const cookies: Record<string, string> = {};
  const categories: string[] = [];
  let authorId: string;
  let questionId: string;
  let firstAnswerId: string;

  const post = (urlPath: string, cookie: string, body: object) =>
    request(app.getHttpServer()).post(urlPath).set('Cookie', cookie).set('Origin', origin).send(body);
  const get = (urlPath: string, cookie: string) =>
    request(app.getHttpServer()).get(urlPath).set('Cookie', cookie);

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    for (const role of ['ADMIN_FACE', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [i, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (i === 0) authorId = user!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, i === 2 ? 'OPERADOR' : 'ADMIN_FACE']);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    for (const [i, email] of emails.entries()) {
      const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin)
        .send({ email, password });
      expect(res.status).toBe(201);
      const cookie: unknown = res.headers['set-cookie'];
      cookies[['author', 'approver', 'reader'][i]!] = Array.isArray(cookie) ? cookie[0] as string : String(cookie);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.query('UPDATE faq_questions SET status=$2,published_answer_id=NULL WHERE category_id=ANY($1::uuid[])',
        [categories, 'BORRADOR']);
      await db.query('DELETE FROM faq_answers WHERE question_id IN (SELECT id FROM faq_questions WHERE category_id=ANY($1::uuid[]))',
        [categories]);
      await db.query('DELETE FROM faq_questions WHERE category_id=ANY($1::uuid[])', [categories]);
      await db.query('DELETE FROM faq_categories WHERE id=ANY($1::uuid[])', [categories]);
      await db.query('DELETE FROM users WHERE email=ANY($1)', [emails]);
    } finally {
      await db.destroy();
      delete process.env.DATABASE_URL;
      delete process.env.APP_ORIGIN;
    }
  });

  it('solo publica versión aprobada por otra persona y vigente; oculta inactivas y vencidas', async () => {
    const cat = await post('/api/v1/faq/categories', cookies['author']!, { name: 'FAQ ciclo ficticio' });
    expect(cat.status).toBe(201);
    categories.push(cat.body.id as string);
    const other = await post('/api/v1/faq/categories', cookies['author']!, { name: 'FAQ ciclo ajeno' });
    expect(other.status).toBe(201);
    categories.push(other.body.id as string);
    const question = await post('/api/v1/faq/questions', cookies['author']!, {
      categoryId: cat.body.id, question: '¿Dónde está la oficina?', keywords: ['sede'],
    });
    expect(question.status).toBe(201);
    questionId = question.body.id as string;
    const another = await post('/api/v1/faq/questions', cookies['author']!, {
      categoryId: other.body.id, question: '¿Otra?', keywords: [],
    });
    expect(another.status).toBe(201);
    const draft = await post(`/api/v1/faq/questions/${questionId}/answers`, cookies['author']!, { body: secretText });
    expect(draft.status).toBe(201);
    expect(draft.body).toMatchObject({ version: 1, body: secretText, approvedBy: null });
    firstAnswerId = draft.body.id as string;
    expect((await get('/api/v1/faq/published', cookies['reader']!)).body.items).toEqual([]);
    expect((await post(`/api/v1/faq/questions/${questionId}/publish`, cookies['author']!,
      { answerId: firstAnswerId })).status).toBe(409);
    expect((await post(`/api/v1/faq/answers/${firstAnswerId}/approve`, cookies['author']!, {})).status).toBe(403);
    const validUntil = new Date(Date.now() + 86400000).toISOString();
    const approved = await post(`/api/v1/faq/answers/${firstAnswerId}/approve`, cookies['approver']!, { validUntil });
    expect(approved.status).toBe(201);
    expect(approved.body).toMatchObject({ version: 1, validUntil, approvedBy: expect.any(String) });
    expect((await get('/api/v1/faq/published', cookies['reader']!)).body.items).toEqual([]);
    expect((await post(`/api/v1/faq/answers/${firstAnswerId}/approve`, cookies['approver']!, {})).status).toBe(409);
    expect((await post(`/api/v1/faq/questions/${another.body.id as string}/publish`, cookies['approver']!,
      { answerId: firstAnswerId })).status).toBe(409);
    const published = await post(`/api/v1/faq/questions/${questionId}/publish`, cookies['approver']!,
      { answerId: firstAnswerId });
    expect(published.status).toBe(201);
    expect(published.body).toMatchObject({ status: 'PUBLICADA', publishedAnswerId: firstAnswerId });
    const visible = await get('/api/v1/faq/published', cookies['reader']!);
    expect(visible.status).toBe(200);
    expect(visible.headers['cache-control']).toBe('private, no-store');
    expect(visible.body.items).toEqual([{
      id: questionId, category: 'FAQ ciclo ficticio', question: '¿Dónde está la oficina?', answer: secretText,
    }]);
    expect(JSON.stringify(visible.body)).not.toContain('authoredBy');
    const version2 = await post(`/api/v1/faq/questions/${questionId}/answers`, cookies['author']!,
      { body: 'BORRADOR_PRIVADO_V2' });
    expect(version2.status).toBe(201);
    expect(version2.body.version).toBe(2);
    expect((await get('/api/v1/faq/published', cookies['reader']!)).body.items[0].answer).toBe(secretText);
    expect((await post(`/api/v1/faq/answers/${version2.body.id as string}/approve`, cookies['approver']!, {
      validFrom: '1970-01-01T00:00:00Z', validUntil: '1969-12-31T23:59:59Z',
    })).status).toBe(400);
    expect((await request(app.getHttpServer()).patch(`/api/v1/faq/questions/${questionId}`)
      .set('Cookie', cookies['author']!).set('Origin', origin).send({ question: 'Enunciado distinto' })).status).toBe(409);
    const off = await request(app.getHttpServer()).patch(`/api/v1/faq/categories/${cat.body.id as string}`)
      .set('Cookie', cookies['author']!).set('Origin', origin).send({ active: false });
    expect(off.status).toBe(200);
    expect((await get('/api/v1/faq/published', cookies['reader']!)).body.items).toEqual([]);
    await request(app.getHttpServer()).patch(`/api/v1/faq/categories/${cat.body.id as string}`)
      .set('Cookie', cookies['author']!).set('Origin', origin).send({ active: true });
    const expired = await post(`/api/v1/faq/questions/${another.body.id as string}/answers`, cookies['author']!,
      { body: 'RESPUESTA_VENCIDA' });
    expect(expired.status).toBe(201);
    const ago = new Date(Date.now() - 86400000).toISOString();
    expect((await post(`/api/v1/faq/answers/${expired.body.id as string}/approve`, cookies['approver']!,
      { validUntil: ago })).status).toBe(201);
    expect((await post(`/api/v1/faq/questions/${another.body.id as string}/publish`, cookies['approver']!,
      { answerId: expired.body.id })).status).toBe(409);
    // El instante límite ya está vencido: la consulta no debe servir la versión publicada.
    const expiryDb = createDataSource(url);
    await expiryDb.initialize();
    try {
      await expiryDb.query('UPDATE faq_answers SET valid_until=transaction_timestamp() WHERE id=$1', [firstAnswerId]);
    } finally { await expiryDb.destroy(); }
    expect((await get('/api/v1/faq/published', cookies['reader']!)).body.items).toEqual([]);
    expect((await post(`/api/v1/faq/questions/${questionId}/unpublish`, cookies['author']!, {})).status).toBe(201);
    expect((await get('/api/v1/faq/published', cookies['reader']!)).body.items).toEqual([]);
    const detail = await get(`/api/v1/faq/questions/${questionId}`, cookies['author']!);
    expect(detail.body.answers.map((answer: { version: number }) => answer.version)).toEqual([1, 2]);
    const db = createDataSource(url);
    await db.initialize();
    try {
      const logs: { action: string; metadata: Record<string, unknown> }[] = await db.query(
        "SELECT action,metadata FROM audit_logs WHERE actor_user_id=$1 AND action LIKE 'FAQ_%'",
        [authorId],
      );
      expect(logs.some((row) => row.action === 'FAQ_ANSWER_DRAFTED')).toBe(true);
      expect(JSON.stringify(logs)).not.toContain(secretText);
      expect(JSON.stringify(logs)).not.toContain('BORRADOR_PRIVADO');
    } finally { await db.destroy(); }
  });

  it('revierte la versión si falla la auditoría sin registrar cuerpo en logs', async () => {
    const db = createDataSource(url);
    await db.initialize();
    const spy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      await db.query(`CREATE FUNCTION vv_faq_reject_test() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN IF NEW.action='FAQ_ANSWER_DRAFTED' THEN RAISE EXCEPTION 'fallo ficticio'; END IF; RETURN NEW; END $$`);
      await db.query(`CREATE TRIGGER vv_faq_reject_test BEFORE INSERT ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION vv_faq_reject_test()`);
      const before: { count: string }[] = await db.query(
        'SELECT count(*)::text AS count FROM faq_answers WHERE question_id=$1', [questionId],
      );
      const rejected = await post(`/api/v1/faq/questions/${questionId}/answers`, cookies['author']!,
        { body: 'ERROR_PRIVADO_FAQ_TDD' });
      expect(rejected.status).toBe(500);
      expect(JSON.stringify(rejected.body)).not.toContain('ERROR_PRIVADO_FAQ_TDD');
      expect(spy.mock.calls.flat().join(' ')).not.toContain('ERROR_PRIVADO_FAQ_TDD');
      const after: { count: string }[] = await db.query(
        'SELECT count(*)::text AS count FROM faq_answers WHERE question_id=$1', [questionId],
      );
      expect(after[0]?.count).toBe(before[0]?.count);
    } finally {
      await db.query('DROP TRIGGER IF EXISTS vv_faq_reject_test ON audit_logs');
      await db.query('DROP FUNCTION IF EXISTS vv_faq_reject_test()');
      spy.mockRestore();
      await db.destroy();
    }
  });
});
