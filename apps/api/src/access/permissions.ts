import { SetMetadata } from '@nestjs/common';

export type PermissionCode = 'users:read' | 'users:write' | 'departments:read' | 'departments:write' | 'roles:write';
export type RoleCode = 'SUPERADMIN' | 'ADMIN_FACE' | 'RESPONSABLE_AREA' | 'OPERADOR';

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  SUPERADMIN: ['users:read', 'users:write', 'departments:read', 'departments:write', 'roles:write'],
  ADMIN_FACE: ['users:read', 'users:write', 'departments:read', 'departments:write'],
  RESPONSABLE_AREA: ['departments:read'],
  OPERADOR: [],
};

export const PERMISSION_KEY = 'required_permission';
export const DEPARTMENT_SCOPE_KEY = 'department_scope_param';
export const RequirePermission = (permission: PermissionCode): MethodDecorator => SetMetadata(PERMISSION_KEY, permission);
export const RequireDepartmentScope = (param: string): MethodDecorator => SetMetadata(DEPARTMENT_SCOPE_KEY, param);
