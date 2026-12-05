import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { QueryFailedError, QueryRunner } from 'typeorm';
import { DatabaseService } from '../database/database.service';
import { CreateCategoryDto, UpdateCategoryDto } from './categories.dto';

type CategoryRow = {
  id: string; code: string; name: string; description: string | null;
  suggested_department_id: string | null; default_priority: string; active: boolean;
};

function publicCategory(row: CategoryRow) {
  return {
    id: row.id, code: row.code, name: row.name, description: row.description,
    suggestedDepartmentId: row.suggested_department_id,
    defaultPriority: row.default_priority, active: row.active,
  };
}

@Injectable()
export class CategoriesService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async list(page: number, limit: number, q: string, active?: boolean) {
    const text = q.trim().replace(/[\\%_]/g, '\\$&');
    const params: (string | number | boolean)[] = [`%${text}%`];
    let where = "(name ILIKE $1 ESCAPE '\\' OR code ILIKE $1 ESCAPE '\\')";
    if (active !== undefined) {
      params.push(active);
      where += ` AND active=$${params.length}`;
    }
    const [count]: { count: string }[] = await this.database.connection().query(
      `SELECT count(*)::text AS count FROM categories WHERE ${where}`, params,
    );
    const rows: CategoryRow[] = await this.database.connection().query(
      `SELECT id,code,name,description,suggested_department_id,default_priority,active
       FROM categories WHERE ${where} ORDER BY name,id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    return { items: rows.map(publicCategory), total: Number(count?.count ?? 0), page, limit };
  }

  async get(id: string) {
    const rows: CategoryRow[] = await this.database.connection().query(
      'SELECT id,code,name,description,suggested_department_id,default_priority,active FROM categories WHERE id=$1',
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Categoría no encontrada');
    return publicCategory(rows[0]);
  }

  private async checkDepartment(runner: QueryRunner, id: string | null | undefined): Promise<void> {
    if (id == null) return;
    const rows: { id: string }[] = await runner.query(
      'SELECT id FROM departments WHERE id=$1 AND active=true FOR SHARE', [id],
    );
    if (!rows[0]) throw new ConflictException('Área sugerida inactiva o inexistente');
  }

  async create(actorId: string, data: CreateCategoryDto) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await this.checkDepartment(runner, data.suggestedDepartmentId);
      const rows: CategoryRow[] = await runner.query(
        `INSERT INTO categories(code,name,description,suggested_department_id,default_priority)
         VALUES($1,$2,$3,$4,$5)
         RETURNING id,code,name,description,suggested_department_id,default_priority,active`,
        [data.code, data.name.trim(), data.description ?? null,
          data.suggestedDepartmentId ?? null, data.defaultPriority ?? 'NORMAL'],
      );
      const category = rows[0]!;
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'CATEGORY_CREATED', JSON.stringify({ categoryId: category.id })]);
      await runner.commitTransaction();
      return publicCategory(category);
    } catch (error) {
      await runner.rollbackTransaction();
      this.rethrowDuplicate(error);
    } finally {
      await runner.release();
    }
  }

  async update(actorId: string, id: string, data: UpdateCategoryDto) {
    if (!Object.keys(data).length) throw new BadRequestException('No hay cambios');
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      if (data.suggestedDepartmentId !== undefined) {
        await this.checkDepartment(runner, data.suggestedDepartmentId);
      }
      const [rows]: [CategoryRow[], number] = await runner.query(
        `UPDATE categories SET
           name=COALESCE($2,name),
           description=CASE WHEN $3::boolean THEN $4 ELSE description END,
           suggested_department_id=CASE WHEN $5::boolean THEN $6::uuid ELSE suggested_department_id END,
           default_priority=COALESCE($7,default_priority),
           active=COALESCE($8,active),
           updated_at=now()
         WHERE id=$1 RETURNING id,code,name,description,suggested_department_id,default_priority,active`,
        [id, data.name?.trim() ?? null, data.description !== undefined, data.description ?? null,
          data.suggestedDepartmentId !== undefined, data.suggestedDepartmentId ?? null,
          data.defaultPriority ?? null, data.active ?? null],
      );
      if (!rows[0]) throw new NotFoundException('Categoría no encontrada');
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'CATEGORY_UPDATED', JSON.stringify({ categoryId: id })]);
      await runner.commitTransaction();
      return publicCategory(rows[0]);
    } catch (error) {
      await runner.rollbackTransaction();
      this.rethrowDuplicate(error);
    } finally {
      await runner.release();
    }
  }

  private rethrowDuplicate(error: unknown): never {
    if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
      throw new ConflictException('Código de categoría duplicado');
    }
    throw error;
  }
}
