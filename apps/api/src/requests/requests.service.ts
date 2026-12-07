import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ScopeService } from '../access/scope.service';
import { DatabaseService } from '../database/database.service';
import { AssignRequestDto, CreateRequestDto, DeriveRequestDto, NoteRequestDto, PriorityRequestDto, StatusRequestDto } from './requests.dto';
import { allowedTransition, OPEN_STATUSES, RequestStatus } from './request-transitions';

export type RequestRow = {
  id: string; number: string; title: string; description: string; contact_name: string | null;
  contact_email: string | null; channel: string | null; category_id: string | null; department_id: string;
  assigned_user_id: string | null; priority: string; status: string; resolution: string | null;
  closure_reason: string | null; closed_by: string | null; closed_at: Date | null;
  created_by: string; created_at: Date; updated_at: Date; version: number;
};

type RequestFilters = {
  number?: string; departmentId?: string; categoryId?: string; assignedUserId?: string;
  status?: string; priority?: string; channel?: string; unassigned?: string; from?: string; to?: string;
};

type Action = 'assign' | 'derive' | 'status' | 'priority' | 'notes';
type ActionInput = AssignRequestDto | DeriveRequestDto | StatusRequestDto | PriorityRequestDto | NoteRequestDto;

const detail = (row: RequestRow) => ({
  id: row.id, number: row.number, title: row.title, description: row.description,
  contactName: row.contact_name, contactEmail: row.contact_email, channel: row.channel,
  categoryId: row.category_id, departmentId: row.department_id, assignedUserId: row.assigned_user_id,
  priority: row.priority, status: row.status, resolution: row.resolution, closureReason: row.closure_reason,
  closedBy: row.closed_by, closedAt: row.closed_at, createdBy: row.created_by,
  createdAt: row.created_at, updatedAt: row.updated_at, version: row.version,
});

const summary = (row: RequestRow) => ({
  id: row.id, number: row.number, title: row.title,
  channel: row.channel, categoryId: row.category_id, departmentId: row.department_id,
  assignedUserId: row.assigned_user_id, priority: row.priority, status: row.status,
  createdAt: row.created_at, updatedAt: row.updated_at, version: row.version,
});

@Injectable()
export class RequestsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ScopeService) private readonly scope: ScopeService,
  ) {}

  private async globalAdmin(actorId: string): Promise<boolean> {
    const rows: { code: string }[] = await this.database.connection().query(
      `SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id
       WHERE ur.user_id=$1 AND r.code IN ('SUPERADMIN','ADMIN_FACE')`, [actorId],
    );
    return rows.length > 0;
  }

  async create(actorId: string, input: CreateRequestDto) {
    if (!input.title.trim() || !input.description.trim() ||
      (input.contactName !== undefined && !input.contactName.trim())) {
      throw new BadRequestException('Título, descripción y contacto informado no pueden estar vacíos');
    }
    if (!await this.scope.allowed(actorId, 'requests:create', input.departmentId)) throw new ForbiddenException();
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const departments: { id: string }[] = await runner.query(
        'SELECT id FROM departments WHERE id=$1 AND active=true FOR SHARE', [input.departmentId],
      );
      if (!departments[0]) throw new ConflictException('Área inactiva o no disponible');
      if (input.categoryId) {
        const categories: { id: string }[] = await runner.query(
          'SELECT id FROM categories WHERE id=$1 AND active=true FOR SHARE', [input.categoryId],
        );
        if (!categories[0]) throw new ConflictException('Categoría inactiva o no disponible');
      }
      const years: { year: number }[] = await runner.query(
        "SELECT extract(year FROM now() AT TIME ZONE 'America/Argentina/Tucuman')::int AS year",
      );
      const year = years[0]!.year;
      const counters: { last_value: string }[] = await runner.query(
        `INSERT INTO request_counters(year,last_value) VALUES($1,1)
         ON CONFLICT(year) DO UPDATE SET last_value=request_counters.last_value+1
         RETURNING last_value::text`, [year],
      );
      const number = `VV-${year}-${counters[0]!.last_value.padStart(6, '0')}`;
      const rows: RequestRow[] = await runner.query(
        `INSERT INTO requests(number,title,description,contact_name,contact_email,channel,
           category_id,department_id,priority,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [number, input.title.trim(), input.description.trim(), input.contactName?.trim() ?? null,
          input.contactEmail?.trim() ?? null, input.channel ?? null, input.categoryId ?? null,
          input.departmentId, input.priority ?? 'NORMAL', actorId],
      );
      const created = rows[0]!;
      await runner.query(
        `INSERT INTO request_history(request_id,actor_user_id,action,to_status,to_department_id)
         VALUES($1,$2,'CREATED','RECIBIDA',$3)`, [created.id, actorId, input.departmentId],
      );
      await runner.query(
        'INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'REQUEST_CREATED', JSON.stringify({ requestId: created.id })],
      );
      await runner.commitTransaction();
      return detail(created);
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError &&
        ['23505', '23514', '23503'].includes((error.driverError as { code?: string }).code ?? '')) {
        throw new ConflictException('No se pudo reservar el número o la relación dejó de estar disponible');
      }
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException('No se pudo registrar la solicitud');
    } finally {
      await runner.release();
    }
  }

  async list(actorId: string, page: number, limit: number, filters: RequestFilters) {
    const global = await this.globalAdmin(actorId);
    if (filters.departmentId && !await this.scope.allowed(actorId, 'requests:read', filters.departmentId)) {
      throw new ForbiddenException();
    }
    const params: (string | number | boolean)[] = global ? [] : [actorId];
    let where = `1=1`;
    if (!global) {
      where += ` AND d.active=true AND EXISTS (
        SELECT 1 FROM user_departments ud WHERE ud.user_id=$1 AND ud.department_id=r.department_id)`;
    }
    if (filters.number) {
      params.push(`${filters.number.replace(/[\\%_]/g, '\\$&')}%`);
      where += ` AND r.number ILIKE $${params.length} ESCAPE '\\'`;
    }
    for (const [field, value] of [
      ['department_id', filters.departmentId], ['category_id', filters.categoryId],
      ['assigned_user_id', filters.assignedUserId], ['status', filters.status],
      ['priority', filters.priority], ['channel', filters.channel],
    ]) {
      if (value !== undefined) {
        params.push(value);
        where += ` AND r.${field}=$${params.length}`;
      }
    }
    if (filters.unassigned === 'true') where += ' AND r.assigned_user_id IS NULL';
    if (filters.unassigned === 'false') where += ' AND r.assigned_user_id IS NOT NULL';
    if (filters.from) {
      params.push(filters.from);
      where += ` AND r.created_at >= $${params.length}::timestamptz`;
    }
    if (filters.to) {
      params.push(filters.to);
      where += ` AND r.created_at <= $${params.length}::timestamptz`;
    }
    const total: { count: string }[] = await this.database.connection().query(
      `SELECT count(*)::text AS count FROM requests r JOIN departments d ON d.id=r.department_id WHERE ${where}`, params,
    );
    // Explicit projection: contact and description must never appear in a list response.
    const rows: RequestRow[] = await this.database.connection().query(
      `SELECT r.id,r.number,r.title,r.channel,r.category_id,r.department_id,r.assigned_user_id,
       r.priority,r.status,r.created_at,r.updated_at,r.version FROM requests r
       JOIN departments d ON d.id=r.department_id WHERE ${where}
       ORDER BY r.created_at DESC,r.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    return { items: rows.map(summary), total: Number(total[0]?.count ?? 0), page, limit };
  }

  async get(actorId: string, id: string) {
    const rows: RequestRow[] = await this.database.connection().query(
      'SELECT * FROM requests WHERE id=$1', [id],
    );
    if (!rows[0]) throw new NotFoundException('Solicitud no encontrada');
    if (!await this.scope.allowed(actorId, 'requests:read', rows[0].department_id)) throw new ForbiddenException();
    return detail(rows[0]);
  }

  async history(actorId: string, id: string) {
    await this.get(actorId, id);
    const rows: {
      id: string; request_id: string; actor_user_id: string; action: string;
      from_status: string | null; to_status: string | null; from_department_id: string | null;
      to_department_id: string | null; from_assignee_id: string | null; to_assignee_id: string | null;
      detail: string | null; created_at: Date;
    }[] = await this.database.connection().query(
      `SELECT id,request_id,actor_user_id,action,from_status,to_status,from_department_id,
        to_department_id,from_assignee_id,to_assignee_id,detail,created_at
       FROM request_history WHERE request_id=$1 ORDER BY created_at,id`, [id],
    );
    return { items: rows.map((row) => ({
      id: row.id, requestId: row.request_id, actorUserId: row.actor_user_id, action: row.action,
      fromStatus: row.from_status, toStatus: row.to_status,
      fromDepartmentId: row.from_department_id, toDepartmentId: row.to_department_id,
      fromAssigneeId: row.from_assignee_id, toAssigneeId: row.to_assignee_id,
      detail: row.detail, createdAt: row.created_at,
    })) };
  }

  async options(actorId: string) {
    const global = await this.globalAdmin(actorId);
    const departments: { id: string; name: string }[] = await this.database.connection().query(
      `SELECT d.id,d.name FROM departments d WHERE d.active=true
       ${global ? '' : 'AND EXISTS (SELECT 1 FROM user_departments ud WHERE ud.department_id=d.id AND ud.user_id=$1)'}
       ORDER BY d.name,d.id`, global ? [] : [actorId],
    );
    const categories: { id: string; name: string }[] = await this.database.connection().query(
      'SELECT id,name FROM categories WHERE active=true ORDER BY name,id',
    );
    const operators: { id: string; name: string; department_id: string }[] = await this.database.connection().query(
      `SELECT DISTINCT u.id,COALESCE(NULLIF(trim(concat_ws(' ',u.first_name,u.last_name)),''),'Operador') AS name,
         ud.department_id FROM users u JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles role ON role.id=ur.role_id AND role.code='OPERADOR'
       JOIN user_departments ud ON ud.user_id=u.id JOIN departments d ON d.id=ud.department_id
       WHERE u.active=true AND d.active=true
       ${global ? '' : 'AND EXISTS (SELECT 1 FROM user_departments own WHERE own.user_id=$1 AND own.department_id=ud.department_id)'}
       ORDER BY name,u.id,ud.department_id`, global ? [] : [actorId],
    );
    return { departments, categories, operators: operators.map((row) =>
      ({ id: row.id, name: row.name, departmentId: row.department_id })) };
  }

  async apply(actorId: string, id: string, action: Action, input: ActionInput) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const rows: RequestRow[] = await runner.query('SELECT * FROM requests WHERE id=$1 FOR UPDATE', [id]);
      const current = rows[0];
      if (!current) throw new NotFoundException('Solicitud no encontrada');
      if (!await this.scope.allowed(actorId, 'requests:read', current.department_id)) throw new ForbiddenException();
      const manages = await this.scope.allowed(actorId, 'requests:manage', current.department_id);
      const works = await this.scope.allowed(actorId, 'requests:work', current.department_id);
      if (!manages && !(works && current.assigned_user_id === actorId && ['status', 'notes'].includes(action))) {
        throw new ForbiddenException();
      }
      if (current.version !== input.version) throw new ConflictException('Versión obsoleta; recargá la solicitud');
      const changes: string[] = ['version=version+1', 'updated_at=now()'];
      const values: (string | null)[] = [id];
      const set = (column: string, value: string | null) => {
        values.push(value);
        changes.push(`${column}=$${values.length}`);
      };
      let event: string;
      let extra: string | null = null;
      let toDepartment: string | null = null;
      let toAssignee: string | null = null;
      let toStatus: string | null = null;
      if (action === 'assign') {
        const target = (input as AssignRequestDto).assignedUserId;
        if (!OPEN_STATUSES.includes(current.status as typeof OPEN_STATUSES[number]) ||
          target === current.assigned_user_id) throw new ConflictException('Asignación no permitida');
        if (target) {
          const eligible: { id: string }[] = await runner.query(
            `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id
             JOIN roles role ON role.id=ur.role_id AND role.code='OPERADOR'
             JOIN user_departments ud ON ud.user_id=u.id AND ud.department_id=$2
             JOIN departments d ON d.id=ud.department_id AND d.active=true
             WHERE u.id=$1 AND u.active=true FOR SHARE OF u,d`, [target, current.department_id],
          );
          if (!eligible[0]) throw new ConflictException('Operador inactivo o fuera del área');
        }
        set('assigned_user_id', target);
        event = 'ASSIGNED'; toAssignee = target;
      } else if (action === 'derive') {
        const data = input as DeriveRequestDto;
        if (!data.reason.trim()) throw new BadRequestException('Motivo obligatorio');
        if (!OPEN_STATUSES.includes(current.status as typeof OPEN_STATUSES[number]) ||
          current.status === 'DERIVADA' || data.departmentId === current.department_id) {
          throw new ConflictException('Derivación no permitida');
        }
        const destination: { id: string }[] = await runner.query(
          'SELECT id FROM departments WHERE id=$1 AND active=true FOR SHARE', [data.departmentId],
        );
        if (!destination[0]) throw new ConflictException('Área de destino no disponible');
        set('department_id', data.departmentId); set('assigned_user_id', null); set('status', 'DERIVADA');
        event = 'DERIVED'; extra = data.reason.trim(); toDepartment = data.departmentId; toStatus = 'DERIVADA';
      } else if (action === 'status') {
        const data = input as StatusRequestDto;
        if (!allowedTransition(current.status as RequestStatus, data.status)) {
          throw new ConflictException('Transición de estado no permitida');
        }
        if ((data.status === 'CERRADA' || data.status === 'REABIERTA') && !manages) throw new ForbiddenException();
        if ((data.status === 'CERRADA' || data.status === 'REABIERTA') && !data.reason?.trim()) {
          throw new BadRequestException('Motivo obligatorio');
        }
        if (data.status === 'RESUELTA' && !data.resolution?.trim()) throw new BadRequestException('Resultado obligatorio');
        set('status', data.status); toStatus = data.status;
        event = data.status === 'CERRADA' ? 'CLOSED' : data.status === 'REABIERTA' ? 'REOPENED' : 'STATUS_CHANGED';
        extra = data.status === 'RESUELTA' ? data.resolution!.trim() : data.reason?.trim() ?? null;
        if (data.status === 'RESUELTA') set('resolution', data.resolution!.trim());
        if (data.status === 'CERRADA') {
          set('closure_reason', data.reason!.trim()); set('closed_by', actorId);
          changes.push('closed_at=now()');
        }
        if (data.status === 'REABIERTA') {
          set('closure_reason', null); set('closed_by', null); set('resolution', null);
          changes.push('closed_at=NULL');
        }
      } else if (action === 'priority') {
        const data = input as PriorityRequestDto;
        if (!OPEN_STATUSES.includes(current.status as typeof OPEN_STATUSES[number]) ||
          current.priority === data.priority) throw new ConflictException('Prioridad no modificable');
        set('priority', data.priority); event = 'PRIORITY_CHANGED';
      } else {
        const data = input as NoteRequestDto;
        if (current.status === 'CERRADA' || !data.text.trim()) {
          throw current.status === 'CERRADA'
            ? new ConflictException('Solicitud cerrada') : new BadRequestException('Nota vacía');
        }
        extra = data.text.trim(); event = 'NOTE_ADDED';
      }
      const [updated]: [RequestRow[], number] = await runner.query(
        `UPDATE requests SET ${changes.join(',')} WHERE id=$1 RETURNING *`, values,
      );
      await runner.query(
        `INSERT INTO request_history(request_id,actor_user_id,action,from_status,to_status,
          from_department_id,to_department_id,from_assignee_id,to_assignee_id,detail)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, actorId, event, current.status, toStatus, current.department_id, toDepartment,
          current.assigned_user_id, toAssignee, extra],
      );
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, `REQUEST_${event}`, JSON.stringify({ requestId: id })]);
      await runner.commitTransaction();
      return detail(updated[0]!);
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError &&
        ['23503', '23505', '23514'].includes((error.driverError as { code?: string }).code ?? '')) {
        throw new ConflictException('El estado o recurso relacionado dejó de estar disponible');
      }
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException('No se pudo actualizar la solicitud');
    } finally {
      await runner.release();
    }
  }
}
