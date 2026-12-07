import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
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
}
