import { MigrationInterface, QueryRunner } from 'typeorm';

export class TeamsCategoriesMigration2026120500003 implements MigrationInterface {
  name = 'TeamsCategoriesMigration2026120500003';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE teams (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        department_id uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
        name text NOT NULL CHECK (length(btrim(name)) > 0),
        chatwoot_team_id bigint,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query('CREATE UNIQUE INDEX teams_department_name_unique ON teams (department_id, lower(name))');
    await queryRunner.query('CREATE INDEX teams_department_active_idx ON teams (department_id, active)');
    await queryRunner.query(`
      CREATE TABLE user_teams (
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        team_id uuid NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
        PRIMARY KEY (user_id, team_id)
      )
    `);
    await queryRunner.query('CREATE INDEX user_teams_team_idx ON user_teams (team_id)');
    await queryRunner.query(`
      CREATE TABLE categories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code text NOT NULL CHECK (length(btrim(code)) > 0),
        name text NOT NULL CHECK (length(btrim(name)) > 0),
        description text,
        suggested_department_id uuid REFERENCES departments(id) ON DELETE RESTRICT,
        default_priority text NOT NULL DEFAULT 'NORMAL'
          CHECK (default_priority IN ('BAJA', 'NORMAL', 'ALTA', 'URGENTE')),
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query('CREATE UNIQUE INDEX categories_code_lower_unique ON categories (lower(code))');
    await queryRunner.query('CREATE INDEX categories_suggested_department_idx ON categories (suggested_department_id)');
    await queryRunner.query('CREATE INDEX categories_active_name_idx ON categories (active, name, id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE categories');
    await queryRunner.query('DROP TABLE user_teams');
    await queryRunner.query('DROP TABLE teams');
  }
}
