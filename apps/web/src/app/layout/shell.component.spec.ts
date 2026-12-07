import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { ShellComponent } from './shell.component';
import { AuthService } from '../core/auth.service';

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

  it('solo enseña navegación administrativa a roles con permiso', () => {
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const auth = TestBed.inject(AuthService);
    const fixture = TestBed.createComponent(ShellComponent);
    auth.currentUser.set({ id: 'a', email: 'operador@example.invalid', roles: ['OPERADOR'] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Administrar usuarios');
    auth.currentUser.set({ id: 'b', email: 'admin@example.invalid', roles: ['ADMIN_FACE'] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Administrar usuarios');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Administrar áreas');
  });

  it('ofrece bandeja y alta a operadores sin mostrar administración', () => {
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    TestBed.inject(AuthService).currentUser.set({
      id: 'operador', email: 'operador@example.invalid', roles: ['OPERADOR'],
    });
    const fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a'))
      .map((link) => link.getAttribute('href'));
    expect(links).toContain('/solicitudes');
    expect(links).toContain('/solicitudes/nueva');
    expect(links).not.toContain('/administracion/usuarios');
    expect(links).not.toContain('/indicadores');
    expect(links).toContain('/conocimiento');
    expect(links).not.toContain('/administracion/faq');
  });
  it('ofrece indicadores solo a administradores y responsables', () => {
    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const auth = TestBed.inject(AuthService);
    const fixture = TestBed.createComponent(ShellComponent);
    auth.currentUser.set({ id: 'r', email: 'r@example.invalid', roles: ['RESPONSABLE_AREA'] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('a[href="/indicadores"]')).not.toBeNull();
    auth.currentUser.set({ id: 'o', email: 'o@example.invalid', roles: ['OPERADOR'] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('a[href="/indicadores"]')).toBeNull();
    auth.currentUser.set({ id: 'a', email: 'a@example.invalid', roles: ['ADMIN_FACE'] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('a[href="/administracion/faq"]')).not.toBeNull();
  });
});
