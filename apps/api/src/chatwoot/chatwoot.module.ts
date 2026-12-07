import { Module } from '@nestjs/common';
import { ScopeService } from '../access/scope.service';
import { AccessGuard } from '../access/access.guard';
import { AuthModule } from '../auth/auth.module';
import { ChatwootClient } from './chatwoot.client';
import { ChatwootLinksController } from './chatwoot.links.controller';
import { ChatwootLinksService } from './chatwoot.links.service';

@Module({
  imports: [AuthModule],
  controllers: [ChatwootLinksController],
  providers: [ScopeService, AccessGuard, ChatwootClient, ChatwootLinksService],
})
export class ChatwootModule {}
