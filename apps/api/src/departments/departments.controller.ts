import { BadRequestException, Body, Controller, DefaultValuePipe, Get, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { AccessGuard } from '../access/access.guard';
import { RequireDepartmentScope, RequirePermission } from '../access/permissions';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { OriginGuard } from '../auth/origin.guard';
import { DatabaseService } from '../database/database.service';
import { CreateDepartmentDto, UpdateDepartmentDto } from './departments.dto';
import { DepartmentsService } from './departments.service';

@Controller('departments')
@UseGuards(SessionGuard, AccessGuard)
export class DepartmentsController {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(DepartmentsService) private readonly departments: DepartmentsService,
  ) {}

  @Get()
  @RequirePermission('departments:write')
  list(
    @Query('page', new DefaultValuePipe(1), new ParseIntPipe()) page: number,
    @Query('limit', new DefaultValuePipe(20), new ParseIntPipe()) limit: number,
    @Query('q') q = '',
    @Query('active') active?: string,
  ) {
    if (page < 1 || limit < 1 || limit > 50 || (active !== undefined && !['true', 'false'].includes(active))) {
      throw new BadRequestException('Parámetros inválidos');
    }
    return this.departments.list(page, limit, q, active === undefined ? undefined : active === 'true');
  }

  @Post()
  @RequirePermission('departments:write')
  @UseGuards(OriginGuard)
  create(
    @Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ expectedType: CreateDepartmentDto, whitelist: true, forbidNonWhitelisted: true }))
    data: CreateDepartmentDto,
  ) {
    return this.departments.create(req.sessionUser!.id, data);
  }

  @Patch(':id')
  @RequirePermission('departments:write')
  @UseGuards(OriginGuard)
  update(
    @Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: UpdateDepartmentDto, whitelist: true, forbidNonWhitelisted: true }))
    data: UpdateDepartmentDto,
  ) {
    return this.departments.update(req.sessionUser!.id, id, data);
  }

  @Get(':id')
  @RequirePermission('departments:read')
  @RequireDepartmentScope('id')
  async getOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<{ id: string; name: string }> {
    const rows: { id: string; name: string }[] = await this.database.connection().query(
      'SELECT id,name FROM departments WHERE id=$1 AND active=true',
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Área no encontrada');
    return rows[0];
  }
}
