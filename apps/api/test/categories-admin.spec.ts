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
const emails = ['categories-admin@example.invalid', 'categories-responsable@example.invalid', 'categories-operador@example.invalid'];

describe('catálogo global de categorías', () => {
  let app: INestApplication;
  let adminId: string;
  let areaId: string;
  let inactiveAreaId: string;
  const cookies: Record<string, string> = {};

  beforeAll(async () => {
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    const [area]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('CATEGORY_ACTIVE_TEST','Área de prueba') RETURNING id",
    );
    const [inactive]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name,active) VALUES('CATEGORY_INACTIVE_TEST','Área inactiva',false) RETURNING id",
    );
    areaId = area!.id;
    inactiveAreaId = inactive!.id;
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [i, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await hash(password)],
      );
      if (i === 0) adminId = user!.id;
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [user!.id, ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR'][i]]);
      if (i === 1) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [user!.id, areaId]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
    for (const [i, email] of emails.entries()) {
      const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email, password });
      expect(login.status).toBe(201);
      const cookie: unknown = login.headers['set-cookie'];
      cookies[['admin', 'responsable', 'operador'][i]!] = Array.isArray(cookie) ? cookie[0] as string : String(cookie);
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    await db.query("DELETE FROM categories WHERE code LIKE 'CATEGORY_%_TEST'");
    await db.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
    await db.query('DELETE FROM departments WHERE id = ANY($1::uuid[])', [[areaId, inactiveAreaId]]);
    await db.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('crea, busca y edita categorías sin perder datos de catálogo', async () => {
    const server = app.getHttpServer();
    const created = await request(server).post('/api/v1/categories').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({
        code: 'CATEGORY_TRAMITE_TEST', name: 'Trámite ficticio',
        suggestedDepartmentId: areaId, defaultPriority: 'ALTA', description: 'Sólo pruebas',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      code: 'CATEGORY_TRAMITE_TEST', defaultPriority: 'ALTA',
      suggestedDepartmentId: areaId, active: true,
    });
    const id = created.body.id as string;
    const listed = await request(server).get('/api/v1/categories?q=Trámite&page=1&limit=1')
      .set('Cookie', cookies['admin']!);
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ total: 1, page: 1, limit: 1 });
    expect(listed.body.items[0].id).toBe(id);
    const changed = await request(server).patch(`/api/v1/categories/${id}`)
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ name: 'Trámite actualizado', description: null, suggestedDepartmentId: null, active: false });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      code: 'CATEGORY_TRAMITE_TEST', description: null,
      suggestedDepartmentId: null, active: false,
    });
    const detail = await request(server).get(`/api/v1/categories/${id}`).set('Cookie', cookies['admin']!);
    expect(detail.body).toMatchObject({ name: 'Trámite actualizado', active: false });
    const inactive = await request(server).get('/api/v1/categories?active=false')
      .set('Cookie', cookies['admin']!);
    expect(inactive.body.items.map((item: { id: string }) => item.id)).toContain(id);
    expect((await request(server).patch(`/api/v1/categories/${id}`)
      .set('Cookie', cookies['admin']!).set('Origin', origin)
      .send({ code: 'CATEGORY_NEW_TEST' })).status).toBe(400);
    const db = createDataSource(url);
    await db.initialize();
    try {
      const logs: { action: string; metadata: object }[] = await db.query(
        "SELECT action,metadata FROM audit_logs WHERE actor_user_id=$1 AND action LIKE 'CATEGORY_%' ORDER BY created_at",
        [adminId],
      );
      expect(logs).toEqual([
        { action: 'CATEGORY_CREATED', metadata: { categoryId: id } },
        { action: 'CATEGORY_UPDATED', metadata: { categoryId: id } },
      ]);
    } finally {
      await db.destroy();
    }
  });

  it('rechaza código duplicado, prioridad inválida, área inactiva y campos inmutables', async () => {
    const server = app.getHttpServer();
    const post = (body: object) => request(server).post('/api/v1/categories').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send(body);
    expect((await post({ code: 'category_tramite_test', name: 'Duplicado' })).status).toBe(400);
    expect((await post({ code: 'CATEGORY_TRAMITE_TEST', name: 'Duplicado' })).status).toBe(409);
    expect((await post({ code: 'CATEGORY_OTHER_TEST', name: 'Otro', defaultPriority: 'MAXIMA' })).status).toBe(400);
    expect((await post({ code: 'CATEGORY_OTHER_TEST', name: 'Otro', suggestedDepartmentId: inactiveAreaId })).status).toBe(409);
    const noArea = await post({ code: 'CATEGORY_NO_AREA_TEST', name: 'Sin área' });
    expect(noArea.status).toBe(201);
    expect(noArea.body).toMatchObject({ suggestedDepartmentId: null, defaultPriority: 'NORMAL' });
    expect((await request(server).patch(`/api/v1/categories/${'00000000-0000-4000-8000-000000000000'}`)
      .set('Cookie', cookies['admin']!).set('Origin', origin).send({ name: 'Otro' })).status).toBe(404);
    expect((await request(server).patch('/api/v1/categories/not-uuid').set('Cookie', cookies['admin']!)
      .set('Origin', origin).send({ name: 'Otro' })).status).toBe(400);
    const list = await request(server).get('/api/v1/categories?q=CATEGORY_%25&limit=50')
      .set('Cookie', cookies['admin']!);
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([]);
  });

  it('no expone ni permite modificar categorías a roles operativos o sin sesión; protege origen', async () => {
    const server = app.getHttpServer();
    for (const key of ['responsable', 'operador']) {
      expect((await request(server).get('/api/v1/categories').set('Cookie', cookies[key]!)).status).toBe(403);
      expect((await request(server).post('/api/v1/categories').set('Cookie', cookies[key]!)
        .set('Origin', origin).send({ code: 'CATEGORY_DENIED_TEST', name: 'Denegado' })).status).toBe(403);
    }
    expect((await request(server).get('/api/v1/categories')).status).toBe(401);
    expect((await request(server).post('/api/v1/categories').set('Cookie', cookies['admin']!)
      .send({ code: 'CATEGORY_DENIED_TEST', name: 'Denegado' })).status).toBe(403);
    expect((await request(server).get(`/api/v1/categories?q=${'x'.repeat(101)}`)
      .set('Cookie', cookies['admin']!)).status).toBe(400);
  });
});
