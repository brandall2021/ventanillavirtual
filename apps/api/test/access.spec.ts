import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { createDataSource } from '../src/database/data-source';
import { seedDevelopment } from '../../../database/seeds/dev-seed';

const url = process.env.VV_TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/vv_test') {
  throw new Error('VV_TEST_DATABASE_URL debe apuntar a 127.0.0.1/vv_test');
}
const origin = 'http://localhost:4200';
const password = 'contraseña-ficticia-de-prueba';

describe('autorización de áreas', () => {
  let app: INestApplication;
  let db: ReturnType<typeof createDataSource>;
  let areaA: string;
  let areaB: string;
  const users = ['responsable-acceso@example.invalid', 'operador-acceso@example.invalid', 'admin-acceso@example.invalid'];

  async function cookie(email: string): Promise<string> {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', origin)
      .send({ email, password });
    expect(response.status).toBe(201);
    const header: unknown = response.headers['set-cookie'];
    return Array.isArray(header) ? header[0] as string : String(header);
  }

  beforeAll(async () => {
    db = createDataSource(url);
    await db.initialize();
    await db.runMigrations();
    await db.query('DELETE FROM users WHERE email = ANY($1)', [users]);
    await db.query("DELETE FROM departments WHERE code IN ('acceso-a-test','acceso-b-test')");
    const insertedA: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES ('acceso-a-test','Área A ficticia') RETURNING id",
    );
    const insertedB: { id: string }[] = await db.query(
      "INSERT INTO departments(code,name) VALUES ('acceso-b-test','Área B ficticia') RETURNING id",
    );
    areaA = insertedA[0]!.id;
    areaB = insertedB[0]!.id;
    for (const role of ['RESPONSABLE_AREA', 'OPERADOR', 'ADMIN_FACE']) {
      await db.query('INSERT INTO roles(code) VALUES ($1) ON CONFLICT (code) DO NOTHING', [role]);
    }
    for (const [email, role] of users.map((email, index) => [email, ['RESPONSABLE_AREA', 'OPERADOR', 'ADMIN_FACE'][index]!] as const)) {
      const rows: { id: string }[] = await db.query(
        'INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id',
        [email, await hash(password)],
      );
      await db.query(
        'INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2',
        [rows[0]!.id, role],
      );
      if (role !== 'ADMIN_FACE') {
        await db.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [rows[0]!.id, areaA]);
      }
    }
    await db.destroy();
    process.env.DATABASE_URL = url;
    process.env.APP_ORIGIN = origin;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    const cleanup = createDataSource(url);
    await cleanup.initialize();
    await cleanup.query('DELETE FROM users WHERE email = ANY($1)', [users]);
    await cleanup.query("DELETE FROM departments WHERE code IN ('acceso-a-test','acceso-b-test')");
    await cleanup.destroy();
    delete process.env.DATABASE_URL;
    delete process.env.APP_ORIGIN;
  });

  it('exige una sesión para leer un área', async () => {
    expect((await request(app.getHttpServer()).get(`/api/v1/departments/${areaA}`)).status).toBe(401);
  });

  it('limita al responsable al área asignada aunque conozca otro UUID', async () => {
    const session = await cookie(users[0]!);
    const own = await request(app.getHttpServer()).get(`/api/v1/departments/${areaA}`).set('Cookie', session);
    expect(own.status).toBe(200);
    expect(own.body).toEqual({ id: areaA, name: 'Área A ficticia' });
    expect((await request(app.getHttpServer()).get(`/api/v1/departments/${areaB}`).set('Cookie', session)).status).toBe(403);
  });

  it('niega al operador sin permiso incluso en su propia área', async () => {
    expect((await request(app.getHttpServer()).get(`/api/v1/departments/${areaA}`)
      .set('Cookie', await cookie(users[1]!))).status).toBe(403);
  });

  it('permite a ADMIN_FACE consultar áreas existentes sin membresía', async () => {
    expect((await request(app.getHttpServer()).get(`/api/v1/departments/${areaB}`)
      .set('Cookie', await cookie(users[2]!))).body).toEqual({ id: areaB, name: 'Área B ficticia' });
  });

  it('hace que la cookie de login alcance las rutas protegidas fuera de auth', async () => {
    const session = await cookie(users[0]!);
    expect(session).toContain('Path=/api/v1');
    expect(session).not.toContain('Path=/api/v1/auth');
  });

  it('siembra solo roles y permisos ficticios en la BD local y nunca credenciales', async () => {
    const seedDb = createDataSource(url);
    await seedDb.initialize();
    const before: { count: string }[] = await seedDb.query('SELECT count(*)::text as count FROM users');
    await seedDevelopment(seedDb, url, 'development');
    await seedDevelopment(seedDb, url, 'development');
    const roles: { code: string }[] = await seedDb.query("SELECT code FROM roles WHERE code='SUPERADMIN'");
    const permission: { code: string }[] = await seedDb.query("SELECT code FROM permissions WHERE code='roles:write'");
    const after: { count: string }[] = await seedDb.query('SELECT count(*)::text as count FROM users');
    expect(roles).toEqual([{ code: 'SUPERADMIN' }]);
    expect(permission).toEqual([{ code: 'roles:write' }]);
    expect(after).toEqual(before);
    await expect(seedDevelopment(seedDb, url, 'production')).rejects.toThrow();
    await seedDb.destroy();
  });
});
