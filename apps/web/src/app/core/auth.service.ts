import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';

export interface SessionUser { id: string; email: string; roles?: ('SUPERADMIN' | 'ADMIN_FACE' | 'RESPONSABLE_AREA' | 'OPERADOR')[] }

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  readonly currentUser = signal<SessionUser | null>(null);

  login(email: string, password: string): Observable<SessionUser> {
    return this.http.post<SessionUser>('/api/v1/auth/login', { email, password }, { withCredentials: true })
      .pipe(tap((user) => this.currentUser.set(user)));
  }

  providers(): Observable<{ google: boolean }> {
    return this.http.get<{ google: boolean }>('/api/v1/auth/providers');
  }

  loginWithGoogle(): void {
    window.location.assign('/api/v1/auth/google/start');
  }

  me(): Observable<SessionUser> {
    return this.http.get<SessionUser>('/api/v1/auth/me', { withCredentials: true })
      .pipe(tap((user) => this.currentUser.set(user)));
  }

  logout(): Observable<{ status: string }> {
    return this.http.post<{ status: string }>('/api/v1/auth/logout', {}, { withCredentials: true })
      .pipe(tap(() => this.currentUser.set(null)));
  }
}
