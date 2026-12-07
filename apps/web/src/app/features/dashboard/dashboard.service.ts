import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';

export interface DashboardFilters {
  from?: string; to?: string; departmentId?: string; categoryId?: string;
  channel?: string; assignedUserId?: string;
}
export interface DashboardOptions {
  departments: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  operators: { id: string; departmentId: string }[];
  channels: string[];
}
export interface DashboardReport {
  generatedAt: string; period: { from: string; to: string }; timeZone: string;
  received: number; resolved: number; distinctResolvedRequests: number;
  pendingNow: number; inProgressNow: number; unassignedNow: number;
  operatorLoad: { assignedNow: number };
  reopened: number; reopenedRequests: number; reopenRate: number | null;
  resolutionHours: { sampleSize: number; mean: number | null; median: number | null };
  firstResponseHours: { available: false; reason: string };
  overdue: { available: false; reason: string };
  trend: { day: string; count: number }[];
  byChannel: { channel: string; count: number }[];
  byCategory: { categoryId: string | null; categoryName: string; count: number }[];
  byDepartment: { departmentId: string; departmentName: string; count: number }[];
  oldestOpen: { number: string; status: string; departmentId: string; createdAt: string; ageHours: number }[];
}

@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private readonly http = inject(HttpClient);
  private params(filters: DashboardFilters): HttpParams {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') params = params.set(key, value);
    }
    return params;
  }
  report(filters: DashboardFilters) {
    return this.http.get<DashboardReport>('/api/v1/dashboard', { params: this.params(filters), withCredentials: true });
  }
  options() {
    return this.http.get<DashboardOptions>('/api/v1/dashboard/options', { withCredentials: true });
  }
  export(filters: DashboardFilters) {
    return this.http.get('/api/v1/dashboard/export',
      { params: this.params(filters), responseType: 'blob', withCredentials: true });
  }
}
