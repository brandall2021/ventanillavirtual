import { Inject, Injectable } from '@nestjs/common';
import { ChatwootConfig, getChatwootConfig } from './chatwoot.config';

export class ChatwootUnavailableError extends Error {
  constructor() { super('Chatwoot no disponible'); }
}

export class ChatwootUnverifiableError extends Error {
  constructor() { super('Conversación no verificable'); }
}

export interface ConversationProjection {
  displayId: number;
  externalStatus: 'open' | 'resolved' | 'pending' | 'snoozed';
  inboxId: number | null;
  lastExternalAt: string | null;
}

const STATUSES = ['open', 'resolved', 'pending', 'snoozed'] as const;
const MAX_BODY = 64 * 1024;
const MAX_IN_FLIGHT = 4;
const MAX_WAITING = 16;

@Injectable()
export class ChatwootClient {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(
    private readonly config: ChatwootConfig | null = getChatwootConfig(process.env),
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async verify(accountId: number, displayId: number): Promise<ConversationProjection> {
    if (!this.config) throw new ChatwootUnavailableError();
    if (!Number.isSafeInteger(accountId) || accountId !== this.config.accountId ||
      !Number.isSafeInteger(displayId) || displayId < 1) throw new ChatwootUnverifiableError();

    await this.acquire();
    try {
      const url = `${this.config.apiBaseUrl}/api/v1/accounts/${accountId}/conversations/${displayId}`;
      let response: Response | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await this.fetcher(url, {
            method: 'GET',
            headers: { Authorization: `Bearer ${this.config.token}`, Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(3000),
          });
        } catch {
          if (attempt === 0) { await this.backoff(); continue; }
          throw new ChatwootUnavailableError();
        }
        if ([429, 502, 503, 504].includes(response.status) && attempt === 0) {
          await response.body?.cancel().catch(() => undefined);
          await this.backoff();
          continue;
        }
        break;
      }
      if (!response) throw new ChatwootUnavailableError();
      if (response.status === 404) throw new ChatwootUnverifiableError();
      if (!response.ok) throw new ChatwootUnavailableError();

      const raw = await this.readBounded(response);
      let value: unknown;
      try { value = JSON.parse(raw); } catch { throw new ChatwootUnverifiableError(); }
      if (!value || typeof value !== 'object') throw new ChatwootUnverifiableError();
      const data = value as Record<string, unknown>;
      if (data['display_id'] !== displayId || !STATUSES.includes(data['status'] as typeof STATUSES[number])) {
        throw new ChatwootUnverifiableError();
      }
      const inbox = data['inbox_id'];
      if (inbox !== null && inbox !== undefined && (!Number.isSafeInteger(inbox) || Number(inbox) < 1)) {
        throw new ChatwootUnverifiableError();
      }
      const last = data['last_activity_at'];
      let lastExternalAt: string | null = null;
      if (last !== null && last !== undefined) {
        if (typeof last !== 'number' || !Number.isFinite(last) || last < 0 ||
          !Number.isFinite(last * 1000)) throw new ChatwootUnverifiableError();
        const date = new Date(last * 1000);
        if (Number.isNaN(date.getTime())) throw new ChatwootUnverifiableError();
        lastExternalAt = date.toISOString();
      }
      return { displayId, externalStatus: data['status'] as ConversationProjection['externalStatus'],
        inboxId: inbox == null ? null : inbox as number, lastExternalAt };
    } finally {
      this.release();
    }
  }

  private async readBounded(response: Response): Promise<string> {
    if (!response.body) throw new ChatwootUnverifiableError();
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const result = await reader.read().catch(() => { throw new ChatwootUnavailableError(); });
        if (result.done) break;
        length += result.value.length;
        if (length > MAX_BODY) throw new ChatwootUnverifiableError();
        parts.push(result.value);
      }
    } finally {
      if (length > MAX_BODY) await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    return Buffer.concat(parts).toString('utf8');
  }

  private async acquire(): Promise<void> {
    if (this.active < MAX_IN_FLIGHT) { this.active += 1; return; }
    if (this.waiting.length >= MAX_WAITING) throw new ChatwootUnavailableError();
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next(); else this.active -= 1;
  }

  private async backoff(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
