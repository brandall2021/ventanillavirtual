import { Controller, Get, Inject, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AccessGuard } from '../access/access.guard';
import { RequirePermission } from '../access/permissions';
import { AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { parseDashboardFilters } from './dashboard.dto';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(SessionGuard, AccessGuard)
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermission('dashboard:read')
  report(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.dashboard.report(req.sessionUser!.id, parseDashboardFilters(query));
  }

  @Get('options')
  @RequirePermission('dashboard:read')
  options(@Req() req: AuthenticatedRequest) {
    return this.dashboard.options(req.sessionUser!.id);
  }

  @Get('export')
  @RequirePermission('dashboard:export')
  async export(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>,
    @Res() response: Response) {
    const csv = await this.dashboard.export(req.sessionUser!.id, parseDashboardFilters(query));
    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="indicadores.csv"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(csv);
  }
}
