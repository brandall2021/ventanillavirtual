import { DataSource } from 'typeorm';
import { InitialMigration2026120500001 } from '../../../../database/migrations/initial.migration';

export function createDataSource(databaseUrl: string): DataSource {
  return new DataSource({
    type: 'postgres',
    url: databaseUrl,
    migrations: [InitialMigration2026120500001],
    synchronize: false,
  });
}
