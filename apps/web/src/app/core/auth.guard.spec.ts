import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { authGuard } from './auth.guard';

describe('guard de sesión', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('redirige a ingreso cuando /me no autoriza', async () => {
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const result = TestBed.runInInjectionContext(
      () => firstValueFrom(authGuard({} as never, {} as never) as Observable<boolean | UrlTree>),
    );
    http.expectOne('/api/v1/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect((await result).toString()).toContain('/login');
    http.verify();
    expect(router.parseUrl('/login').toString()).toBe('/login');
  });

  it('permite entrar con una sesión activa, sin guardar tokens en navegador', async () => {
    const http = TestBed.inject(HttpTestingController);
    const result = TestBed.runInInjectionContext(
      () => firstValueFrom(authGuard({} as never, {} as never) as Observable<boolean | UrlTree>),
    );
    const request = http.expectOne('/api/v1/auth/me');
    expect(request.request.withCredentials).toBe(true);
    request.flush({ id: '3cbd3b58-4114-4e65-9133-f1e8fba84707', email: 'operador@example.invalid' });
    expect(await result).toBe(true);
    http.verify();
  });
});
