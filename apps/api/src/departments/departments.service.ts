import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { DatabaseService } from '../database/database.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from './departments.dto';

type DepartmentRow = {
  id: string; code: string; name: string; description: string | null; display_order: number; active: boolean;
};

function publicDepartment(row: DepartmentRow) {
  return {
    id: row.id, code: row.code, name: row.name, description: row.description,
    displayOrder: row.display_order, active: row.active,
  };
}

@Injectable()
export class DepartmentsService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async list(page: number, limit: number, q: string, active?: boolean) {
    const text = q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&');
    const filter = active === undefined ? '' : 'AND active=$2';
    const params: (string | boolean)[] = [`%${text}%`];
    if (active !== undefined) params.push(active);
    const where = `(code ILIKE $1 ESCAPE '\\' OR name ILIKE $1 ESCAPE '\\') ${filter}`;
    const total: { count: string }[] = await this.database.connection().query(
      `SELECT count(*)::text AS count FROM departments WHERE ${where}`, params,
    );
    const rows: DepartmentRow[] = await this.database.connection().query(
      `SELECT id,code,name,description,display_order,active FROM departments WHERE ${where}
       ORDER BY display_order, name, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    return { items: rows.map(publicDepartment), total: Number(total[0]?.count ?? 0), page, limit };
  }

  async create(actorId: string, data: CreateDepartmentDto) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const rows: DepartmentRow[] = await runner.query(
        `INSERT INTO departments(code,name,description,display_order) VALUES($1,$2,$3,$4)
         RETURNING id,code,name,description,display_order,active`,
        [data.code, data.name.trim(), data.description ?? null, data.displayOrder ?? 0],
      );
      const row = rows[0]!;
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)', [
        actorId, 'DEPARTMENT_CREATED', JSON.stringify({ departmentId: row.id }),
      ]);
      await runner.commitTransaction();
      return publicDepartment(row);
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Código de área duplicado');
      }
      throw error;
    } finally {
      await runner.release();
    }
  }

  async update(actorId: string, id: string, data: UpdateDepartmentDto) {
    if (!Object.keys(data).length) throw new BadRequestException('No hay cambios');
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const [rows]: [DepartmentRow[], number] = await runner.query(
        `UPDATE departments SET
          name=COALESCE($2,name), description=COALESCE($3,description),
          display_order=COALESCE($4,display_order), active=COALESCE($5,active)
         WHERE id=$1 RETURNING id,code,name,description,display_order,active`,
        [id, data.name?.trim() ?? null, data.description ?? null, data.displayOrder ?? null, data.active ?? null],
      );
      if (!rows[0]) throw new NotFoundException('Área no encontrada');
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)', [
        actorId, 'DEPARTMENT_UPDATED', JSON.stringify({ departmentId: id }),
      ]);
      await runner.commitTransaction();
      return publicDepartment(rows[0]);
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }
}
