import { Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { AccessGuard } from '../access/access.guard';
import { RequireDepartmentScope, RequirePermission } from '../access/permissions';
import { SessionGuard } from '../auth/session.guard';
import { DatabaseService } from '../database/database.service';

@Controller('departments')
@UseGuards(SessionGuard, AccessGuard)
export class DepartmentsController {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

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
