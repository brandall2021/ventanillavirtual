import { ConflictException, ForbiddenException, HttpException, Inject, Injectable, InternalServerErrorException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ScopeService } from '../access/scope.service';
import { DatabaseService } from '../database/database.service';
import { ChatwootClient, ChatwootUnavailableError, ChatwootUnverifiableError, ConversationProjection } from './chatwoot.client';
import { getChatwootConfig } from './chatwoot.config';
import { LinkConversationDto } from './chatwoot.links.controller';

interface RequestAccess { id: string; department_id: string; active: boolean; version: number }
interface LinkRow {
  id: string; request_id: string; account_id: string; display_id: string;
  created_at: Date; external_status: string | null; inbox_id: string | null; last_external_at: Date | null;
}

function view(row: LinkRow) {
  return { id: row.id, requestId: row.request_id, accountId: Number(row.account_id),
    displayId: Number(row.display_id), externalStatus: row.external_status, inboxId: row.inbox_id === null
      ? null : Number(row.inbox_id), lastExternalAt: row.last_external_at, createdAt: row.created_at };
}

@Injectable()
export class ChatwootLinksService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ScopeService) private readonly scope: ScopeService,
    @Inject(ChatwootClient) private readonly client: ChatwootClient,
  ) {}

  private async requestAccess(actorId: string, requestId: string, permission: 'requests:read' | 'requests:manage') {
    const rows: RequestAccess[] = await this.db.connection().query(
      `SELECT r.id,r.department_id,r.version,d.active FROM requests r
       JOIN departments d ON d.id=r.department_id WHERE r.id=$1`, [requestId],
    );
    if (!rows[0]) throw new NotFoundException('Solicitud no encontrada');
    if (!await this.scope.allowed(actorId, permission, rows[0].department_id)) throw new ForbiddenException();
    return rows[0];
  }

  async list(actorId: string, requestId: string) {
    await this.requestAccess(actorId, requestId, 'requests:read');
    const rows: LinkRow[] = await this.db.connection().query(
      `SELECT l.id,l.request_id,l.account_id,l.display_id,l.created_at,
              c.external_status,c.inbox_id,c.last_external_at
       FROM request_conversations l LEFT JOIN chatwoot_conversations c
         ON c.account_id=l.account_id AND c.display_id=l.display_id
       WHERE l.request_id=$1 ORDER BY l.created_at,l.id`, [requestId],
    );
    const configuredAccount = getChatwootConfig(process.env)?.accountId;
    return { items: rows.map((row) => ({
      ...view(row), availability: configuredAccount === Number(row.account_id) ? 'available' : 'not_configured',
    })) };
  }

  async link(actorId: string, requestId: string, input: LinkConversationDto) {
    const resource = await this.requestAccess(actorId, requestId, 'requests:manage');
    if (!resource.active) throw new ConflictException('Área inactiva');
    if (resource.version !== input.version) throw new ConflictException('Versión obsoleta');
    const config = getChatwootConfig(process.env);
    if (!config) throw new ServiceUnavailableException('Integración no configurada');
    if (input.accountId !== config.accountId) throw new ConflictException('Cuenta no verificable');
    let projected: ConversationProjection;
    try { projected = await this.client.verify(input.accountId, input.displayId); }
    catch (error) {
      if (error instanceof ChatwootUnavailableError) throw new ServiceUnavailableException('Chatwoot no disponible');
      if (error instanceof ChatwootUnverifiableError) throw new ConflictException('Conversación no verificable');
      throw new ServiceUnavailableException('Chatwoot no disponible');
    }
    if (projected.displayId !== input.displayId) throw new ConflictException('Conversación no verificable');

    const runner = this.db.connection().createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const rows: RequestAccess[] = await runner.query(
        `SELECT r.id,r.department_id,r.version,d.active FROM requests r
         JOIN departments d ON d.id=r.department_id WHERE r.id=$1 FOR UPDATE OF r`, [requestId],
      );
      if (!rows[0]) throw new NotFoundException('Solicitud no encontrada');
      if (!await this.scope.allowed(actorId, 'requests:manage', rows[0].department_id)) throw new ForbiddenException();
      if (!rows[0].active) throw new ConflictException('Área inactiva');
      if (rows[0].version !== input.version) throw new ConflictException('Versión obsoleta');
      await runner.query(
        `INSERT INTO chatwoot_conversations(account_id,display_id,external_status,inbox_id,last_external_at)
         VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(account_id,display_id) DO UPDATE SET
         external_status=EXCLUDED.external_status,inbox_id=EXCLUDED.inbox_id,
         last_external_at=EXCLUDED.last_external_at,updated_at=now()`,
        [input.accountId, input.displayId, projected.externalStatus, projected.inboxId, projected.lastExternalAt],
      );
      const links: { id: string }[] = await runner.query(
        `INSERT INTO request_conversations(request_id,account_id,display_id,created_by)
         VALUES($1,$2,$3,$4) RETURNING id`,
        [requestId, input.accountId, input.displayId, actorId],
      );
      const id = links[0]!.id;
      await runner.query('INSERT INTO audit_logs(actor_user_id,action,metadata) VALUES($1,$2,$3)',
        [actorId, 'REQUEST_CONVERSATION_LINKED', JSON.stringify({ requestId, conversationLinkId: id })]);
      await runner.commitTransaction();
      return { id, requestId, accountId: input.accountId, displayId: input.displayId, availability: 'available',
        externalStatus: projected.externalStatus, inboxId: projected.inboxId, lastExternalAt: projected.lastExternalAt };
    } catch (error) {
      await runner.rollbackTransaction();
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Vínculo ya existente');
      }
      if (error instanceof HttpException) throw error;
      // No exponer excepciones SQL con parámetros, token o respuesta externa en logs de Nest.
      throw new InternalServerErrorException('Error interno de integración');
    } finally {
      await runner.release();
    }
  }
}
