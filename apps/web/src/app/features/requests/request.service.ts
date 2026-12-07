import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Page } from '../admin/organization.service';

export type RequestStatus = 'RECIBIDA' | 'PENDIENTE' | 'EN_PROCESO' | 'ESPERANDO_ESTUDIANTE' |
  'DERIVADA' | 'RESUELTA' | 'CERRADA' | 'REABIERTA';
export type Priority = 'BAJA' | 'NORMAL' | 'ALTA' | 'URGENTE';
export type Channel = 'PRESENCIAL' | 'TELEFONO' | 'EMAIL' | 'WEB';

export interface RequestSummary {
  id: string; number: string; title: string; status: RequestStatus; priority: Priority;
  categoryId: string | null; departmentId: string; assignedUserId: string | null;
  channel: Channel | null; createdAt: string; updatedAt: string; version: number;
}
export interface RequestDetail extends RequestSummary {
  description: string; contactName: string | null; contactEmail: string | null;
  resolution: string | null; closureReason: string | null; closedBy: string | null;
  closedAt: string | null; createdBy: string;
}
export interface RequestEvent {
  id: string; requestId: string; actorUserId: string; action: string; fromStatus: RequestStatus | null;
  toStatus: RequestStatus | null; fromDepartmentId: string | null; toDepartmentId: string | null;
  fromAssigneeId: string | null; toAssigneeId: string | null; detail: string | null; createdAt: string;
}
export interface ConversationReference {
  id: string; requestId: string; accountId: number; displayId: number;
  externalStatus: string | null; inboxId: number | null; lastExternalAt: string | null;
  createdAt: string; availability: 'available' | 'not_configured';
}
export interface RequestOptions {
  departments: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  operators: { id: string; name: string; departmentId: string }[];
}
export interface RequestFilters {
  number?: string; status?: RequestStatus | ''; departmentId?: string; categoryId?: string;
  assignedUserId?: string; channel?: Channel | ''; priority?: Priority | '';
  from?: string; to?: string; unassigned?: boolean;
}
export interface NewRequest {
  title: string; description: string; departmentId: string; categoryId?: string;
  contactName?: string; contactEmail?: string; channel?: Channel; priority?: Priority;
}

@Injectable({ providedIn: 'root' })
export class RequestService {
  private readonly http = inject(HttpClient);

  list(page: number, limit: number, filters: RequestFilters = {}) {
    let params = new HttpParams().set('page', page).set('limit', limit);
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<Page<RequestSummary>>('/api/v1/requests', { params, withCredentials: true });
  }
  get(id: string) {
    return this.http.get<RequestDetail>(`/api/v1/requests/${id}`, { withCredentials: true });
  }
  history(id: string) {
    return this.http.get<{ items: RequestEvent[] }>(`/api/v1/requests/${id}/history`, { withCredentials: true });
  }
  conversations(id: string) {
    return this.http.get<{ items: ConversationReference[] }>(`/api/v1/requests/${id}/conversations`, { withCredentials: true });
  }
  linkConversation(id: string, body: { accountId: number; displayId: number; version: number }) {
    return this.http.post<ConversationReference>(`/api/v1/requests/${id}/conversations`, body, { withCredentials: true });
  }
  options() {
    return this.http.get<RequestOptions>('/api/v1/requests/options', { withCredentials: true });
  }
  create(body: NewRequest) {
    return this.http.post<RequestDetail>('/api/v1/requests', body, { withCredentials: true });
  }
  assign(id: string, version: number, assignedUserId: string | null) {
    return this.action(id, 'assign', { version, assignedUserId });
  }
  derive(id: string, version: number, departmentId: string, reason: string) {
    return this.action(id, 'derive', { version, departmentId, reason });
  }
  status(id: string, version: number, status: RequestStatus, reason?: string, resolution?: string) {
    return this.action(id, 'status', { version, status, ...(reason ? { reason } : {}), ...(resolution ? { resolution } : {}) });
  }
  priority(id: string, version: number, priority: Priority) {
    return this.action(id, 'priority', { version, priority });
  }
  note(id: string, version: number, text: string) {
    return this.action(id, 'notes', { version, text });
  }
  private action(id: string, name: string, body: object) {
    return this.http.post<RequestDetail>(`/api/v1/requests/${id}/${name}`, body, { withCredentials: true });
  }
}
