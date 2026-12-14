import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { LoginComponent } from './login.component';

describe('ingreso con Google', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
  });

  it('muestra el botón cuando Google está configurado y navega al inicio OAuth', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/auth/providers').flush({ google: true });
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toContain('Google');
    const spy = vi.spyOn(TestBed.inject(AuthService), 'loginWithGoogle').mockImplementation(() => undefined);
    button.click();
    expect(spy).toHaveBeenCalled();
    http.verify();
  });

  it('sin Google configurado avisa y ofrece el acceso local de contingencia', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/auth/providers').flush({ google: false });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('no está configurado');
    expect(element.querySelector('a[href="/login/local"]')).not.toBeNull();
    http.verify();
  });
});
