import { SetMetadata } from '@nestjs/common';

export type PermissionCode = 'users:read' | 'users:write' | 'departments:read' | 'departments:write' | 'roles:write' | 'teams:read' | 'teams:write' | 'categories:read' | 'categories:write' | 'requests:read' | 'requests:create' | 'requests:manage' | 'requests:work' | 'dashboard:read' | 'dashboard:export' | 'faq:read' | 'faq:manage' | 'faq:approve' | 'faq:publish';
export type RoleCode = 'SUPERADMIN' | 'ADMIN_FACE' | 'RESPONSABLE_AREA' | 'OPERADOR';

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  SUPERADMIN: ['users:read', 'users:write', 'departments:read', 'departments:write', 'roles:write', 'teams:read', 'teams:write', 'categories:read', 'categories:write', 'requests:read', 'requests:create', 'requests:manage', 'requests:work', 'dashboard:read', 'dashboard:export', 'faq:read', 'faq:manage', 'faq:approve', 'faq:publish'],
  ADMIN_FACE: ['users:read', 'users:write', 'departments:read', 'departments:write', 'teams:read', 'teams:write', 'categories:read', 'categories:write', 'requests:read', 'requests:create', 'requests:manage', 'requests:work', 'dashboard:read', 'dashboard:export', 'faq:read', 'faq:manage', 'faq:approve', 'faq:publish'],
  RESPONSABLE_AREA: ['departments:read', 'teams:read', 'requests:read', 'requests:create', 'requests:manage', 'dashboard:read', 'dashboard:export', 'faq:read'],
  OPERADOR: ['requests:read', 'requests:create', 'requests:work', 'faq:read'],
};

export const PERMISSION_KEY = 'required_permission';
export const DEPARTMENT_SCOPE_KEY = 'department_scope_param';
export const RequirePermission = (permission: PermissionCode): MethodDecorator => SetMetadata(PERMISSION_KEY, permission);
export const RequireDepartmentScope = (param: string): MethodDecorator => SetMetadata(DEPARTMENT_SCOPE_KEY, param);
