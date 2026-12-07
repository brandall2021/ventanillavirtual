import { MigrationInterface, QueryRunner } from 'typeorm';

export class FaqMigration2026120700006 implements MigrationInterface {
  name = 'FaqMigration2026120700006';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE faq_categories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
        description text CHECK (description IS NULL OR length(description) <= 1000),
        display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query('CREATE UNIQUE INDEX faq_categories_name_lower_idx ON faq_categories(lower(name))');
    await queryRunner.query('CREATE INDEX faq_categories_order_idx ON faq_categories(display_order,id)');
    await queryRunner.query(`
      CREATE TABLE faq_questions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        category_id uuid NOT NULL REFERENCES faq_categories(id) ON DELETE RESTRICT,
        question text NOT NULL CHECK (length(btrim(question)) BETWEEN 1 AND 500),
        keywords text[] NOT NULL DEFAULT '{}' CHECK (cardinality(keywords) <= 20),
        status text NOT NULL DEFAULT 'BORRADOR' CHECK (status IN ('BORRADOR','APROBADA','PUBLICADA')),
        publication_channel text NOT NULL DEFAULT 'INTERNO' CHECK (publication_channel='INTERNO'),
        active boolean NOT NULL DEFAULT true,
        published_answer_id uuid,
        created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT faq_published_answer_check CHECK ((status='PUBLICADA') = (published_answer_id IS NOT NULL))
      )
    `);
    await queryRunner.query('CREATE INDEX faq_questions_category_status_idx ON faq_questions(category_id,status,id)');
    await queryRunner.query(`
      CREATE TABLE faq_answers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        question_id uuid NOT NULL REFERENCES faq_questions(id) ON DELETE RESTRICT,
        version integer NOT NULL CHECK (version > 0),
        body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 8000),
        authored_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        authored_at timestamptz NOT NULL DEFAULT now(),
        approved_by uuid REFERENCES users(id) ON DELETE RESTRICT,
        approved_at timestamptz,
        valid_from timestamptz,
        valid_until timestamptz,
        UNIQUE (question_id,version),
        UNIQUE (question_id,id),
        CONSTRAINT faq_approval_pair_check CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
        CONSTRAINT faq_approval_distinct_check CHECK (approved_by IS NULL OR approved_by <> authored_by),
        CONSTRAINT faq_valid_range_check CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_from < valid_until)
      )
    `);
    await queryRunner.query(`
      ALTER TABLE faq_questions ADD CONSTRAINT faq_question_answer_fk
      FOREIGN KEY (id,published_answer_id) REFERENCES faq_answers(question_id,id) ON DELETE RESTRICT
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE faq_questions DROP CONSTRAINT faq_question_answer_fk');
    await queryRunner.query('DROP TABLE faq_answers');
    await queryRunner.query('DROP TABLE faq_questions');
    await queryRunner.query('DROP TABLE faq_categories');
  }
}
