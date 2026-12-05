import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { createDataSource } from './database/data-source';

@Controller()
export class HealthController {
  @Get('/health')
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('/ready')
  async ready(): Promise<{ status: 'ready' }> {
    if (!process.env.DATABASE_URL) throw new ServiceUnavailableException('PostgreSQL no configurado');
    const db = createDataSource(process.env.DATABASE_URL);
    try {
      await db.initialize();
      const result: { present: string | null }[] = await db.query(
        "SELECT to_regclass('public.sessions') AS present",
      );
      if (!result[0]?.present) throw new Error('schema no migrado');
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException('PostgreSQL no disponible o sin migrar');
    } finally {
      if (db.isInitialized) await db.destroy();
    }
  }
}
