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
const emails = ['workflow-admin@example.invalid', 'workflow-responsable-a@example.invalid',
  'workflow-responsable-b@example.invalid', 'workflow-operador-a@example.invalid',
  'workflow-operador-b@example.invalid', 'workflow-inactivo@example.invalid'];

describe('historial transaccional y flujo administrativo', () => {
  let app: INestApplication;
  let a: string, b: string, id: string;
  const users: string[] = [], cookies: string[] = [];
  beforeAll(async () => {
    const db = createDataSource(url); await db.initialize(); await db.runMigrations();
    const [areaA]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('WF_AREA_A','Área de origen') RETURNING id");
    const [areaB]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('WF_AREA_B','Área de destino') RETURNING id");
    a = areaA!.id; b = areaB!.id;
    for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA', 'OPERADOR']) {
      await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    }
    for (const [i, email] of emails.entries()) {
      const [user]: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash,active) VALUES($1,$2,$3) RETURNING id',
        [email, await hash('clave-local'), i !== 5]);
      users.push(user!.id);
      const role = i === 0 ? 'ADMIN_FACE' : i <= 2 ? 'RESPONSABLE_AREA' : 'OPERADOR';
      await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2', [user!.id, role]);
      if (i > 0) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)',
        [user!.id, i === 2 || i === 4 ? b : a]);
    }
    await db.destroy();
    process.env.DATABASE_URL = url; process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health','ready'] }); await app.init();
    for (const email of emails.slice(0, 5)) {
      const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin', origin).send({ email, password: 'clave-local' });
      expect(login.status).toBe(201);
      const header: unknown = login.headers['set-cookie'];
      cookies.push(Array.isArray(header) ? header[0] as string : String(header));
    }
    const created = await request(app.getHttpServer()).post('/api/v1/requests')
      .set('Cookie', cookies[0]!).set('Origin', origin)
      .send({ title: 'Solicitud de prueba', description: 'Contenido reservado', departmentId: a });
    expect(created.status).toBe(201); id = created.body.id as string;
  });
  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url); await db.initialize();
    await db.query('DELETE FROM request_history WHERE request_id=$1', [id]);
    await db.query('DELETE FROM requests WHERE id=$1', [id]);
    await db.query('DELETE FROM users WHERE email=ANY($1)', [emails]);
    await db.query('DELETE FROM departments WHERE id=ANY($1::uuid[])', [[a,b]]);
    await db.destroy(); delete process.env.DATABASE_URL; delete process.env.APP_ORIGIN;
  });
  const action = (path: string, cookie: string, body: object, withOrigin = true) => {
    const pending = request(app.getHttpServer()).post(`/api/v1/requests/${id}/${path}`).set('Cookie', cookie);
    return (withOrigin ? pending.set('Origin', origin) : pending).send(body);
  };

  it('valida asignación e impide al operador actuar antes de ser asignado', async () => {
    expect((await action('notes', cookies[3]!, { version: 1, text: 'nota' })).status).toBe(403);
    expect((await action('assign', cookies[0]!, { version: 1, assignedUserId: users[5] })).status).toBe(409);
    expect((await action('assign', cookies[0]!, { version: 1, assignedUserId: users[4] })).status).toBe(409);
    expect((await action('assign', cookies[0]!, { version: 1, assignedUserId: users[3] }, false)).status).toBe(403);
    const assigned = await action('assign', cookies[0]!, { version: 1, assignedUserId: users[3] });
    expect(assigned.status).toBe(201);
    expect(assigned.body).toMatchObject({ version: 2, assignedUserId: users[3] });
    expect((await action('notes', cookies[3]!, { version: 1, text: 'vieja' })).status).toBe(409);
    const note = await action('notes', cookies[3]!, { version: 2, text: 'Nota privada' });
    expect(note.status).toBe(201); expect(note.body.version).toBe(3);
    const events = await request(app.getHttpServer()).get(`/api/v1/requests/${id}/history`).set('Cookie', cookies[0]!);
    expect(events.body.items.map((e: { action: string }) => e.action)).toEqual(['CREATED', 'ASSIGNED', 'NOTE_ADDED']);
  });

  it('resuelve, cierra con motivo y reabre sin perder el cierre en el historial', async () => {
    expect((await action('status', cookies[3]!, { version: 3, status: 'RESUELTA' })).status).toBe(400);
    const resolved = await action('status', cookies[3]!, { version: 3, status: 'RESUELTA', resolution: 'Resuelto' });
    expect(resolved.status).toBe(201); expect(resolved.body.status).toBe('RESUELTA');
    expect((await action('status', cookies[0]!, { version: 4, status: 'CERRADA' })).status).toBe(400);
    const closed = await action('status', cookies[0]!, { version: 4, status: 'CERRADA', reason: 'Cierre confirmado' });
    expect(closed.status).toBe(201);
    expect(closed.body).toMatchObject({ status: 'CERRADA', closureReason: 'Cierre confirmado', closedBy: users[0] });
    expect(closed.body.closedAt).toBeTruthy();
    expect((await action('assign', cookies[0]!, { version: 5, assignedUserId: null })).status).toBe(409);
    expect((await action('derive', cookies[0]!, { version: 5, departmentId: b, reason: 'Otro sector' })).status).toBe(409);
    expect((await action('status', cookies[3]!, { version: 5, status: 'REABIERTA', reason: 'Revisar' })).status).toBe(403);
    const reopened = await action('status', cookies[0]!, { version: 5, status: 'REABIERTA', reason: 'Nueva evidencia' });
    expect(reopened.status).toBe(201);
    expect(reopened.body).toMatchObject({ status: 'REABIERTA', closedBy: null, closedAt: null });
    const events = await request(app.getHttpServer()).get(`/api/v1/requests/${id}/history`).set('Cookie', cookies[0]!);
    expect(events.body.items.map((e: { action: string }) => e.action)).toEqual([
      'CREATED', 'ASSIGNED', 'NOTE_ADDED', 'STATUS_CHANGED', 'CLOSED', 'REOPENED',
    ]);
    expect(events.body.items[4].detail).toBe('Cierre confirmado');
  });

  it('deriva entre áreas activas y quita acceso al área anterior sin borrar historial', async () => {
    expect((await action('derive', cookies[1]!, { version: 6, departmentId: a, reason: 'Mismo sector' })).status).toBe(409);
    const result = await action('derive', cookies[1]!, { version: 6, departmentId: b, reason: 'Competencia del destino' });
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ status: 'DERIVADA', departmentId: b, assignedUserId: null, version: 7 });
    expect((await request(app.getHttpServer()).get(`/api/v1/requests/${id}/history`).set('Cookie', cookies[1]!)).status).toBe(403);
    const received = await request(app.getHttpServer()).get(`/api/v1/requests/${id}/history`).set('Cookie', cookies[2]!);
    expect(received.status).toBe(200);
    const last = received.body.items.at(-1);
    expect(last).toMatchObject({ action: 'DERIVED', fromDepartmentId: a, toDepartmentId: b, detail: 'Competencia del destino' });
    const db = createDataSource(url); await db.initialize();
    try {
      const logs: { metadata: Record<string, unknown> }[] = await db.query(
        "SELECT metadata FROM audit_logs WHERE action='REQUEST_DERIVED' AND metadata->>'requestId'=$1", [id]);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.metadata).toEqual({ requestId: id });
    } finally { await db.destroy(); }
  });

  it('cambia prioridad con un evento y revierte todo si falla la auditoría', async () => {
    const priority = await action('priority', cookies[0]!, { version: 7, priority: 'URGENTE' });
    expect(priority.status).toBe(201);
    expect(priority.body).toMatchObject({ priority: 'URGENTE', version: 8 });
    const db = createDataSource(url); await db.initialize();
    try {
      const before: { count: string }[] = await db.query(
        'SELECT count(*)::text AS count FROM request_history WHERE request_id=$1', [id]);
      const logs: { metadata: object }[] = await db.query(
        "SELECT metadata FROM audit_logs WHERE action='REQUEST_PRIORITY_CHANGED' AND metadata->>'requestId'=$1", [id]);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.metadata).toEqual({ requestId: id });
      await db.query(`CREATE FUNCTION vv_reject_request_audit_test() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.action = 'REQUEST_PRIORITY_CHANGED' AND NEW.metadata->>'requestId' = '${id}'
          THEN RAISE EXCEPTION 'test audit failure'; END IF;
          RETURN NEW;
        END $$`);
      await db.query(`CREATE TRIGGER vv_reject_request_audit_test BEFORE INSERT ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION vv_reject_request_audit_test()`);
      try {
        const failure = await action('priority', cookies[0]!, { version: 8, priority: 'ALTA' });
        expect(failure.status).toBe(500);
        const current = await request(app.getHttpServer()).get(`/api/v1/requests/${id}`).set('Cookie', cookies[0]!);
        expect(current.body).toMatchObject({ priority: 'URGENTE', version: 8 });
        const after: { count: string }[] = await db.query(
          'SELECT count(*)::text AS count FROM request_history WHERE request_id=$1', [id]);
        expect(after[0]?.count).toBe(before[0]?.count);
        const audit: { count: string }[] = await db.query(
          "SELECT count(*)::text AS count FROM audit_logs WHERE action='REQUEST_PRIORITY_CHANGED' AND metadata->>'requestId'=$1", [id]);
        expect(audit[0]?.count).toBe('1');
      } finally {
        await db.query('DROP TRIGGER vv_reject_request_audit_test ON audit_logs');
        await db.query('DROP FUNCTION vv_reject_request_audit_test()');
      }
    } finally { await db.destroy(); }
  });

  it('no registra el texto de una nota privada si falla la persistencia del historial', async () => {
    const db = createDataSource(url); await db.initialize();
    await db.query(`CREATE FUNCTION vv_reject_request_history_test() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.request_id = '${id}' AND NEW.action = 'NOTE_ADDED'
        THEN RAISE EXCEPTION 'test history failure'; END IF;
        RETURN NEW;
      END $$`);
    await db.query(`CREATE TRIGGER vv_reject_request_history_test BEFORE INSERT ON request_history
      FOR EACH ROW EXECUTE FUNCTION vv_reject_request_history_test()`);
    const logs = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      const note = await action('notes', cookies[0]!, {version:8,text:'NOTA_ULTRAPRIVADA_2026'});
      expect(note.status).toBe(500);
      expect(JSON.stringify(logs.mock.calls)).not.toContain('NOTA_ULTRAPRIVADA_2026');
      const current = await request(app.getHttpServer()).get(`/api/v1/requests/${id}`).set('Cookie',cookies[0]!);
      expect(current.body.version).toBe(8);
    } finally {
      logs.mockRestore();
      await db.query('DROP TRIGGER vv_reject_request_history_test ON request_history');
      await db.query('DROP FUNCTION vv_reject_request_history_test()');
      await db.destroy();
    }
  });
});
