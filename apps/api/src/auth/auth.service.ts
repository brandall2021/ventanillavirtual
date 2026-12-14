import { createHash, randomBytes } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../audit/audit.service';
import { RoleCode, ROLE_PERMISSIONS } from '../access/permissions';

type UserRow = { id: string; email: string; password_hash: string | null; active: boolean };
export type SessionUser = Pick<UserRow, 'id' | 'email'>;
export type SessionWithRoles = SessionUser & { roles: RoleCode[] };

@Injectable()
export class AuthService {
  private readonly dummyHash = hash('contraseña-aleatoria-sin-usuario');
  // Una sola instancia local: usar almacenamiento compartido antes de producción horizontal.
  private readonly attempts = new Map<string, { count: number; expiresAt: number }>();

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async login(email: string, password: string, clientIp: string): Promise<{ user: SessionUser; token: string }> {
    const normalized = email.trim().toLowerCase();
    this.limitAttempts(clientIp, normalized);
    const rows: UserRow[] = await this.database.connection().query(
      'SELECT id,email,password_hash,active FROM users WHERE lower(email) = $1',
      [normalized],
    );
    const user = rows[0];
    const matches = await verify(user?.password_hash ?? await this.dummyHash, password);
    if (!user?.active || !matches) {
      await this.audit.record('LOGIN_FAILURE', null);
      throw new UnauthorizedException('Credenciales inválidas');
    }
    const superRows: { id: string }[] = await this.database.connection().query(
      `SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id=ur.role_id
       WHERE ur.user_id=$1 AND r.code='SUPERADMIN' LIMIT 1`,
      [user.id],
    );
    if (!superRows[0]) {
      await this.audit.record('LOGIN_FAILURE', null);
      throw new UnauthorizedException('Credenciales inválidas');
    }
    const token = await this.createSession(user.id);
    await this.audit.record('LOGIN_SUCCESS', user.id);
    return { user: { id: user.id, email: user.email }, token };
  }

  async createSession(userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.database.connection().query(
      "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '8 hours')",
      [userId, this.tokenHash(token)],
    );
    return token;
  }

  async userForToken(token: string): Promise<SessionUser> {
    const rows: SessionUser[] = await this.database.connection().query(`
      SELECT u.id, u.email FROM sessions s
      JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.active=true
    `, [this.tokenHash(token)]);
    if (!rows[0]) throw new UnauthorizedException();
    return rows[0];
  }

  async rolesForUser(userId: string): Promise<RoleCode[]> {
    const rows: { code: string }[] = await this.database.connection().query(
      'SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=$1 ORDER BY r.code',
      [userId],
    );
    return rows.map((row) => row.code).filter((code): code is RoleCode => code in ROLE_PERMISSIONS);
  }

  async logout(userId: string, token: string): Promise<void> {
    await this.database.connection().query(
      'UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND user_id=$2 AND revoked_at IS NULL',
      [this.tokenHash(token), userId],
    );
    await this.audit.record('LOGOUT', userId);
  }

  private tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private limitAttempts(clientIp: string, email: string): void {
    const now = Date.now();
    for (const [key, entry] of this.attempts) {
      if (entry.expiresAt <= now) this.attempts.delete(key);
    }
    for (const [value, max] of [[`ip:${clientIp}`, 30], [`account:${clientIp}:${email}`, 5]] as const) {
      const key = this.tokenHash(value);
      const previous = this.attempts.get(key);
      if (previous && previous.count >= max) throw new HttpException('Demasiados intentos', HttpStatus.TOO_MANY_REQUESTS);
      if (this.attempts.size >= 10_000 && !previous) throw new HttpException('Demasiados intentos', HttpStatus.TOO_MANY_REQUESTS);
      this.attempts.set(key, { count: (previous?.count ?? 0) + 1, expiresAt: previous?.expiresAt ?? now + 60_000 });
    }
  }
}
