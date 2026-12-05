import { BadRequestException, Body, Controller, DefaultValuePipe, Get, Inject, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { OriginGuard } from '../auth/origin.guard';
import { CreateTeamDto, TeamMembersDto, UpdateTeamDto } from './teams.dto';
import { TeamsService } from './teams.service';

@Controller('teams')
@UseGuards(SessionGuard, AccessGuard)
export class TeamsController {
  constructor(@Inject(TeamsService) private readonly teams: TeamsService) {}

  @Get()
  @RequirePermission('teams:read')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('page', new DefaultValuePipe(1), new ParseIntPipe()) page: number,
    @Query('limit', new DefaultValuePipe(20), new ParseIntPipe()) limit: number,
    @Query('q') q = '',
    @Query('departmentId') departmentId?: string,
    @Query('active') active?: string,
  ) {
    if (page < 1 || limit < 1 || limit > 50 || q.length > 100 || (departmentId && !isUUID(departmentId)) ||
        (active !== undefined && !['true', 'false'].includes(active))) throw new BadRequestException('Parámetros inválidos');
    return this.teams.list(req.sessionUser!.id, page, limit, q, departmentId, active === undefined ? undefined : active === 'true');
  }

  @Get(':id/members')
  @RequirePermission('teams:read')
  members(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.teams.members(req.sessionUser!.id, id);
  }

  @Get(':id')
  @RequirePermission('teams:read')
  get(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.teams.get(req.sessionUser!.id, id);
  }

  @Post()
  @RequirePermission('teams:write')
  @UseGuards(OriginGuard)
  create(@Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ expectedType: CreateTeamDto, whitelist: true, forbidNonWhitelisted: true })) data: CreateTeamDto) {
    return this.teams.create(req.sessionUser!.id, data);
  }

  @Patch(':id')
  @RequirePermission('teams:write')
  @UseGuards(OriginGuard)
  update(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: UpdateTeamDto, whitelist: true, forbidNonWhitelisted: true })) data: UpdateTeamDto) {
    return this.teams.update(req.sessionUser!.id, id, data);
  }

  @Put(':id/members')
  @RequirePermission('teams:write')
  @UseGuards(OriginGuard)
  replaceMembers(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: TeamMembersDto, whitelist: true, forbidNonWhitelisted: true })) data: TeamMembersDto) {
    return this.teams.replaceMembers(req.sessionUser!.id, id, data.userIds);
  }
}
