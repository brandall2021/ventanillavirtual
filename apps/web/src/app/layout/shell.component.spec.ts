import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { ShellComponent } from './shell.component';

describe('panel de sesión', () => {
  it('permite salir revocando la cookie en el servidor', () => {
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
    const logout = (fixture.nativeElement as HTMLElement).querySelector('button[aria-label="Cerrar sesión"]') as HTMLButtonElement;
    expect(logout).toBeTruthy();
    logout.click();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne('/api/v1/auth/logout');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.method).toBe('POST');
    req.flush({ status: 'ok' });
    http.verify();
  });
});
