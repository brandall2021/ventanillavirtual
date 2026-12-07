import { ForbiddenException, HttpException, Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { DatabaseService } from '../database/database.service';
import { DashboardFilters } from './dashboard.dto';
import { dashboardCsv } from './dashboard.csv';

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

  private async calculateWithinRunner(runner: QueryRunner, actorId: string, filters: DashboardFilters) {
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
      const visible = `WITH visible AS (
        SELECT r.id,r.number,r.status,r.created_at,r.department_id,r.category_id,r.channel,r.assigned_user_id
        FROM requests r JOIN departments d ON d.id=r.department_id WHERE ${where}
      )`;
      const open = "v.status NOT IN ('RESUELTA','CERRADA')";
      const [row]: {
        received:string; pending_now:string; in_progress_now:string; unassigned_now:string;
        assigned_now:string; resolved:string; distinct_resolved:string; reopened:string;
        reopened_requests:string; closed_requests:string; resolution_mean:number|null; resolution_median:number|null;
      }[] = await runner.query(
        `${visible}, resolution_events AS (
          SELECT v.created_at,h.request_id,h.created_at AS resolved_at,
            EXTRACT(EPOCH FROM (h.created_at-v.created_at))/3600.0 AS hours
          FROM visible v JOIN request_history h ON h.request_id=v.id
          WHERE h.action='STATUS_CHANGED' AND h.to_status='RESUELTA'
            AND h.created_at >= ${from} AND h.created_at < ${to}
        ), reopen_events AS (
          SELECT h.request_id FROM visible v JOIN request_history h ON h.request_id=v.id
          WHERE h.action='REOPENED' AND h.created_at >= ${from} AND h.created_at < ${to}
        )
        SELECT
          (SELECT count(*) FROM visible v WHERE v.created_at >= ${from} AND v.created_at < ${to})::text AS received,
          (SELECT count(*) FROM visible v WHERE v.status IN ('RECIBIDA','PENDIENTE'))::text AS pending_now,
          (SELECT count(*) FROM visible v WHERE v.status='EN_PROCESO')::text AS in_progress_now,
          (SELECT count(*) FROM visible v WHERE ${open} AND v.assigned_user_id IS NULL)::text AS unassigned_now,
          (SELECT count(*) FROM visible v WHERE ${open} AND v.assigned_user_id IS NOT NULL)::text AS assigned_now,
          (SELECT count(*) FROM resolution_events)::text AS resolved,
          (SELECT count(DISTINCT request_id) FROM resolution_events)::text AS distinct_resolved,
          (SELECT count(*) FROM reopen_events)::text AS reopened,
          (SELECT count(DISTINCT request_id) FROM reopen_events)::text AS reopened_requests,
          (SELECT count(DISTINCT h.request_id) FROM visible v JOIN request_history h ON h.request_id=v.id
            WHERE h.action='CLOSED' AND h.created_at < ${to})::text AS closed_requests,
          (SELECT avg(hours)::float8 FROM resolution_events) AS resolution_mean,
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY hours) FROM resolution_events) AS resolution_median`,
        params);
      const trend: {day:string;count:number}[] = await runner.query(
        `${visible}, days AS (
           SELECT generate_series((${from} AT TIME ZONE 'America/Argentina/Tucuman')::date,
             ((${to} - interval '1 microsecond') AT TIME ZONE 'America/Argentina/Tucuman')::date,
             interval '1 day')::date AS day
         )
         SELECT to_char(days.day,'YYYY-MM-DD') AS day,count(v.id)::int AS count
         FROM days LEFT JOIN visible v ON
           (v.created_at AT TIME ZONE 'America/Argentina/Tucuman')::date=days.day
           AND v.created_at >= ${from} AND v.created_at < ${to}
         GROUP BY days.day ORDER BY days.day`, params);
      const channels: {channel:string;count:number}[] = await runner.query(
        `${visible} SELECT COALESCE(v.channel,'Sin registrar') AS channel,count(*)::int AS count
         FROM visible v WHERE v.created_at >= ${from} AND v.created_at < ${to}
         GROUP BY v.channel ORDER BY channel`, params);
      const categories: {categoryId:string|null;categoryName:string;count:number}[] = await runner.query(
        `${visible} SELECT v.category_id AS "categoryId",COALESCE(c.name,'Sin categoría') AS "categoryName",
          count(*)::int AS count FROM visible v LEFT JOIN categories c ON c.id=v.category_id
         WHERE v.created_at >= ${from} AND v.created_at < ${to}
         GROUP BY v.category_id,c.name ORDER BY "categoryName","categoryId"`, params);
      const departments: {departmentId:string;departmentName:string;count:number}[] = await runner.query(
        `${visible} SELECT v.department_id AS "departmentId",d.name AS "departmentName",count(*)::int AS count
         FROM visible v JOIN departments d ON d.id=v.department_id
         WHERE v.created_at >= ${from} AND v.created_at < ${to}
         GROUP BY v.department_id,d.name ORDER BY "departmentName","departmentId"`,params);
      const oldest: {number:string;status:string;departmentId:string;createdAt:Date;ageHours:number}[] = await runner.query(
        `${visible} SELECT v.number,v.status,v.department_id AS "departmentId",
          v.created_at AS "createdAt",
          (EXTRACT(EPOCH FROM (transaction_timestamp()-v.created_at))/3600.0)::float8 AS "ageHours"
         FROM visible v WHERE ${open} ORDER BY v.created_at ASC,v.id ASC LIMIT 10`,params.slice(0,-2));
      const [clock]: {generated_at:Date}[] = await runner.query(
        'SELECT transaction_timestamp() AS generated_at');
      const reopenedRequests = Number(row?.reopened_requests ?? 0);
      const closedRequests = Number(row?.closed_requests ?? 0);
      return {
        generatedAt:clock!.generated_at.toISOString(),period:{from:filters.from,to:filters.to},
        timeZone:'America/Argentina/Tucuman',
        received:Number(row?.received ?? 0), resolved:Number(row?.resolved ?? 0),
        distinctResolvedRequests:Number(row?.distinct_resolved ?? 0),
        pendingNow:Number(row?.pending_now ?? 0),inProgressNow:Number(row?.in_progress_now ?? 0),
        unassignedNow:Number(row?.unassigned_now ?? 0),operatorLoad:{assignedNow:Number(row?.assigned_now ?? 0)},
        reopened:Number(row?.reopened ?? 0),reopenedRequests,
        reopenRate:closedRequests ? reopenedRequests/closedRequests : null,
        resolutionHours:{sampleSize:Number(row?.resolved ?? 0),mean:row?.resolution_mean ?? null,
          median:row?.resolution_median ?? null},
        firstResponseHours:{available:false,reason:'No se registra una primera respuesta humana verificable'},
        overdue:{available:false,reason:'SLA y calendario institucional pendientes'},
        trend,byChannel:channels,byCategory:categories,byDepartment:departments,
        oldestOpen:oldest,
      };
  }

  async report(actorId: string, filters: DashboardFilters) {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect(); await runner.startTransaction('REPEATABLE READ');
    try {
      await runner.query('SET TRANSACTION READ ONLY');
      const data = await this.calculateWithinRunner(runner, actorId, filters);
      await runner.commitTransaction();
      return data;
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException('No se pudo calcular el tablero');
    } finally { await runner.release(); }
  }

  async export(actorId: string, filters: DashboardFilters): Promise<string> {
    const runner = this.database.connection().createQueryRunner();
    await runner.connect(); await runner.startTransaction('REPEATABLE READ');
    try {
      const data = await this.calculateWithinRunner(runner, actorId, filters);
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',[
        actorId,'DATA_EXPORTED',JSON.stringify({
          ...(filters.departmentId ? {departmentId:filters.departmentId} : {}),
          ...(filters.categoryId ? {categoryId:filters.categoryId} : {}),
          ...(filters.assignedUserId ? {assignedUserId:filters.assignedUserId} : {}),
          ...(filters.channel ? {channel:filters.channel} : {}),
          from:filters.from,to:filters.to,
        }),
      ]);
      await runner.commitTransaction();
      return dashboardCsv(data);
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException('No se pudo exportar el tablero');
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
