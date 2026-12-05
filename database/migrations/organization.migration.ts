import { MigrationInterface, QueryRunner } from 'typeorm';

export class OrganizationMigration2026120500002 implements MigrationInterface {
  name = 'OrganizationMigration2026120500002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN first_name text, ADD COLUMN last_name text, ADD COLUMN username text');
    await queryRunner.query(
      'CREATE UNIQUE INDEX users_username_lower_unique ON users (lower(username)) WHERE username IS NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE departments ADD COLUMN description text, ADD COLUMN display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE departments DROP COLUMN display_order, DROP COLUMN description');
    await queryRunner.query('DROP INDEX users_username_lower_unique');
    await queryRunner.query('ALTER TABLE users DROP COLUMN username, DROP COLUMN last_name, DROP COLUMN first_name');
  }
}
