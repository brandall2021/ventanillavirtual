import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { LocalLoginComponent } from './local-login.component';

describe('inicio de sesión local de contingencia', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LocalLoginComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  });

  it('no envía datos incompletos y permite ingresar con credenciales válidas', () => {
    const fixture = TestBed.createComponent(LocalLoginComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const submit = element.querySelector('button[type=submit]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const email = element.querySelector('input[type=email]') as HTMLInputElement;
    const password = element.querySelector('input[type=password]') as HTMLInputElement;
    email.value = 'operador@example.invalid';
    email.dispatchEvent(new Event('input'));
    password.value = 'contraseña válida';
    password.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(submit.disabled).toBe(false);
    submit.click();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne('/api/v1/auth/login');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.body).toEqual({ email: 'operador@example.invalid', password: 'contraseña válida' });
    req.flush({ id: '3cbd3b58-4114-4e65-9133-f1e8fba84707', email: 'operador@example.invalid' });
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/');
    http.verify();
  });
});
