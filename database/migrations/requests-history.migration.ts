import { MigrationInterface, QueryRunner } from 'typeorm';

export class RequestsHistoryMigration2026120700004 implements MigrationInterface {
  name = 'RequestsHistoryMigration2026120700004';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE request_counters (
        year integer PRIMARY KEY CHECK (year BETWEEN 2000 AND 9999),
        last_value bigint NOT NULL CHECK (last_value BETWEEN 1 AND 999999)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        number text NOT NULL UNIQUE CHECK (number ~ '^VV-[0-9]{4}-[0-9]{6}$'),
        title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
        description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 4000),
        contact_name text CHECK (contact_name IS NULL OR length(contact_name) <= 160),
        contact_email text CHECK (contact_email IS NULL OR length(contact_email) <= 254),
        channel text CHECK (channel IN ('PRESENCIAL','TELEFONO','EMAIL','WEB')),
        category_id uuid REFERENCES categories(id) ON DELETE RESTRICT,
        department_id uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
        assigned_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
        priority text NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('BAJA','NORMAL','ALTA','URGENTE')),
        status text NOT NULL DEFAULT 'RECIBIDA'
          CHECK (status IN ('RECIBIDA','PENDIENTE','EN_PROCESO','ESPERANDO_ESTUDIANTE','DERIVADA',
                            'RESUELTA','CERRADA','REABIERTA')),
        resolution text,
        closure_reason text,
        closed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
        created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        closed_at timestamptz,
        version integer NOT NULL DEFAULT 1 CHECK (version >= 1)
      )
    `);
    await queryRunner.query('CREATE INDEX requests_department_status_created_idx ON requests(department_id,status,created_at DESC,id DESC)');
    await queryRunner.query('CREATE INDEX requests_assigned_created_idx ON requests(assigned_user_id,created_at DESC)');
    await queryRunner.query('CREATE INDEX requests_category_created_idx ON requests(category_id,created_at DESC)');
    await queryRunner.query(`
      CREATE TABLE request_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        request_id uuid NOT NULL REFERENCES requests(id) ON DELETE RESTRICT,
        actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        action text NOT NULL CHECK (action IN ('CREATED','ASSIGNED','DERIVED','STATUS_CHANGED','CLOSED',
          'REOPENED','PRIORITY_CHANGED','NOTE_ADDED')),
        from_status text,
        to_status text,
        from_department_id uuid REFERENCES departments(id) ON DELETE RESTRICT,
        to_department_id uuid REFERENCES departments(id) ON DELETE RESTRICT,
        from_assignee_id uuid REFERENCES users(id) ON DELETE RESTRICT,
        to_assignee_id uuid REFERENCES users(id) ON DELETE RESTRICT,
        detail text CHECK (detail IS NULL OR length(detail) BETWEEN 1 AND 4000),
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query('CREATE INDEX request_history_request_time_idx ON request_history(request_id,created_at,id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE request_history');
    await queryRunner.query('DROP TABLE requests');
    await queryRunner.query('DROP TABLE request_counters');
  }
}
