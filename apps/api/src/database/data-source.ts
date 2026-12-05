import { DataSource } from 'typeorm';
import { InitialMigration2026120500001 } from '../../../../database/migrations/initial.migration';
import { OrganizationMigration2026120500002 } from '../../../../database/migrations/organization.migration';

export function createDataSource(databaseUrl: string): DataSource {
  return new DataSource({
    type: 'postgres',
    url: databaseUrl,
    migrations: [InitialMigration2026120500001, OrganizationMigration2026120500002],
    synchronize: false,
  });
}
