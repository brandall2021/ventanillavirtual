import { BadRequestException, ConflictException, HttpException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { QueryFailedError, QueryRunner } from 'typeorm';
import { DatabaseService } from '../database/database.service';
import { CreateFaqCategoryDto, CreateFaqQuestionDto, UpdateFaqCategoryDto, UpdateFaqQuestionDto } from './faq.dto';

type CategoryRow = {
  id: string; name: string; description: string | null; display_order: number; active: boolean;
};
type QuestionRow = {
  id: string; category_id: string; question: string; keywords: string[];
  status: string; publication_channel: string; active: boolean; published_answer_id: string | null;
};
type AnswerRow = {
  id: string; version: number; body: string; authored_by: string; authored_at: Date;
  approved_by: string | null; approved_at: Date | null;
  valid_from: Date | null; valid_until: Date | null;
};

const publicCategory = (row: CategoryRow) => ({
  id: row.id, name: row.name, description: row.description,
  displayOrder: row.display_order, active: row.active,
});
const publicQuestion = (row: QuestionRow) => ({
  id: row.id, categoryId: row.category_id, question: row.question, keywords: row.keywords,
  status: row.status, publicationChannel: row.publication_channel,
  active: row.active, publishedAnswerId: row.published_answer_id,
});
const publicAnswer = (row: AnswerRow) => ({
  id: row.id, version: row.version, body: row.body, authoredBy: row.authored_by,
  authoredAt: row.authored_at, approvedBy: row.approved_by, approvedAt: row.approved_at,
  validFrom: row.valid_from, validUntil: row.valid_until,
});

@Injectable()
export class FaqService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private async write<T>(operation: (runner: QueryRunner) => Promise<T>): Promise<T> {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const result = await operation(runner);
      await runner.commitTransaction();
      return result;
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof HttpException) throw error;
      if (error instanceof QueryFailedError) {
        const code = (error.driverError as { code?: string }).code;
        if (code === '23505') throw new ConflictException('Registro duplicado');
        if (code === '23503' || code === '23514') throw new ConflictException('Relación o estado inválido');
      }
      // Los parámetros SQL pueden contener textos privados; nunca pasar `cause` al logger.
      throw new InternalServerErrorException('No fue posible guardar el cambio');
    } finally {
      await runner.release();
    }
  }

  async categories(page: number, limit: number, q: string) {
    const term = `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`;
    const [count]: { count: string }[] = await this.database.connection().query(
      "SELECT count(*)::text AS count FROM faq_categories WHERE name ILIKE $1 ESCAPE '\\'", [term],
    );
    const rows: CategoryRow[] = await this.database.connection().query(
      `SELECT id,name,description,display_order,active FROM faq_categories
       WHERE name ILIKE $1 ESCAPE '\\' ORDER BY display_order,id LIMIT $2 OFFSET $3`,
      [term, limit, (page - 1) * limit],
    );
    return { items: rows.map(publicCategory), total: Number(count?.count ?? 0), page, limit };
  }

  createCategory(actorId: string, dto: CreateFaqCategoryDto) {
    return this.write(async (tx) => {
      const [row]: CategoryRow[] = await tx.query(
        `INSERT INTO faq_categories(name,description,display_order)
         VALUES($1,$2,$3) RETURNING id,name,description,display_order,active`,
        [dto.name.trim(), dto.description ?? null, dto.displayOrder ?? 0],
      );
      await tx.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'FAQ_CATEGORY_CREATED', JSON.stringify({ categoryId: row!.id })]);
      return publicCategory(row!);
    });
  }

  updateCategory(actorId: string, id: string, dto: UpdateFaqCategoryDto) {
    if (!Object.keys(dto).length) throw new BadRequestException('No hay cambios');
    return this.write(async (tx) => {
      const rows: { id: string }[] = await tx.query('SELECT id FROM faq_categories WHERE id=$1 FOR UPDATE', [id]);
      if (!rows[0]) throw new NotFoundException('Categoría FAQ no encontrada');
      const [result]: [CategoryRow[], number] = await tx.query(
        `UPDATE faq_categories SET name=COALESCE($2,name),
         description=CASE WHEN $3::boolean THEN $4 ELSE description END,
         display_order=COALESCE($5,display_order),active=COALESCE($6,active),updated_at=now()
         WHERE id=$1 RETURNING id,name,description,display_order,active`,
        [id, dto.name?.trim() ?? null, dto.description !== undefined, dto.description ?? null,
          dto.displayOrder ?? null, dto.active ?? null],
      );
      await tx.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'FAQ_CATEGORY_UPDATED', JSON.stringify({ categoryId: id })]);
      return publicCategory(result[0]!);
    });
  }

  async questions(page: number, limit: number, q: string) {
    const term = `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`;
    const [count]: { count: string }[] = await this.database.connection().query(
      "SELECT count(*)::text AS count FROM faq_questions WHERE question ILIKE $1 ESCAPE '\\'", [term],
    );
    const rows: QuestionRow[] = await this.database.connection().query(
      `SELECT id,category_id,question,keywords,status,publication_channel,active,published_answer_id
       FROM faq_questions WHERE question ILIKE $1 ESCAPE '\\' ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`,
      [term, limit, (page - 1) * limit],
    );
    return { items: rows.map(publicQuestion), total: Number(count?.count ?? 0), page, limit };
  }

  async question(id: string) {
    const rows: QuestionRow[] = await this.database.connection().query(
      'SELECT id,category_id,question,keywords,status,publication_channel,active,published_answer_id FROM faq_questions WHERE id=$1',
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Pregunta FAQ no encontrada');
    const answers: AnswerRow[] = await this.database.connection().query(
      'SELECT id,version,body,authored_by,authored_at,approved_by,approved_at,valid_from,valid_until FROM faq_answers WHERE question_id=$1 ORDER BY version',
      [id],
    );
    return { ...publicQuestion(rows[0]), answers: answers.map(publicAnswer) };
  }

  createQuestion(actorId: string, dto: CreateFaqQuestionDto) {
    return this.write(async (tx) => {
      const category: { id: string }[] = await tx.query(
        'SELECT id FROM faq_categories WHERE id=$1 AND active=true FOR SHARE', [dto.categoryId],
      );
      if (!category[0]) throw new ConflictException('Categoría FAQ inactiva o inexistente');
      const keywords = this.keywords(dto.keywords ?? []);
      const [row]: QuestionRow[] = await tx.query(
        `INSERT INTO faq_questions(category_id,question,keywords,created_by)
         VALUES($1,$2,$3,$4)
         RETURNING id,category_id,question,keywords,status,publication_channel,active,published_answer_id`,
        [dto.categoryId, dto.question.trim(), keywords, actorId],
      );
      await tx.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'FAQ_QUESTION_CREATED', JSON.stringify({ questionId: row!.id })]);
      return publicQuestion(row!);
    });
  }

  updateQuestion(actorId: string, id: string, dto: UpdateFaqQuestionDto) {
    if (!Object.keys(dto).length) throw new BadRequestException('No hay cambios');
    return this.write(async (tx) => {
      const rows: { status: string; category_id: string }[] = await tx.query(
        'SELECT status,category_id FROM faq_questions WHERE id=$1 FOR UPDATE', [id],
      );
      if (!rows[0]) throw new NotFoundException('Pregunta FAQ no encontrada');
      if (dto.categoryId !== undefined || dto.question !== undefined || dto.keywords !== undefined) {
        const approved: { exists: boolean }[] = await tx.query(
          'SELECT EXISTS(SELECT 1 FROM faq_answers WHERE question_id=$1 AND approved_at IS NOT NULL) AS exists',
          [id],
        );
        if (rows[0].status !== 'BORRADOR' || approved[0]?.exists) {
          throw new ConflictException('No se puede editar una pregunta aprobada');
        }
        const category: { id: string }[] = await tx.query(
          'SELECT id FROM faq_categories WHERE id=$1 AND active=true FOR SHARE',
          [dto.categoryId ?? rows[0].category_id],
        );
        if (!category[0]) throw new ConflictException('Categoría FAQ inactiva o inexistente');
      }
      const [changed]: [QuestionRow[], number] = await tx.query(
        `UPDATE faq_questions SET category_id=COALESCE($2,category_id),
         question=COALESCE($3,question),
         keywords=CASE WHEN $4::boolean THEN $5::text[] ELSE keywords END,
         active=COALESCE($6,active),updated_at=now()
         WHERE id=$1 RETURNING id,category_id,question,keywords,status,publication_channel,active,published_answer_id`,
        [id, dto.categoryId ?? null, dto.question?.trim() ?? null, dto.keywords !== undefined,
          dto.keywords === undefined ? [] : this.keywords(dto.keywords), dto.active ?? null],
      );
      await tx.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'FAQ_QUESTION_UPDATED', JSON.stringify({ questionId: id })]);
      return publicQuestion(changed[0]!);
    });
  }

  private keywords(values: string[]): string[] {
    const clean = values.map((value) => value.trim());
    if (clean.some((value) => value.length === 0)) throw new BadRequestException('Palabra clave vacía');
    return clean;
  }
}
