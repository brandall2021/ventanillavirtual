import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionCode, ROLE_PERMISSIONS, RoleCode } from './permissions';

const knownRoles = Object.keys(ROLE_PERMISSIONS) as RoleCode[];

@Injectable()
export class ScopeService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async allowed(userId: string, permission: PermissionCode, departmentId?: string): Promise<boolean> {
    const roles: { code: string }[] = await this.database.connection().query(
      'SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=$1',
      [userId],
    );
    const authorized = roles.map((role) => role.code)
      .filter((code): code is RoleCode => knownRoles.includes(code as RoleCode))
      .filter((code) => ROLE_PERMISSIONS[code].includes(permission));
    if (authorized.length === 0) return false;
    if (!departmentId || authorized.some((code) => code === 'SUPERADMIN' || code === 'ADMIN_FACE')) return true;
    const memberships: { department_id: string }[] = await this.database.connection().query(`
      SELECT ud.department_id FROM user_departments ud
      JOIN departments d ON d.id=ud.department_id
      WHERE ud.user_id=$1 AND ud.department_id=$2 AND d.active=true
    `, [userId, departmentId]);
    return memberships.length > 0;
  }
}
