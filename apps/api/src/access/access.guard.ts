import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedRequest } from '../auth/session.guard';
import { DEPARTMENT_SCOPE_KEY, PERMISSION_KEY, PermissionCode } from './permissions';
import { ScopeService } from './scope.service';

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ScopeService) private readonly scope: ScopeService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.getAllAndOverride<PermissionCode>(PERMISSION_KEY, [context.getHandler(), context.getClass()]);
    const scopeParam = this.reflector.getAllAndOverride<string>(DEPARTMENT_SCOPE_KEY, [context.getHandler(), context.getClass()]);
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!permission || !request.sessionUser) throw new ForbiddenException('Acceso no autorizado');
    const departmentId = scopeParam ? request.params[scopeParam] : undefined;
    if (scopeParam && (typeof departmentId !== 'string' || !departmentId)) throw new ForbiddenException('Área requerida');
    if (departmentId !== undefined && typeof departmentId !== 'string') throw new ForbiddenException('Área inválida');
    if (!await this.scope.allowed(request.sessionUser.id, permission, departmentId)) {
      throw new ForbiddenException('Acceso no autorizado');
    }
    return true;
  }
}
