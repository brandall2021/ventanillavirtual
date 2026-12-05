export function validateEnv(env: NodeJS.ProcessEnv): { databaseUrl: string } {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL es obligatoria');
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) {
    throw new Error('DATABASE_URL debe ser una URL PostgreSQL válida');
  }
  return { databaseUrl: env.DATABASE_URL };
}
