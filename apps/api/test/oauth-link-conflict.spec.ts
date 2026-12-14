import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuditService } from '../src/audit/audit.service';
import { AuthService } from '../src/auth/auth.service';
import { GoogleOAuthClient } from '../src/auth/google.client';
import { OAuthFlowStore } from '../src/auth/oauth-flow.store';
import { OAuthService } from '../src/auth/oauth.service';
import { GoogleConfig } from '../src/config/env';
import { DatabaseService } from '../src/database/database.service';

const config: GoogleConfig = {
  clientId: 'cliente-ficticio',
  clientSecret: 'secreto-ficticio',
  allowedDomain: 'example.invalid',
  redirectUri: 'http://localhost:4200/api/v1/auth/google/callback',
};

describe('vínculo de identidad concurrente', () => {
  it('rechaza con link_conflict cuando otro flujo vinculó la cuenta antes', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'user-1', active: true, google_sub: null }])
      .mockResolvedValueOnce([[], 0]);
    const database = { connection: () => ({ query }) } as unknown as DatabaseService;
    const audit = { record: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const auth = { createSession: vi.fn() } as unknown as AuthService;
    const flows = {
      consume: vi.fn().mockResolvedValue({ codeVerifier: 'verificador', returnTo: '/' }),
    } as unknown as OAuthFlowStore;
    const google = {
      enabled: true,
      authorizationUrl: vi.fn(),
      exchange: vi.fn().mockResolvedValue({
        sub: 'sub-entrante',
        email: 'persona@example.invalid',
        emailVerified: true,
        hostedDomain: 'example.invalid',
      }),
    } as unknown as GoogleOAuthClient;

    const service = new OAuthService(database, audit, auth, flows, config, google);
    const rejection = service.complete({ code: 'codigo', state: 'estado', clientIp: 'ip-race' });

    await expect(rejection).rejects.toBeInstanceOf(UnauthorizedException);
    expect(auth.createSession).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith('OAUTH_LOGIN_FAILURE', 'user-1', { reason: 'link_conflict' });
    expect(query.mock.calls[2]?.[0]).toContain('google_sub IS NULL');
  });
});
