import { Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { DatabaseService } from '../database/database.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OriginGuard } from './origin.guard';
import { SessionGuard } from './session.guard';

@Module({
  controllers: [AuthController],
  providers: [DatabaseService, AuditService, AuthService, OriginGuard, SessionGuard],
  exports: [DatabaseService, AuthService, SessionGuard],
})
export class AuthModule {}
