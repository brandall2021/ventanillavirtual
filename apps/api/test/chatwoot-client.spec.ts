import { describe, expect, it, vi } from 'vitest';
import { ChatwootClient, ChatwootUnavailableError, ChatwootUnverifiableError } from '../src/chatwoot/chatwoot.client';
import { getChatwootConfig } from '../src/chatwoot/chatwoot.config';

const env = {
  CHATWOOT_API_BASE_URL: 'https://chat.example.invalid',
  CHATWOOT_ACCOUNT_ID: '1',
  CHATWOOT_API_TOKEN: 'token-ficticio',
  CHATWOOT_WEBHOOK_SECRET: 'firma-ficticia',
};
const detail = { id: 800, display_id: 42, status: 'open', inbox_id: 3,
  messages: [{ content: 'PII Mensaje' }], meta: { sender: { email: 'persona@example.invalid' } } };

describe('cliente de referencias Chatwoot (sin red real)', () => {
  it('configura únicamente host HTTPS fijo y deja deshabilitada la integración incompleta', () => {
    expect(getChatwootConfig({})).toBeNull();
    expect(getChatwootConfig({ ...env, CHATWOOT_API_TOKEN: '' })).toBeNull();
    expect(getChatwootConfig(env)).toMatchObject({ apiBaseUrl: env.CHATWOOT_API_BASE_URL, accountId: 1 });
    for (const apiBaseUrl of ['http://127.0.0.1', 'https://127.0.0.1', 'https://localhost',
      'https://169.254.169.254', 'https://user:pass@chat.example.invalid',
      'https://chat.example.invalid/path', 'https://chat.example.invalid?x=1']) {
      expect(() => getChatwootConfig({ ...env, CHATWOOT_API_BASE_URL: apiBaseUrl })).toThrow();
    }
    expect(() => getChatwootConfig({ ...env, CHATWOOT_WEBHOOK_SECRET: env.CHATWOOT_API_TOKEN })).toThrow();
    expect(() => getChatwootConfig({ ...env, NODE_ENV: 'production' })).toThrow();
    expect(getChatwootConfig({ ...env, NODE_ENV: 'production', CHATWOOT_ALLOWED_HOST: 'chat.example.invalid' }))
      .toMatchObject({ accountId: 1 });
  });

  it('proyecta campos mínimos, usa display_id y no entrega mensajes, contactos ni token', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(detail), { status: 200 }));
    const client = new ChatwootClient(getChatwootConfig(env), fetcher);
    expect(await client.verify(1, 42)).toEqual({
      displayId: 42, externalStatus: 'open', inboxId: 3, lastExternalAt: null,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://chat.example.invalid/api/v1/accounts/1/conversations/42');
    expect(options).toMatchObject({ method: 'GET', redirect: 'error' });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect((options.headers as Record<string, string>).Authorization).toBe(`Bearer ${env.CHATWOOT_API_TOKEN}`);
    expect(JSON.stringify(await client.verify(1, 42))).not.toContain('PII');
    await expect(new ChatwootClient(null, fetcher).verify(1, 42))
      .rejects.toBeInstanceOf(ChatwootUnavailableError);
  });

  it('rechaza cuenta o conversación ajena y respuestas no verificables sin filtrar contenido externo', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ ...detail, display_id: 43 }), { status: 200 }));
    const client = new ChatwootClient(getChatwootConfig(env), fetcher);
    await expect(client.verify(2, 42)).rejects.toBeInstanceOf(ChatwootUnverifiableError);
    expect(fetcher).not.toHaveBeenCalled();
    await expect(client.verify(1, 42)).rejects.toBeInstanceOf(ChatwootUnverifiableError);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(new ChatwootClient(getChatwootConfig(env),
      async () => new Response(JSON.stringify({ ...detail, status: 'unknown' }))).verify(1, 42))
      .rejects.toBeInstanceOf(ChatwootUnverifiableError);
    await expect(new ChatwootClient(getChatwootConfig(env),
      async () => new Response('', { status: 404 })).verify(1, 42))
      .rejects.toBeInstanceOf(ChatwootUnverifiableError);
    await expect(new ChatwootClient(getChatwootConfig(env),
      async () => new Response(JSON.stringify(detail))).verify(1, 0))
      .rejects.toBeInstanceOf(ChatwootUnverifiableError);
    await expect(new ChatwootClient(getChatwootConfig(env),
      async () => new Response(JSON.stringify({ ...detail, last_activity_at: Number.MAX_VALUE }))).verify(1, 42))
      .rejects.toBeInstanceOf(ChatwootUnverifiableError);
  });

  it('reintenta solo GET fallido una vez y limita tamaño de respuesta y concurrencia', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValue(new Response(JSON.stringify(detail)));
    const client = new ChatwootClient(getChatwootConfig(env), fetcher);
    expect((await client.verify(1, 42)).displayId).toBe(42);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const failed = vi.fn(async () => { throw new Error('red con token-ficticio'); });
    await expect(new ChatwootClient(getChatwootConfig(env), failed).verify(1, 42))
      .rejects.toBeInstanceOf(ChatwootUnavailableError);
    expect(failed).toHaveBeenCalledTimes(2);
    await expect(new ChatwootClient(getChatwootConfig(env),
      async () => new Response('x'.repeat(70_000))).verify(1, 42))
      .rejects.toBeInstanceOf(ChatwootUnverifiableError);

    let active = 0;
    let peak = 0;
    const pending: (() => void)[] = [];
    const blocked = vi.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => pending.push(resolve));
      active -= 1;
      return new Response(JSON.stringify(detail));
    });
    const limited = new ChatwootClient(getChatwootConfig(env), blocked);
    const operations = Array.from({ length: 6 }, () => limited.verify(1, 42));
    await vi.waitFor(() => expect(pending.length).toBe(4));
    expect(peak).toBe(4);
    pending.splice(0).forEach((resolve) => resolve());
    await vi.waitFor(() => expect(pending.length).toBe(2));
    pending.splice(0).forEach((resolve) => resolve());
    await expect(Promise.all(operations)).resolves.toHaveLength(6);
    expect(peak).toBe(4);
  });
});
