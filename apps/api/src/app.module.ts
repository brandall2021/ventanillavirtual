import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { DepartmentsController } from './departments/departments.controller';
import { AccessGuard } from './access/access.guard';
import { ScopeService } from './access/scope.service';
import { RequestIdMiddleware } from './config/request-id.middleware';
import { DepartmentsService } from './departments/departments.service';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';
import { TeamsController } from './teams/teams.controller';
import { TeamsService } from './teams/teams.service';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { RequestsController } from './requests/requests.controller';
import { RequestsService } from './requests/requests.service';
import { ChatwootModule } from './chatwoot/chatwoot.module';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { FaqController } from './faq/faq.controller';
import { FaqService } from './faq/faq.service';

@Module({
  imports: [AuthModule, ChatwootModule],
  controllers: [HealthController, DepartmentsController, UsersController, TeamsController, CategoriesController, RequestsController, DashboardController, FaqController],
  providers: [AccessGuard, ScopeService, RequestIdMiddleware, DepartmentsService, UsersService, TeamsService, CategoriesService, RequestsService, DashboardService, FaqService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
