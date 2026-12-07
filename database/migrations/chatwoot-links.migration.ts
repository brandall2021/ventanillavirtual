import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChatwootLinksMigration2026120700005 implements MigrationInterface {
  name = 'ChatwootLinksMigration2026120700005';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE chatwoot_conversations (
        account_id bigint NOT NULL CHECK (account_id > 0),
        display_id bigint NOT NULL CHECK (display_id > 0),
        external_status text CHECK (external_status IN ('open','resolved','pending','snoozed')),
        inbox_id bigint CHECK (inbox_id > 0),
        last_external_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (account_id,display_id)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE request_conversations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        request_id uuid NOT NULL REFERENCES requests(id) ON DELETE RESTRICT,
        account_id bigint NOT NULL CHECK (account_id > 0),
        display_id bigint NOT NULL CHECK (display_id > 0),
        created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (request_id,account_id,display_id)
      )
    `);
    await queryRunner.query('CREATE INDEX request_conversations_request_idx ON request_conversations(request_id,created_at,id)');
    await queryRunner.query('CREATE INDEX request_conversations_external_idx ON request_conversations(account_id,display_id)');
    await queryRunner.query(`
      CREATE TABLE chatwoot_deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        account_id bigint NOT NULL CHECK (account_id > 0),
        delivery_key char(64) NOT NULL CHECK (delivery_key ~ '^[0-9a-f]{64}$'),
        event text NOT NULL CHECK (event IN ('conversation_created','conversation_updated','conversation_status_changed')),
        display_id bigint NOT NULL CHECK (display_id > 0),
        received_at timestamptz NOT NULL DEFAULT now(),
        processed_at timestamptz,
        UNIQUE (account_id,delivery_key)
      )
    `);
    await queryRunner.query('CREATE INDEX chatwoot_deliveries_received_idx ON chatwoot_deliveries(received_at,id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE chatwoot_deliveries');
    await queryRunner.query('DROP TABLE request_conversations');
    await queryRunner.query('DROP TABLE chatwoot_conversations');
  }
}
