import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException, Inject, Injectable, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { getChatwootConfig } from './chatwoot.config';

type Headers = { timestamp?: string; signature?: string; delivery?: string };
type EventName = 'conversation_created' | 'conversation_updated' | 'conversation_status_changed';
const EVENTS: ReadonlySet<string> = new Set(['conversation_created', 'conversation_updated', 'conversation_status_changed']);
const STATUSES: ReadonlySet<string> = new Set(['open', 'resolved', 'pending', 'snoozed']);

function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

@Injectable()
export class ChatwootWebhookService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async receive(raw: unknown, headers: Headers): Promise<void> {
    let config;
    try { config = getChatwootConfig(process.env); }
    catch { throw new ServiceUnavailableException('Integración no disponible'); }
    if (!config) throw new ServiceUnavailableException('Integración no disponible');
    if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > 65536) {
      throw new BadRequestException('Evento inválido');
    }
    const time = headers.timestamp;
    const signature = headers.signature;
    if (!time || !/^[1-9]\d{0,12}$/.test(time) || !signature ||
      !/^sha256=[0-9a-f]{64}$/.test(signature) ||
      Math.abs(Date.now() / 1000 - Number(time)) > 300) {
      throw new UnauthorizedException('Firma inválida');
    }
    const expected = createHmac('sha256', config.webhookSecret).update(`${time}.`).update(raw).digest();
    const actual = Buffer.from(signature.slice(7), 'hex');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException('Firma inválida');
    }
    let value: unknown;
    try { value = JSON.parse(raw.toString('utf8')) as unknown; }
    catch { throw new BadRequestException('Evento inválido'); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Evento inválido');
    const event = value as Record<string, unknown>;
    const account = event['account'];
    const accountId = account && typeof account === 'object' && !Array.isArray(account)
      ? (account as Record<string, unknown>)['id'] : undefined;
    const displayId = event['id'];
    const eventName = event['event'];
    const status = event['status'];
    const inboxId = event['inbox_id'];
    if (accountId !== config.accountId || !positiveId(displayId) ||
      typeof eventName !== 'string' || !EVENTS.has(eventName) ||
      (status !== undefined && status !== null && (typeof status !== 'string' || !STATUSES.has(status))) ||
      (inboxId !== undefined && inboxId !== null && !positiveId(inboxId))) {
      throw new BadRequestException('Evento inválido');
    }
    const delivery = headers.delivery;
    if (delivery !== undefined && (!/^[a-zA-Z0-9_-]{1,128}$/.test(delivery))) {
      throw new BadRequestException('Evento inválido');
    }
    const key = createHmac('sha256', config.webhookSecret)
      .update(delivery ? 'delivery:' : 'body:')
      .update(delivery ?? raw)
      .digest('hex');
    const updatedAt = event['updated_at'];
    const externalAt = typeof updatedAt === 'number' && Number.isFinite(updatedAt) &&
      updatedAt > 0 && updatedAt <= 8640000000000 / 1000
      ? new Date(updatedAt * 1000).toISOString() : null;
    const runner = this.database.connection().createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction();
      const inserted: { id: string }[] = await runner.query(
        `INSERT INTO chatwoot_deliveries(account_id,delivery_key,event,display_id)
         VALUES($1,$2,$3,$4) ON CONFLICT(account_id,delivery_key) DO NOTHING RETURNING id`,
        [config.accountId, key, eventName as EventName, displayId],
      );
      if (inserted.length > 0) {
        // Nunca crear vínculos ni solicitudes desde un webhook.
        await runner.query(
          `UPDATE chatwoot_conversations c SET
             external_status=COALESCE($3,c.external_status),
             inbox_id=COALESCE($4,c.inbox_id),
             last_external_at=COALESCE($5::timestamptz,c.last_external_at), updated_at=now()
           WHERE c.account_id=$1 AND c.display_id=$2
             AND EXISTS(SELECT 1 FROM request_conversations rc
                        WHERE rc.account_id=c.account_id AND rc.display_id=c.display_id)
             AND (c.external_status IS DISTINCT FROM COALESCE($3,c.external_status)
                  OR c.inbox_id IS DISTINCT FROM COALESCE($4,c.inbox_id)
                  OR c.last_external_at IS DISTINCT FROM COALESCE($5::timestamptz,c.last_external_at))`,
          [config.accountId, displayId, status ?? null, inboxId ?? null, externalAt],
        );
        await runner.query('UPDATE chatwoot_deliveries SET processed_at=now() WHERE id=$1', [inserted[0]!.id]);
      }
      await runner.commitTransaction();
    } catch {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      // No exponer parámetros SQL, cuerpo firmado ni headers en logs de Nest.
      throw new ServiceUnavailableException('Integración no disponible');
    } finally {
      await runner.release();
    }
  }
}
