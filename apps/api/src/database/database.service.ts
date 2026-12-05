import { Injectable, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createDataSource } from './data-source';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private db: DataSource | null = null;

  async onModuleInit(): Promise<void> {
    if (process.env.DATABASE_URL) {
      this.db = createDataSource(process.env.DATABASE_URL);
      await this.db.initialize();
    }
  }

  connection(): DataSource {
    if (!this.db?.isInitialized) throw new ServiceUnavailableException('PostgreSQL no disponible');
    return this.db;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.db?.isInitialized) await this.db.destroy();
  }
}
