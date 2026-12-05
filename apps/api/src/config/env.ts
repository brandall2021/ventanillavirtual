export interface RuntimeConfig { databaseUrl: string; appOrigin: string; exposeDocs: boolean }

export function validateEnv(env: NodeJS.ProcessEnv): RuntimeConfig {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL es obligatoria');
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)
    || !url.username || !url.password) {
    throw new Error('DATABASE_URL debe ser una URL PostgreSQL con usuario y contraseña');
  }
  if (!env.APP_ORIGIN) throw new Error('APP_ORIGIN es obligatorio');
  const origin = new URL(env.APP_ORIGIN);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== env.APP_ORIGIN
    || (env.NODE_ENV === 'production' && origin.protocol !== 'https:')) {
    throw new Error('APP_ORIGIN debe ser un origen permitido (HTTPS en producción)');
  }
  if (env.EXPOSE_DOCS && !['true', 'false'].includes(env.EXPOSE_DOCS)) throw new Error('EXPOSE_DOCS inválido');
  const exposeDocs = env.EXPOSE_DOCS === 'true';
  if (env.NODE_ENV === 'production' && exposeDocs) {
    throw new Error('Documentación interactiva no disponible en producción');
  }
  return { databaseUrl: env.DATABASE_URL, appOrigin: env.APP_ORIGIN, exposeDocs };
}
