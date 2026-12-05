import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env';

const validDb = 'postgresql://usuario:clave@database:5432/ventanilla';

describe('configuración de arranque', () => {
  it('rechaza credenciales o URL de BD ausentes y no PostgreSQL', () => {
    expect(() => validateEnv({ DATABASE_URL: '' })).toThrow();
    expect(() => validateEnv({ DATABASE_URL: 'sqlite:///tmp/vv' })).toThrow();
    expect(() => validateEnv({ DATABASE_URL: 'postgresql://database/ventanilla' })).toThrow();
  });

  it('requiere origen HTTPS declarado en producción y prohíbe documentación pública', () => {
    expect(() => validateEnv({ NODE_ENV: 'production', DATABASE_URL: validDb })).toThrow();
    expect(() => validateEnv({ NODE_ENV: 'production', DATABASE_URL: validDb, APP_ORIGIN: 'http://example.invalid' })).toThrow();
    expect(() => validateEnv({
      NODE_ENV: 'production', DATABASE_URL: validDb, APP_ORIGIN: 'https://ventanilla.example.invalid',
      EXPOSE_DOCS: 'true',
    })).toThrow();
    expect(validateEnv({
      NODE_ENV: 'production', DATABASE_URL: validDb, APP_ORIGIN: 'https://ventanilla.example.invalid',
    }).appOrigin).toBe('https://ventanilla.example.invalid');
  });

  it('permite desarrollo local con origen HTTP sin publicar documentación por defecto', () => {
    expect(validateEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test',
      APP_ORIGIN: 'http://localhost:4200',
    }).exposeDocs).toBe(false);
  });
});
