import { describe, expect, it } from 'vitest';
import { googleConfigFromEnv, validateEnv } from '../src/config/env';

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

  it('deshabilita Google sin variables y exige el set completo', () => {
    const base = { DATABASE_URL: validDb, APP_ORIGIN: 'http://localhost:4200' };
    expect(validateEnv(base).google).toBeNull();
    expect(() => validateEnv({ ...base, GOOGLE_CLIENT_ID: 'id' })).toThrow();
    expect(() => validateEnv({
      ...base, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secreto',
    })).toThrow();
  });

  it('normaliza el dominio y calcula el redirect por defecto', () => {
    const config = validateEnv({
      DATABASE_URL: validDb,
      APP_ORIGIN: 'https://vvirtual.face-unt.ar',
      NODE_ENV: 'production',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secreto',
      GOOGLE_ALLOWED_DOMAIN: 'Face.UNT.edu.ar',
    }).google;
    expect(config).toEqual({
      clientId: 'id',
      clientSecret: 'secreto',
      allowedDomain: 'face.unt.edu.ar',
      redirectUri: 'https://vvirtual.face-unt.ar/api/v1/auth/google/callback',
    });
  });

  it('rechaza dominios inválidos y normaliza espacios y mayúsculas', () => {
    const base = {
      DATABASE_URL: validDb,
      APP_ORIGIN: 'https://vvirtual.face-unt.ar',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secreto',
    };
    expect(() => validateEnv({ ...base, GOOGLE_ALLOWED_DOMAIN: '-bad..example' }))
      .toThrow('GOOGLE_ALLOWED_DOMAIN inválido');
    expect(validateEnv({
      ...base, GOOGLE_ALLOWED_DOMAIN: '  Face.UNT.edu.ar  ',
    }).google?.allowedDomain).toBe('face.unt.edu.ar');
  });

  it('rechaza redirect de otro origen o HTTP en producción', () => {
    const base = {
      DATABASE_URL: validDb,
      APP_ORIGIN: 'https://vvirtual.face-unt.ar',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secreto',
      GOOGLE_ALLOWED_DOMAIN: 'face.unt.edu.ar',
    };
    expect(() => validateEnv({
      ...base, NODE_ENV: 'production', GOOGLE_REDIRECT_URI: 'http://vvirtual.face-unt.ar/api/v1/auth/google/callback',
    })).toThrow('GOOGLE_REDIRECT_URI debe pertenecer a APP_ORIGIN');
    expect(() => validateEnv({
      ...base, GOOGLE_REDIRECT_URI: 'https://otro.example.invalid/api/v1/auth/google/callback',
    })).toThrow('GOOGLE_REDIRECT_URI debe pertenecer a APP_ORIGIN');
  });

  it('exige HTTPS para el redirect de Google en producción', () => {
    expect(() => googleConfigFromEnv({
      APP_ORIGIN: 'http://localhost:4200',
      NODE_ENV: 'production',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secreto',
      GOOGLE_ALLOWED_DOMAIN: 'face.unt.edu.ar',
    })).toThrow('GOOGLE_REDIRECT_URI debe ser HTTPS en producción');
  });

  it('resuelve Google sin DATABASE_URL', () => {
    expect(googleConfigFromEnv({})).toBeNull();
    expect(googleConfigFromEnv({
      APP_ORIGIN: 'https://vvirtual.face-unt.ar',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secreto',
      GOOGLE_ALLOWED_DOMAIN: 'face.unt.edu.ar',
    })).toEqual({
      clientId: 'id',
      clientSecret: 'secreto',
      allowedDomain: 'face.unt.edu.ar',
      redirectUri: 'https://vvirtual.face-unt.ar/api/v1/auth/google/callback',
    });
  });
});
