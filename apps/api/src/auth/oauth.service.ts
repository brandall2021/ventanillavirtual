import { createHash } from 'node:crypto';
import {
  HttpException, HttpStatus, Inject, Injectable, Logger, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { GoogleConfig } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { AuthService } from './auth.service';
import { GOOGLE_CONFIG, GOOGLE_OAUTH_CLIENT, GoogleIdentity, GoogleOAuthClient } from './google.client';
import { OAuthFlowStore, safeReturnTo } from './oauth-flow.store';

type UserRow = { id: string; active: boolean; google_sub: string | null };

@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);
  private readonly attempts = new Map<string, { count: number; expiresAt: number }>();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(OAuthFlowStore) private readonly flows: OAuthFlowStore,
    @Inject(GOOGLE_CONFIG) private readonly config: GoogleConfig | null,
    @Inject(GOOGLE_OAUTH_CLIENT) private readonly google: GoogleOAuthClient | null,
  ) {}

  enabled(): boolean {
    return this.google !== null && this.config !== null;
  }

  async begin(returnTo: unknown, clientIp: string): Promise<{ state: string; codeChallenge: string }> {
    this.limit(clientIp);
    if (!this.enabled()) throw new ServiceUnavailableException('Ingreso con Google no configurado');
    return this.flows.create(safeReturnTo(returnTo));
  }

  authorizationUrl(state: string, codeChallenge: string): string {
    if (!this.google) throw new ServiceUnavailableException('Ingreso con Google no configurado');
    return this.google.authorizationUrl({ state, codeChallenge });
  }

  async complete(input: { code: string; state: string; clientIp: string }): Promise<{ token: string; returnTo: string }> {
    this.limit(input.clientIp);
    const config = this.config;
    const google = this.google;
    if (!config || !google) {
      throw new ServiceUnavailableException('Ingreso con Google no configurado');
    }
    let flow: { codeVerifier: string; returnTo: string | null };
    try {
      flow = await this.flows.consume(input.state);
    } catch {
      return this.reject('state');
    }
    let identity: GoogleIdentity;
    try {
      identity = await google.exchange(input.code, flow.codeVerifier);
    } catch (error) {
      this.logger.warn(`Falló el canje del código OAuth con Google: ${resumenErrorGoogle(error)}`);
      return this.reject('token');
    }
    const email = identity.email.trim().toLowerCase();
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (!identity.emailVerified) return this.reject('email_unverified');
    if (!email.includes('@') || domain !== config.allowedDomain
      || (identity.hostedDomain !== null && identity.hostedDomain.toLowerCase() !== config.allowedDomain)) {
      return this.reject('domain');
    }

    const linked: UserRow[] = await this.database.connection().query(
      'SELECT id,active,google_sub FROM users WHERE google_sub=$1', [identity.sub],
    );
    let user = linked[0];
    if (!user) {
      const byEmail: UserRow[] = await this.database.connection().query(
        'SELECT id,active,google_sub FROM users WHERE lower(email)=$1', [email],
      );
      user = byEmail[0];
      if (!user) return this.reject('not_provisioned');
      if (!user.active) return this.reject('inactive', user.id);
      if (user.google_sub && user.google_sub !== identity.sub) return this.reject('sub_mismatch', user.id);
      if (!user.google_sub) {
        try {
          // TypeORM devuelve [rows, rowCount] para UPDATE ... RETURNING.
          const [rows]: [{ id: string }[], number] = await this.database.connection().query(
            'UPDATE users SET google_sub=$2 WHERE id=$1 AND google_sub IS NULL RETURNING id',
            [user.id, identity.sub],
          );
          if (!rows[0]) return this.reject('link_conflict', user.id);
        } catch (error) {
          if (error instanceof QueryFailedError
            && (error.driverError as { code?: string }).code === '23505') {
            return this.reject('link_conflict', user.id);
          }
          throw error;
        }
        await this.audit.record('OAUTH_LINK', user.id);
      }
    }
    if (!user.active) return this.reject('inactive', user.id);
    const token = await this.auth.createSession(user.id);
    await this.audit.record('OAUTH_LOGIN_SUCCESS', user.id);
    return { token, returnTo: flow.returnTo ?? '/' };
  }

  private async reject(reason: string, actorId: string | null = null): Promise<never> {
    await this.audit.record('OAUTH_LOGIN_FAILURE', actorId, { reason });
    throw new UnauthorizedException('No se pudo iniciar sesión');
  }

  private limit(clientIp: string): void {
    const now = Date.now();
    for (const [key, entry] of this.attempts) {
      if (entry.expiresAt <= now) this.attempts.delete(key);
    }
    const key = createHash('sha256').update(`oauth:${clientIp}`).digest('hex');
    const previous = this.attempts.get(key);
    if (previous && previous.count >= 20) {
      throw new HttpException('Demasiados intentos', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.attempts.size >= 10_000 && !previous) {
      throw new HttpException('Demasiados intentos', HttpStatus.TOO_MANY_REQUESTS);
    }
    this.attempts.set(key, {
      count: (previous?.count ?? 0) + 1,
      expiresAt: previous?.expiresAt ?? now + 60_000,
    });
  }
}

export function resumenErrorGoogle(error: unknown): string {
  const response = (error as {
    response?: { data?: { error?: unknown; error_description?: unknown } };
  })?.response?.data;
  if (typeof response?.error === 'string') {
    return typeof response.error_description === 'string'
      ? `${response.error}: ${response.error_description}`
      : response.error;
  }
  return error instanceof Error ? error.message : 'error desconocido';
}
