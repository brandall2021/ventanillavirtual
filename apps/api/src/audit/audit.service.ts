import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

export type AuditAction =
  | 'LOGIN_SUCCESS' | 'LOGIN_FAILURE' | 'LOGOUT'
  | 'OAUTH_LOGIN_SUCCESS' | 'OAUTH_LOGIN_FAILURE' | 'OAUTH_LINK';

@Injectable()
export class AuditService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async record(
    action: AuditAction,
    actorId: string | null,
    metadata: Record<string, string> = {},
  ): Promise<void> {
    await this.database.connection().query(
      'INSERT INTO audit_logs (actor_user_id, action, metadata) VALUES ($1, $2, $3)',
      [actorId, action, JSON.stringify(metadata)],
    );
  }
}
