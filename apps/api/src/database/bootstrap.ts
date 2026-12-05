import { createInterface } from 'node:readline';
import { validateEnv } from '../config/env';
import { createDataSource } from './data-source';
import { bootstrapSuperadmin } from './bootstrap-superadmin';

async function main(): Promise<void> {
  if (process.stdin.isTTY) throw new Error('Se requieren dos líneas por stdin: correo y contraseña (sin eco)');
  const { databaseUrl } = validateEnv(process.env);
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  const lines: string[] = [];
  for await (const line of input) {
    lines.push(line);
    if (lines.length === 2) break;
  }
  if (lines.length !== 2) throw new Error('Faltan correo y contraseña en stdin');
  const db = createDataSource(databaseUrl);
  try {
    await db.initialize();
    const id = await bootstrapSuperadmin(db, lines[0]!, lines[1]!);
    console.info(`Cuenta administrativa inicial creada: ${id}`);
  } finally {
    if (db.isInitialized) await db.destroy();
  }
}

main().catch(() => {
  // Los errores del driver pueden incluir credenciales de conexión; no imprimir stack ni entrada.
  console.error('No se pudo crear el administrador inicial. Verifique la configuración y que no exista otro.');
  process.exitCode = 1;
});
