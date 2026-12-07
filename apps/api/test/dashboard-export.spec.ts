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
  throw new Error('La base de tests debe ser vv_test local');
}
const origin = 'http://localhost:4200';
const emails = ['csv-admin@example.invalid','csv-responsable@example.invalid','csv-operador@example.invalid'];
const from = '2026-12-01T00:00:00Z', to = '2026-12-04T00:00:00Z';

describe('exportación agregada con ACL, privacidad y auditoría durable', () => {
  let app: INestApplication;
  let areaA:string, areaB:string, categoryId:string, requestId:string, adminId:string;
  const cookies:string[] = [];
  beforeAll(async () => {
    const db = createDataSource(url); await db.initialize(); await db.runMigrations();
    try {
      const [a]:{id:string}[] = await db.query("INSERT INTO departments(code,name) VALUES('DASH_CSV_A','=1+1') RETURNING id");
      const [b]:{id:string}[] = await db.query("INSERT INTO departments(code,name) VALUES('DASH_CSV_B','Área no permitida') RETURNING id");
      areaA=a!.id; areaB=b!.id;
      const [cat]:{id:string}[] = await db.query(
        "INSERT INTO categories(code,name) VALUES('DASH_CSV_CAT','  =SUM(1,2)') RETURNING id");
      categoryId=cat!.id;
      for (const role of ['ADMIN_FACE','RESPONSABLE_AREA','OPERADOR'])
        await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING',[role]);
      for (const [i,email] of emails.entries()) {
        const [user]:{id:string}[] = await db.query(
          'INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
          [email,await hash('clave-ficticia-local')]);
        if (i === 0) adminId=user!.id;
        await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
          [user!.id,['ADMIN_FACE','RESPONSABLE_AREA','OPERADOR'][i]]);
        if (i === 1) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)',[user!.id,areaA]);
      }
      const [created]:{id:string}[] = await db.query(
        `INSERT INTO requests(number,title,description,contact_email,department_id,category_id,created_by,created_at)
         VALUES('VV-2026-990001','TITULO_PRIVADO_CSV','NOTA_PRIVADA_CSV','CONTACTO_PRIVADO_TEST',$1,$2,$3,$4)
         RETURNING id`,[areaA,categoryId,adminId,'2026-12-02T00:00:00Z']);
      requestId=created!.id;
    } finally { await db.destroy(); }
    process.env.DATABASE_URL=url;process.env.APP_ORIGIN=origin;
    app=(await Test.createTestingModule({imports:[AppModule]}).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1',{exclude:['health','ready']});await app.init();
    for (const email of emails) {
      const login=await request(app.getHttpServer()).post('/api/v1/auth/login')
        .set('Origin',origin).send({email,password:'clave-ficticia-local'});
      expect(login.status).toBe(201);
      const cookie:unknown=login.headers['set-cookie'];
      cookies.push(Array.isArray(cookie)?cookie[0] as string:String(cookie));
    }
  });
  afterAll(async () => {
    await app?.close();
    const db=createDataSource(url);await db.initialize();
    try {
      await db.query('DELETE FROM requests WHERE id=$1',[requestId]);
      await db.query('DELETE FROM categories WHERE id=$1',[categoryId]);
      await db.query('DELETE FROM users WHERE email=ANY($1::text[])',[emails]);
      await db.query('DELETE FROM departments WHERE id=ANY($1::uuid[])',[[areaA,areaB]]);
    } finally {await db.destroy();delete process.env.DATABASE_URL;delete process.env.APP_ORIGIN;}
  });

  it('exporta solo agregados con protección CSV y registra IDs/filtros seguros en una transacción', async () => {
    const server=app.getHttpServer();
    const path=`/api/v1/dashboard/export?departmentId=${areaA}&from=${from}&to=${to}`;
    expect((await request(server).get(path).set('Cookie',cookies[2]!)).status).toBe(403);
    expect((await request(server).get(path.replace(areaA,areaB)).set('Cookie',cookies[1]!)).status).toBe(403);
    expect((await request(server).get(path)).status).toBe(401);
    const csv=await request(server).get(path).set('Cookie',cookies[0]!);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['cache-control']).toContain('no-store');
    expect(csv.headers['content-disposition']).toContain('attachment');
    expect(csv.text).toContain("'=1+1");
    expect(csv.text).toContain("'  =SUM(1,2)");
    for (const secret of ['TITULO_PRIVADO_CSV','NOTA_PRIVADA_CSV','CONTACTO_PRIVADO_TEST',
      'VV-2026-990001',emails[0]!]) expect(csv.text).not.toContain(secret);
    const db=createDataSource(url);await db.initialize();
    try {
      const logs:{metadata:unknown}[]=await db.query(
        "SELECT metadata FROM audit_logs WHERE action='DATA_EXPORTED' AND actor_user_id=$1",[adminId]);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.metadata).toEqual({departmentId:areaA,from:'2026-12-01T00:00:00.000Z',to:'2026-12-04T00:00:00.000Z'});
    } finally {await db.destroy();}
  });

  it('si falla la auditoría no entrega CSV ni filtra error SQL a logs', async () => {
    const db=createDataSource(url);await db.initialize();
    await db.query(`CREATE FUNCTION vv_csv_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action='DATA_EXPORTED' THEN RAISE EXCEPTION 'CONTACTO_PRIVADO_TEST'; END IF;
      RETURN NEW; END $$`);
    await db.query(`CREATE TRIGGER vv_csv_audit_failure BEFORE INSERT ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION vv_csv_audit_failure()`);
    const spy=vi.spyOn(Logger.prototype,'error').mockImplementation(()=>undefined);
    try {
      const failed=await request(app.getHttpServer()).get(`/api/v1/dashboard/export?departmentId=${areaA}&from=${from}&to=${to}`)
        .set('Cookie',cookies[0]!);
      expect(failed.status).toBe(500);
      expect(failed.headers['content-type']).not.toContain('text/csv');
      expect(JSON.stringify(failed.body)).not.toContain('CONTACTO_PRIVADO_TEST');
      expect(JSON.stringify(spy.mock.calls)).not.toContain('CONTACTO_PRIVADO_TEST');
    } finally {
      spy.mockRestore();
      await db.query('DROP TRIGGER vv_csv_audit_failure ON audit_logs');
      await db.query('DROP FUNCTION vv_csv_audit_failure()');
      await db.destroy();
    }
  });
});
