import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { DepartmentsController } from './departments/departments.controller';
import { AccessGuard } from './access/access.guard';
import { ScopeService } from './access/scope.service';

@Module({
  imports: [AuthModule],
  controllers: [HealthController, DepartmentsController],
  providers: [AccessGuard, ScopeService],
})
export class AppModule {}
