import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ScopeService } from '../access/scope.service';
import { DatabaseService } from '../database/database.service';
import { CreateTeamDto, UpdateTeamDto } from './teams.dto';

type TeamRow = {
  id: string; department_id: string; name: string; active: boolean; chatwoot_team_id: string | null;
};

function publicTeam(row: TeamRow) {
  return { id: row.id, departmentId: row.department_id, name: row.name,
    active: row.active, chatwootTeamId: row.chatwoot_team_id };
}

@Injectable()
export class TeamsService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ScopeService) private readonly scope: ScopeService,
  ) {}

  private async globalAdmin(actorId: string): Promise<boolean> {
    const rows: { code: string }[] = await this.database.connection().query(
      "SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=$1 AND r.code IN ('SUPERADMIN','ADMIN_FACE')",
      [actorId],
    );
    return rows.length > 0;
  }

  private async checkRead(actorId: string, departmentId: string): Promise<boolean> {
    if (!await this.scope.allowed(actorId, 'teams:read', departmentId)) throw new ForbiddenException();
    return this.globalAdmin(actorId);
  }

  async list(actorId: string, page: number, limit: number, q: string, departmentId?: string, active?: boolean) {
    const global = await this.globalAdmin(actorId);
    if (!global && !departmentId) throw new ForbiddenException('Seleccione un área');
    if (departmentId && !await this.scope.allowed(actorId, 'teams:read', departmentId)) throw new ForbiddenException();
    const text = q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&');
    const params: (string | number | boolean)[] = [`%${text}%`];
    let where = "t.name ILIKE $1 ESCAPE '\\'";
    if (departmentId) { params.push(departmentId); where += ` AND t.department_id=$${params.length}`; }
    if (active !== undefined) { params.push(active); where += ` AND t.active=$${params.length}`; }
    if (!global) where += ' AND t.active=true AND d.active=true';
    const total: { count: string }[] = await this.database.connection().query(
      `SELECT count(*)::text AS count FROM teams t JOIN departments d ON d.id=t.department_id WHERE ${where}`, params,
    );
    const rows: TeamRow[] = await this.database.connection().query(
      `SELECT t.id,t.department_id,t.name,t.active,t.chatwoot_team_id FROM teams t
       JOIN departments d ON d.id=t.department_id WHERE ${where}
       ORDER BY t.name,t.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );
    return { items: rows.map(publicTeam), total: Number(total[0]?.count ?? 0), page, limit };
  }

  async get(actorId: string, id: string): Promise<ReturnType<typeof publicTeam>> {
    const rows: TeamRow[] = await this.database.connection().query(
      'SELECT id,department_id,name,active,chatwoot_team_id FROM teams WHERE id=$1', [id],
    );
    if (!rows[0]) throw new NotFoundException('Equipo no encontrado');
    const global = await this.checkRead(actorId, rows[0].department_id);
    if (!global && !rows[0].active) throw new NotFoundException('Equipo no encontrado');
    return publicTeam(rows[0]);
  }

  async create(actorId: string, data: CreateTeamDto) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const activeArea: { id: string }[] = await runner.query('SELECT id FROM departments WHERE id=$1 AND active=true FOR SHARE', [data.departmentId]);
      if (!activeArea[0]) throw new BadRequestException('Área no disponible');
      const rows: TeamRow[] = await runner.query(
        'INSERT INTO teams(department_id,name) VALUES($1,$2) RETURNING id,department_id,name,active,chatwoot_team_id',
        [data.departmentId, data.name.trim()],
      );
      const team = rows[0]!;
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'TEAM_CREATED', JSON.stringify({ teamId: team.id })]);
      await runner.commitTransaction();
      return publicTeam(team);
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Nombre de equipo duplicado en el área');
      }
      throw error;
    } finally {
      await runner.release();
    }
  }

  async update(actorId: string, id: string, data: UpdateTeamDto) {
    if (!Object.keys(data).length) throw new BadRequestException('No hay cambios');
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      if (data.active === true) {
        const area: { active: boolean }[] = await runner.query(
          'SELECT d.active FROM teams t JOIN departments d ON d.id=t.department_id WHERE t.id=$1 FOR SHARE OF d',
          [id],
        );
        if (area[0] && !area[0].active) throw new ConflictException('Área inactiva');
      }
      const [rows]: [TeamRow[], number] = await runner.query(
        `UPDATE teams SET name=COALESCE($2,name),active=COALESCE($3,active),updated_at=now()
         WHERE id=$1 RETURNING id,department_id,name,active,chatwoot_team_id`,
        [id, data.name?.trim() ?? null, data.active ?? null],
      );
      if (!rows[0]) throw new NotFoundException('Equipo no encontrado');
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'TEAM_UPDATED', JSON.stringify({ teamId: id })]);
      await runner.commitTransaction();
      return publicTeam(rows[0]);
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Nombre de equipo duplicado en el área');
      }
      throw error;
    } finally {
      await runner.release();
    }
  }

  async members(actorId: string, id: string): Promise<{ items: { userId: string; active: boolean }[] }> {
    await this.get(actorId, id);
    const rows: { user_id: string; active: boolean }[] = await this.database.connection().query(
      'SELECT ut.user_id,u.active FROM user_teams ut JOIN users u ON u.id=ut.user_id WHERE ut.team_id=$1 ORDER BY ut.user_id', [id],
    );
    return { items: rows.map((row) => ({ userId: row.user_id, active: row.active })) };
  }

  async replaceMembers(actorId: string, id: string, userIds: string[]) {
    if (new Set(userIds).size !== userIds.length) throw new ConflictException('Integrantes duplicados');
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const rows: { department_id: string; active: boolean }[] = await runner.query(
        'SELECT department_id,active FROM teams WHERE id=$1 FOR UPDATE', [id],
      );
      if (!rows[0]) throw new NotFoundException('Equipo no encontrado');
      if (!rows[0].active) throw new ConflictException('Equipo inactivo');
      const activeArea: { id: string }[] = await runner.query(
        'SELECT id FROM departments WHERE id=$1 AND active=true FOR SHARE', [rows[0].department_id],
      );
      if (!activeArea[0]) throw new ConflictException('Área inactiva');
      const valid: { id: string }[] = await runner.query(
        `SELECT u.id FROM users u JOIN user_departments ud ON ud.user_id=u.id
         WHERE u.active=true AND ud.department_id=$1 AND u.id=ANY($2::uuid[]) FOR UPDATE OF u`,
        [rows[0].department_id, userIds],
      );
      if (valid.length !== userIds.length) throw new ConflictException('Integrantes deben estar activos y pertenecer al área');
      await runner.query('DELETE FROM user_teams WHERE team_id=$1', [id]);
      for (const userId of userIds) {
        await runner.query('INSERT INTO user_teams(user_id,team_id) VALUES($1,$2)', [userId, id]);
      }
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'TEAM_MEMBERS_CHANGED', JSON.stringify({ teamId: id })]);
      await runner.commitTransaction();
      return this.members(actorId, id);
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }
}
