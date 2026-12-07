import { Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { ChatwootWebhookService } from './chatwoot.webhook.service';

@Controller('integrations/chatwoot/webhook')
export class ChatwootWebhookController {
  constructor(@Inject(ChatwootWebhookService) private readonly webhook: ChatwootWebhookService) {}

  @Post()
  @HttpCode(202)
  async receive(@Req() request: Request) {
    const header = (name: string): string | undefined => {
      const value: unknown = request.headers[name];
      return typeof value === 'string' ? value : undefined;
    };
    await this.webhook.receive(request.body as unknown, {
      timestamp: header('x-chatwoot-timestamp'),
      signature: header('x-chatwoot-signature'),
      delivery: header('x-chatwoot-delivery'),
    });
    return { accepted: true };
  }
}
