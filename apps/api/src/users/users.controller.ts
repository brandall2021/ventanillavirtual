import {
  BadRequestException, Body, Controller, DefaultValuePipe, Get, Inject, Param, ParseIntPipe,
  ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards, ValidationPipe,
} from '@nestjs/common';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { OriginGuard } from '../auth/origin.guard';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { ChangeRoleDto, CreateUserDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

@Controller('users')
@UseGuards(SessionGuard, AccessGuard)
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get()
  @RequirePermission('users:read')
  list(
    @Query('page', new DefaultValuePipe(1), new ParseIntPipe()) page: number,
    @Query('limit', new DefaultValuePipe(20), new ParseIntPipe()) limit: number,
    @Query('q') q = '',
  ) {
    if (page < 1 || limit < 1 || limit > 50 || typeof q !== 'string') throw new BadRequestException('Parámetros inválidos');
    return this.users.list(page, limit, q);
  }

  @Get(':id')
  @RequirePermission('users:read')
  getOne(@Param('id', new ParseUUIDPipe()) id: string) { return this.users.getOne(id); }

  @Post()
  @RequirePermission('users:write')
  @UseGuards(OriginGuard)
  create(@Req() req: AuthenticatedRequest, @Body(new ValidationPipe({
    expectedType: CreateUserDto, whitelist: true, forbidNonWhitelisted: true,
  })) data: CreateUserDto) {
    return this.users.create(req.sessionUser!.id, data);
  }

  @Patch(':id')
  @RequirePermission('users:write')
  @UseGuards(OriginGuard)
  update(
    @Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: UpdateUserDto, whitelist: true, forbidNonWhitelisted: true }))
    data: UpdateUserDto,
  ) { return this.users.update(req.sessionUser!.id, id, data); }

  @Put(':id/role')
  @RequirePermission('roles:write')
  @UseGuards(OriginGuard)
  changeRole(
    @Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: ChangeRoleDto, whitelist: true, forbidNonWhitelisted: true }))
    data: ChangeRoleDto,
  ) { return this.users.changeRole(req.sessionUser!.id, id, data); }
}
