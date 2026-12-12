import { Module } from '@nestjs/common';
import { ScopeService } from '../access/scope.service';
import { AccessGuard } from '../access/access.guard';
import { AuthModule } from '../auth/auth.module';
import { ChatwootClient } from './chatwoot.client';
import { getChatwootConfig } from './chatwoot.config';
import { ChatwootLinksController } from './chatwoot.links.controller';
import { ChatwootLinksService } from './chatwoot.links.service';
import { ChatwootWebhookController } from './chatwoot.webhook.controller';
import { ChatwootWebhookService } from './chatwoot.webhook.service';

@Module({
  imports: [AuthModule],
  controllers: [ChatwootLinksController, ChatwootWebhookController],
  providers: [
    ScopeService,
    AccessGuard,
    { provide: ChatwootClient, useFactory: () => new ChatwootClient(getChatwootConfig(process.env), fetch) },
    ChatwootLinksService,
    ChatwootWebhookService,
  ],
})
export class ChatwootModule {}
