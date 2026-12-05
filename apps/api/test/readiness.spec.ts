import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';

describe('GET /ready', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app?.close(); });

  it('responde 503 si no se configuró PostgreSQL', async () => {
    const old = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      expect((await request(app.getHttpServer()).get('/ready')).status).toBe(503);
    } finally {
      if (old !== undefined) process.env.DATABASE_URL = old;
    }
  });
});
