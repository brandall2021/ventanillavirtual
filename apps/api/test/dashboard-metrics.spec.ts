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
  throw new Error('La base de tests debe ser vv_test local');
}
const origin = 'http://localhost:4200';
const emails = ['metrics-admin@example.invalid', 'metrics-responsable@example.invalid'];
const from = '2026-12-01T00:00:00Z', to = '2026-12-04T00:00:00Z';

describe('indicadores calculados desde solicitudes e historial, no números ficticios', () => {
  let app: INestApplication;
  let areaA: string, areaB: string, actor: string, assigned: string, categoryId: string;
  let requestA: string;
  const ids: string[] = [];
  const cookies: string[] = [];
  const path = `/api/v1/dashboard?from=${from}&to=${to}`;

  beforeAll(async () => {
    const db = createDataSource(url); await db.initialize(); await db.runMigrations();
    try {
      const [a]: {id:string}[] = await db.query("INSERT INTO departments(code,name) VALUES('DASH_MET_A','Métricas A') RETURNING id");
      const [b]: {id:string}[] = await db.query("INSERT INTO departments(code,name) VALUES('DASH_MET_B','Métricas B') RETURNING id");
      areaA = a!.id; areaB = b!.id;
      const [category]: {id:string}[] = await db.query(
        "INSERT INTO categories(code,name) VALUES('DASH_MET_CAT','Categoría métrica') RETURNING id");
      categoryId = category!.id;
      for (const role of ['ADMIN_FACE', 'RESPONSABLE_AREA']) {
        await db.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
      }
      for (const [index,email] of emails.entries()) {
        const [user]: {id:string}[] = await db.query('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',
          [email, await hash('clave-ficticia-local')]);
        if (index === 0) actor = user!.id;
        else assigned = user!.id;
        await db.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
          [user!.id, index === 0 ? 'ADMIN_FACE' : 'RESPONSABLE_AREA']);
        if (index === 1) await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [user!.id, areaA]);
      }
      const records = [
        {number:'VV-2026-980001',department:areaA,created:'2026-12-01T00:00:00Z',status:'PENDIENTE',channel:'EMAIL',category:categoryId,assignee:null},
        {number:'VV-2026-980002',department:areaA,created:'2026-11-30T00:00:00Z',status:'REABIERTA',channel:null,category:null,assignee:null},
        {number:'VV-2026-980003',department:areaB,created:'2026-12-01T00:00:00Z',status:'PENDIENTE',channel:null,category:null,assignee:null},
        {number:'VV-2026-980004',department:areaA,created:'2026-11-29T00:00:00Z',status:'EN_PROCESO',channel:'WEB',category:null,assignee:null},
        {number:'VV-2026-980005',department:areaA,created:'2026-11-25T00:00:00Z',status:'EN_PROCESO',channel:null,category:null,assignee:assigned},
      ];
      for (const record of records) {
        const [row]: {id:string}[] = await db.query(
          `INSERT INTO requests(number,title,description,department_id,created_by,created_at,status,channel,category_id,assigned_user_id)
           VALUES($1,'Solo prueba','Contenido reservado', $2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [record.number,record.department,actor,record.created,record.status,record.channel,record.category,record.assignee]);
        ids.push(row!.id);
      }
      requestA = ids[0]!;
      for (const [id,action,date,toStatus] of [
        [ids[0], 'STATUS_CHANGED', '2026-12-02T00:00:00Z', 'RESUELTA'],
        [ids[0], 'STATUS_CHANGED', '2026-12-03T00:00:00Z', 'RESUELTA'],
        [ids[1], 'CLOSED', '2026-11-30T02:00:00Z', 'CERRADA'],
        [ids[1], 'REOPENED', '2026-12-02T10:00:00Z', 'REABIERTA'],
        [ids[2], 'STATUS_CHANGED', '2026-12-02T00:00:00Z', 'RESUELTA'],
      ]) await db.query('INSERT INTO request_history(request_id,actor_user_id,action,created_at,to_status) VALUES($1,$2,$3,$4,$5)',
        [id,actor,action,date,toStatus]);
    } finally { await db.destroy(); }
    process.env.DATABASE_URL = url; process.env.APP_ORIGIN = origin;
    app = (await Test.createTestingModule({imports:[AppModule]}).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1',{exclude:['health','ready']}); await app.init();
    for (const email of emails) {
      const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin',origin)
        .send({email,password:'clave-ficticia-local'});
      expect(res.status).toBe(201);
      const cookie: unknown = res.headers['set-cookie'];
      cookies.push(Array.isArray(cookie) ? cookie[0] as string : String(cookie));
    }
  });

  afterAll(async () => {
    await app?.close();
    const db = createDataSource(url); await db.initialize();
    try {
      await db.query('DELETE FROM request_history WHERE request_id=ANY($1::uuid[])',[ids]);
      await db.query('DELETE FROM requests WHERE id=ANY($1::uuid[])',[ids]);
      await db.query('DELETE FROM categories WHERE id=$1',[categoryId]);
      await db.query('DELETE FROM users WHERE email=ANY($1::text[])',[emails]);
      await db.query('DELETE FROM departments WHERE id=ANY($1::uuid[])',[[areaA,areaB]]);
    } finally { await db.destroy(); delete process.env.DATABASE_URL; delete process.env.APP_ORIGIN; }
  });

  it('calcula cohorte, resoluciones repetidas, reapertura y situación actual dentro del área', async () => {
    const result = await request(app.getHttpServer()).get(path).set('Cookie',cookies[1]!);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      received:1,resolved:2,distinctResolvedRequests:1,
      resolutionHours:{sampleSize:2,mean:36,median:36},
      reopened:1,reopenedRequests:1,reopenRate:1,
      pendingNow:1,inProgressNow:2,unassignedNow:3,
      firstResponseHours:{available:false},overdue:{available:false},
    });
    expect(result.body.operatorLoad).toEqual({assignedNow:1});
    expect(result.body.byChannel).toEqual([{channel:'EMAIL',count:1}]);
    expect(result.body.byCategory).toEqual([{categoryId,categoryName:'Categoría métrica',count:1}]);
    expect(result.body.byDepartment).toEqual([{departmentId:areaA,departmentName:'Métricas A',count:1}]);
    expect(result.body.trend).toEqual([
      {day:'2026-11-30',count:1},{day:'2026-12-01',count:0},
      {day:'2026-12-02',count:0},{day:'2026-12-03',count:0},
    ]);
    expect(result.body.oldestOpen).toHaveLength(4);
    expect(result.body.oldestOpen[0]).toMatchObject({number:'VV-2026-980005',departmentId:areaA,status:'EN_PROCESO'});
    expect(JSON.stringify(result.body)).not.toContain('Contenido reservado');
    expect(JSON.stringify(result.body)).not.toContain('metrics-responsable@example.invalid');
  });

  it('mantiene métricas de período independientes del estado actual y filtra dimensiones actuales', async () => {
    const server = app.getHttpServer();
    const admin = await request(server).get(path).set('Cookie',cookies[0]!);
    expect(admin.status).toBe(200);
    expect(admin.body.received).toBe(2);
    expect(admin.body.resolved).toBe(3);
    const email = await request(server).get(`${path}&channel=EMAIL`).set('Cookie',cookies[1]!);
    expect(email.body).toMatchObject({received:1,resolved:2,pendingNow:1});
    const empty = await request(server).get(`${path}&channel=PRESENCIAL`).set('Cookie',cookies[1]!);
    expect(empty.body).toMatchObject({
      received:0,resolved:0,pendingNow:0,resolutionHours:{sampleSize:0,mean:null,median:null},
      reopenRate:null,
    });
    const recent = await request(server).get('/api/v1/dashboard?from=2026-12-03T00:00:00Z&to=2026-12-04T00:00:00Z')
      .set('Cookie',cookies[1]!);
    expect(recent.body).toMatchObject({received:0,resolved:1,pendingNow:1});
  });

  it('al cambiar de área actual desaparece del reporte histórico del responsable anterior', async () => {
    const db = createDataSource(url); await db.initialize();
    try {
      await db.query('UPDATE requests SET department_id=$2 WHERE id=$1',[requestA,areaB]);
      const old = await request(app.getHttpServer()).get(path).set('Cookie',cookies[1]!);
      expect(old.body).toMatchObject({received:0,resolved:0,distinctResolvedRequests:0});
      const newArea = await request(app.getHttpServer()).get(`${path}&departmentId=${areaB}`).set('Cookie',cookies[0]!);
      expect(newArea.body).toMatchObject({received:2,resolved:3});
    } finally { await db.query('UPDATE requests SET department_id=$2 WHERE id=$1',[requestA,areaA]); await db.destroy(); }
  });
});
