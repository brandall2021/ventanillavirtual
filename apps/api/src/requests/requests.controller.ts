import { BadRequestException, Body, Controller, DefaultValuePipe, Get, Inject, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { OriginGuard } from '../auth/origin.guard';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { AssignRequestDto, CHANNELS, CreateRequestDto, DeriveRequestDto, NoteRequestDto, PRIORITIES, PriorityRequestDto, STATUSES, StatusRequestDto } from './requests.dto';
import { RequestsService } from './requests.service';

function isUtcInstant(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === (value.includes('.') ? value : value.replace('Z', '.000Z'));
}

@Controller('requests')
@UseGuards(SessionGuard, AccessGuard)
export class RequestsController {
  constructor(@Inject(RequestsService) private readonly requests: RequestsService) {}

  @Get()
  @RequirePermission('requests:read')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('number') number?: string,
    @Query('departmentId') departmentId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('assignedUserId') assignedUserId?: string,
    @Query('status') status?: string,
    @Query('priority') priority?: string,
    @Query('channel') channel?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('unassigned') unassigned?: string,
    @Query('q') q?: string,
  ) {
    if (page < 1 || limit < 1 || limit > 50 || q !== undefined || (number !== undefined && number.length > 32) ||
      [departmentId, categoryId, assignedUserId].some((id) => id !== undefined && !isUUID(id)) ||
      (status !== undefined && !STATUSES.includes(status as typeof STATUSES[number])) ||
      (priority !== undefined && !PRIORITIES.includes(priority as typeof PRIORITIES[number])) ||
      (channel !== undefined && !CHANNELS.includes(channel as typeof CHANNELS[number])) ||
      (unassigned !== undefined && !['true', 'false'].includes(unassigned)) ||
      (from !== undefined && !isUtcInstant(from)) || (to !== undefined && !isUtcInstant(to)) ||
      (from !== undefined && to !== undefined && Date.parse(from) > Date.parse(to))) throw new BadRequestException('Filtros inválidos');
    return this.requests.list(req.sessionUser!.id, page, limit,
      { number, departmentId, categoryId, assignedUserId, status, priority, channel, unassigned, from, to });
  }

  @Get('options')
  @RequirePermission('requests:read')
  options(@Req() req: AuthenticatedRequest) { return this.requests.options(req.sessionUser!.id); }

  @Get(':id/history')
  @RequirePermission('requests:read')
  history(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.requests.history(req.sessionUser!.id, id);
  }

  @Get(':id')
  @RequirePermission('requests:read')
  get(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.requests.get(req.sessionUser!.id, id);
  }

  @Post()
  @RequirePermission('requests:create')
  @UseGuards(OriginGuard)
  create(@Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ expectedType: CreateRequestDto, whitelist: true, forbidNonWhitelisted: true })) data: CreateRequestDto) {
    return this.requests.create(req.sessionUser!.id, data);
  }

  @Post(':id/assign')
  @RequirePermission('requests:manage')
  @UseGuards(OriginGuard)
  assign(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: AssignRequestDto, whitelist: true, forbidNonWhitelisted: true })) data: AssignRequestDto) {
    return this.requests.apply(req.sessionUser!.id, id, 'assign', data);
  }

  @Post(':id/derive')
  @RequirePermission('requests:manage')
  @UseGuards(OriginGuard)
  derive(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: DeriveRequestDto, whitelist: true, forbidNonWhitelisted: true })) data: DeriveRequestDto) {
    return this.requests.apply(req.sessionUser!.id, id, 'derive', data);
  }

  @Post(':id/status')
  @RequirePermission('requests:read')
  @UseGuards(OriginGuard)
  status(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: StatusRequestDto, whitelist: true, forbidNonWhitelisted: true })) data: StatusRequestDto) {
    return this.requests.apply(req.sessionUser!.id, id, 'status', data);
  }

  @Post(':id/priority')
  @RequirePermission('requests:manage')
  @UseGuards(OriginGuard)
  priority(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: PriorityRequestDto, whitelist: true, forbidNonWhitelisted: true })) data: PriorityRequestDto) {
    return this.requests.apply(req.sessionUser!.id, id, 'priority', data);
  }

  @Post(':id/notes')
  @RequirePermission('requests:read')
  @UseGuards(OriginGuard)
  notes(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: NoteRequestDto, whitelist: true, forbidNonWhitelisted: true })) data: NoteRequestDto) {
    return this.requests.apply(req.sessionUser!.id, id, 'notes', data);
  }
}
