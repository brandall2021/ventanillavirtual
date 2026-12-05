import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { Observable } from 'rxjs';
import { adminGuard } from './admin.guard';

describe('acceso a administración', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('verifica rol en servidor y redirige a quien no tiene permiso', () => {
    let result: boolean | UrlTree | undefined;
    const guard = TestBed.runInInjectionContext(() => adminGuard());
    (guard as Observable<boolean | UrlTree>).subscribe((value) => { result = value; });
    TestBed.inject(HttpTestingController).expectOne('/api/v1/auth/me').flush({
      id: 'a', email: 'operador@example.invalid', roles: ['OPERADOR'],
    });
    expect(result instanceof UrlTree).toBe(true);
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/');
  });
});
