import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { DatabaseService } from '../database/database.service';
import { DashboardFilters } from './dashboard.dto';

@Injectable()
export class DashboardService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private async scope(runner: QueryRunner, actorId: string, departmentId?: string) {
    const roles: { code: string }[] = await runner.query(
      'SELECT r.code FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1', [actorId],
    );
    const global = roles.some(({code}) => code === 'ADMIN_FACE' || code === 'SUPERADMIN');
    if (!global && !roles.some(({code}) => code === 'RESPONSABLE_AREA')) throw new ForbiddenException();
    if (departmentId && !global) {
      const matches: {id:string}[] = await runner.query(
        `SELECT d.id FROM departments d JOIN user_departments ud ON ud.department_id=d.id
         WHERE d.id=$1 AND ud.user_id=$2 AND d.active=true`, [departmentId,actorId],
      );
      if (!matches.length) throw new ForbiddenException();
    }
    return global;
  }

  async report(actorId: string, filters: DashboardFilters) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect(); await runner.startTransaction('REPEATABLE READ');
    try {
      await runner.query('SET TRANSACTION READ ONLY');
      const global = await this.scope(runner, actorId, filters.departmentId);
      const params: (string | number)[] = global ? [] : [actorId];
      let where = global ? 'true' : `d.active=true AND EXISTS
        (SELECT 1 FROM user_departments ud WHERE ud.user_id=$1 AND ud.department_id=r.department_id)`;
      for (const [column,value] of [
        ['department_id', filters.departmentId],['category_id',filters.categoryId],
        ['assigned_user_id',filters.assignedUserId],['channel',filters.channel],
      ]) if (value) { params.push(value); where += ` AND r.${column}=$${params.length}`; }
      params.push(filters.from, filters.to);
      const from = `$${params.length - 1}::timestamptz`, to = `$${params.length}::timestamptz`;
      const [row]: {received:string; pending_now:string}[] = await runner.query(
        `SELECT count(*) FILTER (WHERE r.created_at >= ${from} AND r.created_at < ${to})::text AS received,
         count(*) FILTER (WHERE r.status IN ('RECIBIDA','PENDIENTE'))::text AS pending_now
         FROM requests r JOIN departments d ON d.id=r.department_id WHERE ${where}`,params,
      );
      await runner.commitTransaction();
      return {generatedAt: new Date().toISOString(),period: {from:filters.from,to:filters.to},
        timeZone:'America/Argentina/Tucuman', received:Number(row?.received ?? 0),pendingNow:Number(row?.pending_now ?? 0)};
    } catch (error) {
      await runner.rollbackTransaction(); throw error;
    } finally { await runner.release(); }
  }

  async options(actorId: string) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect(); await runner.startTransaction('REPEATABLE READ');
    try {
      await runner.query('SET TRANSACTION READ ONLY');
      const global = await this.scope(runner, actorId);
      const limit = global ? '' : `AND EXISTS
        (SELECT 1 FROM user_departments ud WHERE ud.department_id=d.id AND ud.user_id=$1)`;
      const params = global ? [] : [actorId];
      const departments: {id:string;name:string}[] = await runner.query(
        `SELECT d.id,d.name FROM departments d WHERE d.active=true ${limit} ORDER BY d.name,d.id`,params);
      const categories: {id:string;name:string}[] = await runner.query(
        'SELECT id,name FROM categories WHERE active=true ORDER BY name,id');
      const operators: {id:string;department_id:string}[] = await runner.query(
        `SELECT DISTINCT u.id,ud.department_id FROM users u
         JOIN user_roles ur ON ur.user_id=u.id JOIN roles role ON role.id=ur.role_id AND role.code='OPERADOR'
         JOIN user_departments ud ON ud.user_id=u.id JOIN departments d ON d.id=ud.department_id
         WHERE u.active=true AND d.active=true ${limit} ORDER BY u.id,ud.department_id`,params);
      await runner.commitTransaction();
      return {departments,categories,operators:operators.map(({id,department_id})=>({id,departmentId:department_id})),
        channels:['PRESENCIAL','TELEFONO','EMAIL','WEB']};
    } catch (error) { await runner.rollbackTransaction(); throw error; }
    finally { await runner.release(); }
  }
}
