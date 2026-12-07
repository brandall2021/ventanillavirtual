import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { IsInt, Min } from 'class-validator';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { OriginGuard } from '../auth/origin.guard';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { ChatwootLinksService } from './chatwoot.links.service';

export class LinkConversationDto {
  @IsInt() @Min(1) accountId!: number;
  @IsInt() @Min(1) displayId!: number;
  @IsInt() @Min(1) version!: number;
}

@Controller('requests/:id/conversations')
@UseGuards(SessionGuard, AccessGuard)
export class ChatwootLinksController {
  constructor(@Inject(ChatwootLinksService) private readonly links: ChatwootLinksService) {}

  @Get()
  @RequirePermission('requests:read')
  list(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.links.list(req.sessionUser!.id, id);
  }

  @Post()
  @RequirePermission('requests:manage')
  @UseGuards(OriginGuard)
  link(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: LinkConversationDto, whitelist: true, forbidNonWhitelisted: true }))
    body: LinkConversationDto) {
    return this.links.link(req.sessionUser!.id, id, body);
  }
}
