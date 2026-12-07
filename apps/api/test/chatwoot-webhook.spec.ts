import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';
import { installBodyParsers } from '../src/config/body-parsers';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const accountId = 88888881;
const secret = 'secreto-ficticio-solo-test';
const endpoint = '/api/v1/integrations/chatwoot/webhook';
const timestamp = () => String(Math.floor(Date.now() / 1000));
const signed = (body: string, time = timestamp()) => `sha256=${createHmac('sha256', secret).update(`${time}.`).update(body).digest('hex')}`;

describe('webhook Chatwoot firmado', () => {
  let app: INestApplication;
  let requestId: string;
  let userId: string;
  let departmentId: string;
  const payload = (id = 42, status = 'open') => JSON.stringify({
    event: 'conversation_updated', id, status, inbox_id: 3, account: { id: accountId },
    messages: [{ content: 'MENSAJE_PRIVADO_WEBHOOK' }], meta: { sender: { email: 'privado@example.invalid' } },
  });
  const post = (body: string, time = timestamp(), signature = signed(body, time), delivery?: string) => {
    let req = request(app.getHttpServer()).post(endpoint).set('Content-Type', 'application/json')
      .set('X-Chatwoot-Timestamp', time).set('X-Chatwoot-Signature', signature);
    if (delivery) req = req.set('X-Chatwoot-Delivery', delivery);
    return req.send(body);
  };
  const counts = async () => {
    const db = createDataSource(url);
    await db.initialize();
    try {
    const [row]: { receipts: string; histories: string; audits: string; status: string; external_status: string | null;
      inbox_id: string | null }[] =
        await db.query(`SELECT
          (SELECT count(*)::text FROM chatwoot_deliveries WHERE account_id=$1) receipts,
          (SELECT count(*)::text FROM request_history WHERE request_id=$2) histories,
          (SELECT count(*)::text FROM audit_logs WHERE action='CHATWOOT_WEBHOOK') audits,
          (SELECT status FROM requests WHERE id=$2) status,
          (SELECT external_status FROM chatwoot_conversations WHERE account_id=$1 AND display_id=42) external_status,
          (SELECT inbox_id FROM chatwoot_conversations WHERE account_id=$1 AND display_id=42) inbox_id`,
          [accountId, requestId]);
      return row!;
    } finally { await db.destroy(); }
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.CHATWOOT_API_BASE_URL = 'https://chatwoot.example.invalid';
    process.env.CHATWOOT_ACCOUNT_ID = String(accountId);
    process.env.CHATWOOT_API_TOKEN = 'token-ficticio-solo-test';
    process.env.CHATWOOT_WEBHOOK_SECRET = secret;
    const db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    const [user]: { id: string }[] = await db.query(
      "INSERT INTO users(email,password_hash) VALUES('webhook-fixture@example.invalid','fake') RETURNING id",
    );
    userId = user!.id;
    const [department]: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES('WEBHOOK_FIXTURE','Test') RETURNING id",
    );
    departmentId = department!.id;
    const [requestRow]: { id: string }[] = await db.query(
      "INSERT INTO requests(number,title,description,department_id,created_by) VALUES('VV-2098-000001','Test','Test',$1,$2) RETURNING id",
      [departmentId, userId],
    );
    requestId = requestRow!.id;
    await db.query("INSERT INTO chatwoot_conversations(account_id,display_id,external_status) VALUES($1,42,'open')", [accountId]);
    await db.query('INSERT INTO request_conversations(request_id,account_id,display_id,created_by) VALUES($1,$2,42,$3)',
      [requestId, accountId, userId]);
    await db.destroy();
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication({ bodyParser: false });
    installBodyParsers(app);
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url);
    await db.initialize();
    try {
      await db.query('DELETE FROM chatwoot_deliveries WHERE account_id=$1', [accountId]);
      await db.query('DELETE FROM request_conversations WHERE request_id=$1', [requestId]);
      await db.query('DELETE FROM chatwoot_conversations WHERE account_id=$1', [accountId]);
      await db.query('DELETE FROM requests WHERE id=$1', [requestId]);
      await db.query('DELETE FROM users WHERE id=$1', [userId]);
      await db.query('DELETE FROM departments WHERE id=$1', [departmentId]);
    } finally { await db.destroy(); }
    for (const name of ['DATABASE_URL','CHATWOOT_API_BASE_URL','CHATWOOT_ACCOUNT_ID','CHATWOOT_API_TOKEN','CHATWOOT_WEBHOOK_SECRET']) delete process.env[name];
  });

  it('acepta una entrega con mensajes sin copiarlos ni alterar solicitud, historial o auditoría', async () => {
    const body = payload();
    expect((await post(body, timestamp(), signed(body), 'delivery-fixture-1')).status).toBe(202);
    const result = await counts();
    expect(result).toMatchObject({ receipts: '1', histories: '0', audits: '0', status: 'RECIBIDA', external_status: 'open' });
    const db = createDataSource(url); await db.initialize();
    try {
      const rows = await db.query('SELECT * FROM chatwoot_deliveries WHERE account_id=$1', [accountId]);
      expect(JSON.stringify(rows)).not.toMatch(/MENSAJE_PRIVADO_WEBHOOK|privado@example.invalid|delivery-fixture-1/);
    } finally { await db.destroy(); }
    expect((await post(body, timestamp(), signed(body), 'delivery-fixture-1')).status).toBe(202);
    expect((await counts()).receipts).toBe('1');
  });

  it('deduplica sin Delivery por cuerpo autenticado, y no cierra por status externo resolved', async () => {
    const body = payload(42, 'resolved');
    expect((await post(body)).status).toBe(202);
    expect((await post(body)).status).toBe(202);
    expect(await counts()).toMatchObject({ receipts: '2', histories: '0', status: 'RECIBIDA', external_status: 'resolved' });
  });

  it('un evento parcial no borra el estado externo ni inbox conocido', async () => {
    const body = JSON.stringify({ event: 'conversation_updated', account: { id: accountId }, id: 42 });
    expect((await post(body, timestamp(), undefined, 'delivery-fixture-partial')).status).toBe(202);
    expect(await counts()).toMatchObject({ receipts: '3', external_status: 'resolved', inbox_id: '3' });
  });

  it('rechaza firmas alteradas, fechas vencidas/futuras y payload ajeno o inválido', async () => {
    const body = payload(42, 'pending');
    const t = timestamp();
    expect((await post(body.replace('pending','resolved'), t, signed(body, t))).status).toBe(401);
    expect((await post(body, String(Number(t) - 301))).status).toBe(401);
    expect((await post(body, String(Number(t) + 301))).status).toBe(401);
    expect((await post(payload(42).replace(String(accountId), '999'))).status).toBe(400);
    expect((await post(payload(-1))).status).toBe(400);
    expect((await post(payload(42).replace('conversation_updated','message_created'))).status).toBe(400);
    expect((await post('x'.repeat(65537))).status).toBe(413);
    expect((await counts()).receipts).toBe('3');
  });

  it('no procesa sin secreto y conserva receipt previo si falla la transacción', async () => {
    delete process.env.CHATWOOT_WEBHOOK_SECRET;
    expect((await post(payload())).status).toBe(503);
    process.env.CHATWOOT_WEBHOOK_SECRET = secret;
    const db = createDataSource(url); await db.initialize();
    await db.query(`CREATE FUNCTION vv_fail_chatwoot_receipt() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'fallo de prueba'; END; $$ LANGUAGE plpgsql`);
    await db.query(`CREATE TRIGGER vv_fail_chatwoot_receipt_trigger BEFORE INSERT ON chatwoot_deliveries
      FOR EACH ROW EXECUTE FUNCTION vv_fail_chatwoot_receipt()`);
    try {
      expect((await post(payload(99), timestamp(), undefined, 'delivery-fixture-error')).status).toBe(503);
      expect((await counts()).receipts).toBe('3');
    } finally {
      await db.query('DROP TRIGGER vv_fail_chatwoot_receipt_trigger ON chatwoot_deliveries');
      await db.query('DROP FUNCTION vv_fail_chatwoot_receipt()');
      await db.destroy();
    }
  });

  it('rechaza cuerpo excesivo sin registrar excepciones del parser', async () => {
    const log = vi.spyOn(Logger.prototype, 'error');
    try {
      const result = await post('DATO_SENSIBLE'.repeat(6000));
      expect(result.status).toBe(413);
      expect(log).not.toHaveBeenCalled();
      expect(JSON.stringify(result.body)).not.toContain('DATO_SENSIBLE');
    } finally {
      log.mockRestore();
    }
  });
});
