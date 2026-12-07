import { isIP } from 'node:net';

export interface ChatwootConfig {
  apiBaseUrl: string;
  accountId: number;
  token: string;
  webhookSecret: string;
}

export function getChatwootConfig(env: NodeJS.ProcessEnv): ChatwootConfig | null {
  const { CHATWOOT_API_BASE_URL, CHATWOOT_ACCOUNT_ID, CHATWOOT_API_TOKEN, CHATWOOT_WEBHOOK_SECRET } = env;
  if (!CHATWOOT_API_BASE_URL || !CHATWOOT_ACCOUNT_ID || !CHATWOOT_API_TOKEN || !CHATWOOT_WEBHOOK_SECRET) return null;
  if (CHATWOOT_API_TOKEN === CHATWOOT_WEBHOOK_SECRET) {
    throw new Error('CHATWOOT_WEBHOOK_SECRET debe ser independiente del token API');
  }

  const url = new URL(CHATWOOT_API_BASE_URL);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !host || isIP(host.replace(/^\[|\]$/g, '')) !== 0 ||
    host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') ||
    !host.includes('.') || url.username || url.password ||
    url.pathname !== '/' || url.search || url.hash || url.port || url.origin !== CHATWOOT_API_BASE_URL) {
    throw new Error('CHATWOOT_API_BASE_URL debe ser un origen HTTPS aprobado sin ruta ni credenciales');
  }
  if (env.NODE_ENV === 'production' && (!env.CHATWOOT_ALLOWED_HOST || env.CHATWOOT_ALLOWED_HOST !== url.hostname)) {
    throw new Error('CHATWOOT_ALLOWED_HOST debe coincidir con el destino institucional aprobado');
  }
  const accountId = Number(CHATWOOT_ACCOUNT_ID);
  if (!Number.isSafeInteger(accountId) || accountId < 1 || !/^[1-9]\d*$/.test(CHATWOOT_ACCOUNT_ID)) {
    throw new Error('CHATWOOT_ACCOUNT_ID debe ser un entero positivo');
  }
  return { apiBaseUrl: url.origin, accountId, token: CHATWOOT_API_TOKEN, webhookSecret: CHATWOOT_WEBHOOK_SECRET };
}
