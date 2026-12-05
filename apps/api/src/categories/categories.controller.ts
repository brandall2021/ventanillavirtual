import { BadRequestException, Body, Controller, DefaultValuePipe, Get, Inject, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { OriginGuard } from '../auth/origin.guard';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto, UpdateCategoryDto } from './categories.dto';

@Controller('categories')
@UseGuards(SessionGuard, AccessGuard)
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @Get()
  @RequirePermission('categories:read')
  list(
    @Query('page', new DefaultValuePipe(1), new ParseIntPipe()) page: number,
    @Query('limit', new DefaultValuePipe(20), new ParseIntPipe()) limit: number,
    @Query('q') q = '',
    @Query('active') active?: string,
  ) {
    if (page < 1 || limit < 1 || limit > 50 || q.length > 100 ||
        (active !== undefined && !['true', 'false'].includes(active))) throw new BadRequestException('Parámetros inválidos');
    return this.categories.list(page, limit, q, active === undefined ? undefined : active === 'true');
  }

  @Get(':id')
  @RequirePermission('categories:read')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.categories.get(id);
  }

  @Post()
  @RequirePermission('categories:write')
  @UseGuards(OriginGuard)
  create(@Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ expectedType: CreateCategoryDto, whitelist: true, forbidNonWhitelisted: true })) data: CreateCategoryDto) {
    return this.categories.create(req.sessionUser!.id, data);
  }

  @Patch(':id')
  @RequirePermission('categories:write')
  @UseGuards(OriginGuard)
  update(@Req() req: AuthenticatedRequest, @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ expectedType: UpdateCategoryDto, whitelist: true, forbidNonWhitelisted: true })) data: UpdateCategoryDto) {
    return this.categories.update(req.sessionUser!.id, id, data);
  }
}
