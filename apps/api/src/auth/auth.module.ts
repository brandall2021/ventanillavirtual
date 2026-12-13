import { Module } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { googleConfigFromEnv } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import {
  GOOGLE_CONFIG, GOOGLE_OAUTH_CLIENT, GoogleOAuthClientImpl,
} from './google.client';
import { OAuthFlowStore } from './oauth-flow.store';
import { OAuthService } from './oauth.service';
import { OriginGuard } from './origin.guard';
import { SessionGuard } from './session.guard';

@Module({
  controllers: [AuthController],
  providers: [
    DatabaseService, AuditService, AuthService, OriginGuard, SessionGuard,
    OAuthFlowStore, OAuthService,
    { provide: GOOGLE_CONFIG, useFactory: () => googleConfigFromEnv(process.env) },
    {
      provide: GOOGLE_OAUTH_CLIENT,
      useFactory: (config: ReturnType<typeof googleConfigFromEnv>) =>
        config ? new GoogleOAuthClientImpl(config) : null,
      inject: [GOOGLE_CONFIG],
    },
  ],
  exports: [DatabaseService, AuthService, SessionGuard],
})
export class AuthModule {}
