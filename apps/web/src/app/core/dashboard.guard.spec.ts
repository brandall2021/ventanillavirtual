import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { dashboardGuard } from './dashboard.guard';

describe('ruta de indicadores', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));
  it('redirecciona al operador y admite responsable sin reemplazar ACL de API', async () => {
    const http = TestBed.inject(HttpTestingController);
    const operator = firstValueFrom(TestBed.runInInjectionContext(dashboardGuard));
    http.expectOne('/api/v1/auth/me').flush({ id: 'o', email: 'o@example.invalid', roles: ['OPERADOR'] });
    expect(TestBed.inject(Router).serializeUrl(await operator as UrlTree)).toBe('/');
    const responsible = firstValueFrom(TestBed.runInInjectionContext(dashboardGuard));
    http.expectOne('/api/v1/auth/me').flush({ id: 'r', email: 'r@example.invalid', roles: ['RESPONSABLE_AREA'] });
    expect(await responsible).toBe(true);
    http.verify();
  });
});
