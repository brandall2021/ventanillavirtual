import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const password = 'clave-ficticia-local';
const emails = ['faq-admin@example.invalid', 'faq-operador@example.invalid'];

describe('administración de FAQ separada de solicitudes', () => {
  let app: INestApplication;
  let adminId: string;
  const cookies: Record<string, string> = {};
  const faqIds: string[] = [];

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    await db.query("INSERT INTO categories(code,name) VALUES('FAQ_SEPARATE_TEST','Trámites')");
    for (const role of ['ADMIN_FACE', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [i, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (i === 0) adminId = user!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, i === 0 ? 'ADMIN_FACE' : 'OPERADOR']);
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
      cookies[i ? 'operator' : 'admin'] = Array.isArray(cookie) ? cookie[0] as string : String(cookie);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query('DELETE FROM faq_questions WHERE category_id = ANY($1::uuid[])', [faqIds]);
    await db.query('DELETE FROM faq_categories WHERE id = ANY($1::uuid[])', [faqIds]);
    await db.query("DELETE FROM categories WHERE code='FAQ_SEPARATE_TEST'");
    await db.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('crea una categoría independiente, pregunta BORRADOR y conserva auditoría sin texto', async () => {
    const server = app.getHttpServer();
    const category = await request(server).post('/api/v1/faq/categories')
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ name: 'Atención institucional ficticia', displayOrder: 1 });
    expect(category.status).toBe(201);
    faqIds.push(category.body.id as string);
    expect(category.body).toMatchObject({ name: 'Atención institucional ficticia', active: true, displayOrder: 1 });
    const question = await request(server).post('/api/v1/faq/questions')
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ categoryId: category.body.id, question: '¿Dónde consultar?', keywords: ['consultas'] });
    expect(question.status).toBe(201);
    expect(question.body).toMatchObject({ status: 'BORRADOR', publicationChannel: 'INTERNO', question: '¿Dónde consultar?' });
    const listed = await request(server).get('/api/v1/faq/questions?q=consultar&page=1&limit=20')
      .set('Cookie', cookies['admin']!);
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((item: { id: string }) => item.id)).toContain(question.body.id);
    const detail = await request(server).get(`/api/v1/faq/questions/${question.body.id as string}`)
      .set('Cookie', cookies['admin']!);
    expect(detail.body).toMatchObject({ question: '¿Dónde consultar?', answers: [] });
    expect((await request(server).patch(`/api/v1/faq/questions/${question.body.id as string}`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send({ keywords: ['horarios'] })).status).toBe(200);
    const serviceCategory: { name: string }[] = await (async () => {
      const db = createDataSource(url);
      await db.initialize();
      try { return await db.query("SELECT name FROM categories WHERE code='FAQ_SEPARATE_TEST'"); }
      finally { await db.destroy(); }
    })();
    expect(serviceCategory).toEqual([{ name: 'Trámites' }]);
    const db = createDataSource(url);
    await db.initialize();
    try {
      const logs: { action: string; metadata: Record<string, unknown> }[] = await db.query(
        "SELECT action,metadata FROM audit_logs WHERE actor_user_id=$1 AND action LIKE 'FAQ_%' ORDER BY created_at,id",
        [adminId],
      );
      expect(logs.map(({ action }) => action)).toEqual([
        'FAQ_CATEGORY_CREATED', 'FAQ_QUESTION_CREATED', 'FAQ_QUESTION_UPDATED',
      ]);
      expect(JSON.stringify(logs)).not.toContain('consultar');
    } finally { await db.destroy(); }
  });

  it('protege borradores y escrituras, rechaza duplicados y entrada inválida', async () => {
    const server = app.getHttpServer();
    expect((await request(server).get('/api/v1/faq/questions')).status).toBe(401);
    expect((await request(server).get('/api/v1/faq/questions').set('Cookie', cookies['operator']!)).status).toBe(403);
    expect((await request(server).post('/api/v1/faq/categories')
      .set('Cookie', cookies['operator']!).set('Origin', origin).send({ name: 'Otro' })).status).toBe(403);
    expect((await request(server).post('/api/v1/faq/categories')
      .set('Cookie', cookies['admin']!).send({ name: 'Otro' })).status).toBe(403);
    expect((await request(server).post('/api/v1/faq/categories')
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ name: 'atención institucional ficticia' })).status).toBe(409);
    expect((await request(server).post('/api/v1/faq/questions')
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ categoryId: faqIds[0], question: 'Consulta', keywords: ['x'.repeat(61)] })).status).toBe(400);
    expect((await request(server).get(`/api/v1/faq/questions?q=${'x'.repeat(101)}`)
      .set('Cookie', cookies['admin']!)).status).toBe(400);
  });
});
