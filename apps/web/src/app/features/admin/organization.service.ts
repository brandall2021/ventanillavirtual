import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

export interface Page<T> { items: T[]; total: number; page: number; limit: number }
export type RoleCode = 'SUPERADMIN' | 'ADMIN_FACE' | 'RESPONSABLE_AREA' | 'OPERADOR';
export interface Department {
  id: string; code: string; name: string; description: string | null; displayOrder: number; active: boolean;
}
export interface InternalUser {
  id: string; email: string; firstName: string | null; lastName: string | null;
  username: string | null; active: boolean; roles: RoleCode[]; departmentIds: string[];
}
export interface UserDraft {
  email: string; firstName: string; lastName: string; password?: string;
  departmentIds: string[]; role?: RoleCode;
}
export interface DepartmentDraft {
  code: string; name: string; description?: string; displayOrder: number;
}
export interface Team {
  id: string; departmentId: string; name: string; chatwootTeamId: null; active: boolean;
}
export interface TeamDraft { departmentId: string; name: string }
export interface TeamMember { userId: string; active: boolean }
export type Priority = 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';
export interface Category {
  id: string; code: string; name: string; description: string | null;
  suggestedDepartmentId: string | null; defaultPriority: Priority; active: boolean;
}
export interface CategoryDraft {
  code: string; name: string; description?: string | null;
  suggestedDepartmentId?: string | null; defaultPriority: Priority;
}

@Injectable({ providedIn: 'root' })
export class OrganizationService {
  private readonly http = inject(HttpClient);

  users(page = 1, limit = 20, q = '') {
    const params = new HttpParams().set('page', page).set('limit', limit).set('q', q);
    return this.http.get<Page<InternalUser>>('/api/v1/users', { params, withCredentials: true });
  }
  user(id: string) {
    return this.http.get<InternalUser>(`/api/v1/users/${id}`, { withCredentials: true });
  }
  createUser(data: UserDraft) {
    return this.http.post<InternalUser>('/api/v1/users', data, { withCredentials: true });
  }
  updateUser(id: string, data: Partial<Pick<InternalUser, 'firstName' | 'lastName' | 'active' | 'departmentIds'>>) {
    return this.http.patch<InternalUser>(`/api/v1/users/${id}`, data, { withCredentials: true });
  }
  changeRole(id: string, role: RoleCode) {
    return this.http.put<InternalUser>(`/api/v1/users/${id}/role`, { role }, { withCredentials: true });
  }
  departments(page = 1, limit = 20, q = '', active?: boolean) {
    let params = new HttpParams().set('page', page).set('limit', limit).set('q', q);
    if (active !== undefined) params = params.set('active', active);
    return this.http.get<Page<Department>>('/api/v1/departments', { params, withCredentials: true });
  }
  createDepartment(data: DepartmentDraft) {
    return this.http.post<Department>('/api/v1/departments', data, { withCredentials: true });
  }
  updateDepartment(id: string, data: Partial<Pick<Department, 'name' | 'description' | 'displayOrder' | 'active'>>) {
    return this.http.patch<Department>(`/api/v1/departments/${id}`, data, { withCredentials: true });
  }
  teams(page = 1, limit = 20, q = '', departmentId?: string, active?: boolean) {
    let params = new HttpParams().set('page', page).set('limit', limit).set('q', q);
    if (departmentId) params = params.set('departmentId', departmentId);
    if (active !== undefined) params = params.set('active', active);
    return this.http.get<Page<Team>>('/api/v1/teams', { params, withCredentials: true });
  }
  createTeam(data: TeamDraft) {
    return this.http.post<Team>('/api/v1/teams', data, { withCredentials: true });
  }
  updateTeam(id: string, data: Partial<Pick<Team, 'name' | 'active'>>) {
    return this.http.patch<Team>(`/api/v1/teams/${id}`, data, { withCredentials: true });
  }
  teamMembers(id: string) {
    return this.http.get<{ items: TeamMember[] }>(`/api/v1/teams/${id}/members`, { withCredentials: true });
  }
  replaceTeamMembers(id: string, userIds: string[]) {
    return this.http.put<{ items: TeamMember[] }>(`/api/v1/teams/${id}/members`, { userIds }, { withCredentials: true });
  }
  categories(page = 1, limit = 20, q = '', active?: boolean) {
    let params = new HttpParams().set('page', page).set('limit', limit).set('q', q);
    if (active !== undefined) params = params.set('active', active);
    return this.http.get<Page<Category>>('/api/v1/categories', { params, withCredentials: true });
  }
  createCategory(data: CategoryDraft) {
    return this.http.post<Category>('/api/v1/categories', data, { withCredentials: true });
  }
  updateCategory(id: string, data: Partial<Pick<Category, 'name' | 'description' | 'suggestedDepartmentId' | 'defaultPriority' | 'active'>>) {
    return this.http.patch<Category>(`/api/v1/categories/${id}`, data, { withCredentials: true });
  }
}
