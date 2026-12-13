export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  allowedDomain: string;
  redirectUri: string;
}

export interface RuntimeConfig {
  databaseUrl: string;
  appOrigin: string;
  exposeDocs: boolean;
  google: GoogleConfig | null;
}

function readGoogleConfig(env: NodeJS.ProcessEnv, appOrigin?: string): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const allowedDomain = (env.GOOGLE_ALLOWED_DOMAIN?.trim() ?? '').toLowerCase();
  const explicitRedirect = env.GOOGLE_REDIRECT_URI?.trim() ?? '';
  if (!clientId && !clientSecret && !allowedDomain && !explicitRedirect) return null;
  if (!clientId || !clientSecret || !allowedDomain) {
    throw new Error('Configuración de Google OAuth incompleta');
  }
  if (!appOrigin) throw new Error('APP_ORIGIN es obligatorio para Google OAuth');
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(allowedDomain)) {
    throw new Error('GOOGLE_ALLOWED_DOMAIN inválido');
  }
  let redirect: URL;
  try {
    redirect = new URL(explicitRedirect || `${appOrigin}/api/v1/auth/google/callback`);
  } catch {
    throw new Error('GOOGLE_REDIRECT_URI inválido');
  }
  if (redirect.origin !== appOrigin) {
    throw new Error('GOOGLE_REDIRECT_URI debe pertenecer a APP_ORIGIN');
  }
  if (env.NODE_ENV === 'production' && redirect.protocol !== 'https:') {
    throw new Error('GOOGLE_REDIRECT_URI debe ser HTTPS en producción');
  }
  return { clientId, clientSecret, allowedDomain, redirectUri: redirect.toString() };
}

// Exportada para que el módulo de auth no dependa de DATABASE_URL en tests de salud.
export function googleConfigFromEnv(env: NodeJS.ProcessEnv): GoogleConfig | null {
  return readGoogleConfig(env, env.APP_ORIGIN);
}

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
  const google = readGoogleConfig(env, env.APP_ORIGIN);
  return { databaseUrl: env.DATABASE_URL, appOrigin: env.APP_ORIGIN, exposeDocs, google };
}
