import { MigrationInterface, QueryRunner } from 'typeorm';

export class OAuthMigration2026121200007 implements MigrationInterface {
  name = 'OAuthMigration2026121200007';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN google_sub text');
    await queryRunner.query(
      'CREATE UNIQUE INDEX users_google_sub_unique ON users (google_sub) WHERE google_sub IS NOT NULL',
    );
    await queryRunner.query('ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL');
    await queryRunner.query(`
      CREATE TABLE oauth_flows (
        state_hash char(64) PRIMARY KEY,
        code_verifier text NOT NULL,
        return_to text,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz
      )
    `);
    await queryRunner.query('CREATE INDEX oauth_flows_expires_at_idx ON oauth_flows (expires_at)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Solo para base vacía/local: falla si existen usuarios sin contraseña.
    await queryRunner.query('DROP TABLE oauth_flows');
    await queryRunner.query('DROP INDEX users_google_sub_unique');
    await queryRunner.query('ALTER TABLE users DROP COLUMN google_sub');
    await queryRunner.query('ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL');
  }
}
