import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException,
} from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import { QueryFailedError, QueryRunner } from 'typeorm';
import { DatabaseService } from '../database/database.service';
import { RoleCode, ROLE_PERMISSIONS } from '../access/permissions';
import { ChangeRoleDto, CreateUserDto, UpdateUserDto } from './users.dto';

type UserRow = {
  id: string; email: string; first_name: string | null; last_name: string | null;
  username: string | null; active: boolean; roles: string[]; department_ids: string[];
};
type RoleRow = { code: string };

const publicUser = (user: UserRow) => ({
  id: user.id, email: user.email, firstName: user.first_name, lastName: user.last_name,
  username: user.username, active: user.active, roles: user.roles.filter((code): code is RoleCode => code in ROLE_PERMISSIONS),
  departmentIds: user.department_ids,
});

const readUserSql = `
  SELECT u.id,u.email,u.first_name,u.last_name,u.username,u.active,
    ARRAY(SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=u.id ORDER BY r.code) AS roles,
    ARRAY(SELECT ud.department_id FROM user_departments ud WHERE ud.user_id=u.id ORDER BY ud.department_id) AS department_ids
  FROM users u`;

@Injectable()
export class UsersService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async getOne(id: string) {
    const rows: UserRow[] = await this.database.connection().query(`${readUserSql} WHERE u.id=$1`, [id]);
    if (!rows[0]) throw new NotFoundException('Usuario no encontrado');
    return publicUser(rows[0]);
  }

  async list(page: number, limit: number, q: string) {
    const text = q.trim().slice(0, 100).replace(/[\\%_]/g, '\\$&');
    const where = `(u.email ILIKE $1 ESCAPE '\\' OR u.first_name ILIKE $1 ESCAPE '\\' OR u.last_name ILIKE $1 ESCAPE '\\')`;
    const params = [`%${text}%`];
    const count: { total: string }[] = await this.database.connection().query(
      `SELECT count(*)::text AS total FROM users u WHERE ${where}`, params,
    );
    const rows: UserRow[] = await this.database.connection().query(
      `${readUserSql} WHERE ${where} ORDER BY u.email,u.id LIMIT $2 OFFSET $3`,
      [...params, limit, (page - 1) * limit],
    );
    return { items: rows.map(publicUser), total: Number(count[0]?.total ?? 0), page, limit };
  }

  async actorIsSuper(actorId: string): Promise<boolean> {
    const rows: RoleRow[] = await this.database.connection().query(
      "SELECT r.code FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.code='SUPERADMIN'",
      [actorId],
    );
    return rows.length > 0;
  }

  private async transaction<T>(fn: (runner: QueryRunner) => Promise<T>): Promise<T> {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const result = await fn(runner);
      await runner.commitTransaction();
      return result;
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Usuario o identificador duplicado');
      }
      throw error;
    } finally {
      await runner.release();
    }
  }

  private async validateDepartments(runner: QueryRunner, ids: string[]): Promise<void> {
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Áreas repetidas');
    const rows: { id: string }[] = await runner.query(
      'SELECT id FROM departments WHERE id = ANY($1::uuid[]) AND active=true', [ids],
    );
    if (rows.length !== ids.length) throw new BadRequestException('Área no disponible');
  }

  private async lockRoles(runner: QueryRunner): Promise<void> {
    // Serializa los cambios que podrían quitar la última cuenta SUPERADMIN activa.
    await runner.query('SELECT pg_advisory_xact_lock(512220261205::bigint)');
  }

  private async rolesFor(runner: QueryRunner, userId: string): Promise<string[]> {
    const rows: RoleRow[] = await runner.query(
      'SELECT r.code FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1', [userId],
    );
    return rows.map((row) => row.code);
  }

  private async preserveSuperadmin(runner: QueryRunner, userId: string): Promise<void> {
    if (!(await this.rolesFor(runner, userId)).includes('SUPERADMIN')) return;
    const rows: { total: string }[] = await runner.query(`
      SELECT count(DISTINCT u.id)::text AS total FROM users u
      JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
      WHERE u.active=true AND r.code='SUPERADMIN'`);
    if (Number(rows[0]?.total) <= 1) throw new ConflictException('Debe permanecer un SUPERADMIN activo');
  }

  private async insertRole(runner: QueryRunner, userId: string, role: RoleCode): Promise<void> {
    await runner.query('INSERT INTO roles(code) VALUES($1) ON CONFLICT(code) DO NOTHING', [role]);
    await runner.query('INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2', [userId, role]);
  }

  async create(actorId: string, data: CreateUserDto) {
    const isSuper = await this.actorIsSuper(actorId);
    if (!isSuper && data.role !== undefined && data.role !== 'OPERADOR') throw new ForbiddenException();
    const role = data.role ?? 'OPERADOR';
    const id = await this.transaction(async (runner) => {
      const departmentIds = data.departmentIds ?? [];
      await this.validateDepartments(runner, departmentIds);
      const passwordHash = data.password ? await hash(data.password) : null;
      const rows: { id: string }[] = await runner.query(
        `INSERT INTO users(email,password_hash,first_name,last_name)
         VALUES($1,$2,$3,$4) RETURNING id`,
        [data.email.trim().toLowerCase(), passwordHash, data.firstName.trim(), data.lastName.trim()],
      );
      const userId = rows[0]!.id;
      await this.insertRole(runner, userId, role);
      for (const departmentId of departmentIds) {
        await runner.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [userId, departmentId]);
      }
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)', [
        actorId, 'USER_CREATED', JSON.stringify({ userId }),
      ]);
      return userId;
    });
    return this.getOne(id);
  }

  async update(actorId: string, id: string, data: UpdateUserDto) {
    if (!Object.keys(data).length) throw new BadRequestException('No hay cambios');
    const isSuper = await this.actorIsSuper(actorId);
    await this.transaction(async (runner) => {
      await this.lockRoles(runner);
      const user: { active: boolean }[] = await runner.query('SELECT active FROM users WHERE id=$1 FOR UPDATE', [id]);
      if (!user[0]) throw new NotFoundException('Usuario no encontrado');
      const roles = await this.rolesFor(runner, id);
      if (!isSuper && roles.includes('SUPERADMIN')) throw new ForbiddenException();
      if (user[0].active && data.active === false) await this.preserveSuperadmin(runner, id);
      if (data.departmentIds !== undefined) await this.validateDepartments(runner, data.departmentIds);
      await runner.query(
        `UPDATE users SET first_name=COALESCE($2,first_name),
         last_name=COALESCE($3,last_name), active=COALESCE($4,active) WHERE id=$1`,
        [id, data.firstName?.trim() ?? null, data.lastName?.trim() ?? null, data.active ?? null],
      );
      if (data.departmentIds !== undefined) {
        await runner.query(
          `DELETE FROM user_teams ut USING teams t
           WHERE ut.team_id=t.id AND ut.user_id=$1 AND NOT (t.department_id=ANY($2::uuid[]))`,
          [id, data.departmentIds],
        );
        await runner.query('DELETE FROM user_departments WHERE user_id=$1', [id]);
        for (const departmentId of data.departmentIds) {
          await runner.query('INSERT INTO user_departments(user_id,department_id) VALUES($1,$2)', [id, departmentId]);
        }
      }
      if (data.active === false) await runner.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [id],
      );
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)', [
        actorId, data.active === false ? 'USER_DEACTIVATED' : 'USER_UPDATED', JSON.stringify({ userId: id }),
      ]);
    });
    return this.getOne(id);
  }

  async changeRole(actorId: string, id: string, data: ChangeRoleDto) {
    await this.transaction(async (runner) => {
      await this.lockRoles(runner);
      const user: { id: string; active: boolean }[] = await runner.query(
        'SELECT id,active FROM users WHERE id=$1 FOR UPDATE', [id],
      );
      if (!user[0]) throw new NotFoundException('Usuario no encontrado');
      const roles = await this.rolesFor(runner, id);
      if (roles.includes('SUPERADMIN') && data.role !== 'SUPERADMIN' && user[0].active) {
        await this.preserveSuperadmin(runner, id);
      }
      await runner.query('DELETE FROM user_roles WHERE user_id=$1', [id]);
      await this.insertRole(runner, id, data.role);
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)', [
        actorId, 'USER_ROLE_CHANGED', JSON.stringify({ userId: id }),
      ]);
    });
    return this.getOne(id);
  }
}
