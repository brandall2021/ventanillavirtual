import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')
    || value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value) || value.length > 200) {
    return null;
  }
  return value;
}

@Injectable()
export class OAuthFlowStore {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  /**
   * @param returnTo Debe estar normalizado con safeReturnTo(); se guarda tal cual.
   */
  async create(returnTo: string | null): Promise<{ state: string; codeChallenge: string }> {
    const state = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
    await this.database.connection().query(
      "DELETE FROM oauth_flows WHERE expires_at < now() - interval '1 hour'",
    );
    await this.database.connection().query(
      `INSERT INTO oauth_flows (state_hash, code_verifier, return_to, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')`,
      [sha256(state), codeVerifier, returnTo],
    );
    return { state, codeChallenge };
  }

  async consume(state: string): Promise<{ codeVerifier: string; returnTo: string | null }> {
    if (typeof state !== 'string' || !state) throw new UnauthorizedException('Flujo OAuth inválido');
    // TypeORM devuelve [rows, rowCount] para UPDATE ... RETURNING.
    const [rows]: [{ code_verifier: string; return_to: string | null }[], number] =
      await this.database.connection().query(
        `UPDATE oauth_flows SET consumed_at=now()
         WHERE state_hash=$1 AND consumed_at IS NULL AND expires_at > now()
         RETURNING code_verifier, return_to`,
        [sha256(state)],
      );
    if (!rows[0]) throw new UnauthorizedException('Flujo OAuth inválido');
    return { codeVerifier: rows[0].code_verifier, returnTo: rows[0].return_to };
  }
}
