import { validateEnv } from '../config/env';
import { createDataSource } from './data-source';

async function main(): Promise<void> {
  const { databaseUrl } = validateEnv(process.env);
  const db = createDataSource(databaseUrl);
  try {
    await db.initialize();
    if (process.argv[2] === 'revert') await db.undoLastMigration();
    else await db.runMigrations();
  } finally {
    if (db.isInitialized) await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('No se pudo aplicar la migración:', error);
  process.exitCode = 1;
});
