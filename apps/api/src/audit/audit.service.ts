import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class AuditService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async record(action: 'LOGIN_SUCCESS' | 'LOGIN_FAILURE' | 'LOGOUT', actorId: string | null): Promise<void> {
    await this.database.connection().query(
      'INSERT INTO audit_logs (actor_user_id, action) VALUES ($1, $2)',
      [actorId, action],
    );
  }
}
