import { DataSource } from 'typeorm';
import { InitialMigration2026120500001 } from '../../../../database/migrations/initial.migration';
import { OrganizationMigration2026120500002 } from '../../../../database/migrations/organization.migration';
import { TeamsCategoriesMigration2026120500003 } from '../../../../database/migrations/teams-categories.migration';
import { RequestsHistoryMigration2026120700004 } from '../../../../database/migrations/requests-history.migration';
import { ChatwootLinksMigration2026120700005 } from '../../../../database/migrations/chatwoot-links.migration';
import { FaqMigration2026120700006 } from '../../../../database/migrations/faq.migration';
import { OAuthMigration2026121200007 } from '../../../../database/migrations/oauth.migration';

export function createDataSource(databaseUrl: string): DataSource {
  return new DataSource({
    type: 'postgres',
    url: databaseUrl,
    migrations: [InitialMigration2026120500001, OrganizationMigration2026120500002,
      TeamsCategoriesMigration2026120500003, RequestsHistoryMigration2026120700004,
      ChatwootLinksMigration2026120700005, FaqMigration2026120700006,
      OAuthMigration2026121200007],
    synchronize: false,
  });
}
