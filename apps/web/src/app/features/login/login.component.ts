import { Component, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [MatButtonModule, RouterLink],
  template: `
    <main class="login-page">
      <section class="login-content" aria-labelledby="login-title">
        <div class="form-wrap">
          <p class="eyebrow">Cuenta institucional</p>
          <h2 id="login-title">Ingresar al sistema</h2>
          <p class="help">Usá tu cuenta institucional de Google.</p>
          @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
          @if (google() === null) {
            <p role="status">Verificando el acceso con Google…</p>
          } @else if (google()) {
            <button mat-flat-button type="button" [disabled]="loading()" (click)="ingresar()">
              {{ loading() ? 'Redirigiendo…' : 'Ingresar con Google' }}
            </button>
            <p class="assistance">Si no podés ingresar, comunicate con el equipo administrador.</p>
          } @else {
            <p role="alert" class="error">El ingreso con Google no está configurado en este entorno.</p>
            <a mat-button routerLink="/login/local">Acceso local de contingencia</a>
          }
        </div>
      </section>
    </main>
  `,
  styles: [`
    :host { display:block; min-height:100vh; background:#f3f7f9; }
    .login-page { display:flex; align-items:center; justify-content:center; min-height:100vh; padding:52px 32px; }
    .form-wrap { width:min(100%,440px); background:#fff; border:1px solid #d7e2e7; padding:clamp(24px,4vw,40px); }
    .eyebrow { color:#3892a0; font-weight:700; letter-spacing:.14em; font-size:.72rem; text-transform:uppercase; }
    h2 { font:normal clamp(2.2rem,4vw,3.3rem)/1.12 Georgia,serif; color:#163a50; margin:10px 0; letter-spacing:-.04em; }
    .help { color:#536775; line-height:1.6; margin-bottom:28px; }
    button[type=button] { min-height:52px; width:100%; font-weight:700; }
    .assistance { color:#627784; font-size:.86rem; line-height:1.6; margin-top:28px; }
    .error { color:#a12740; padding:12px 14px; border-left:3px solid #a12740; background:#fff2f2; }
    a { margin-top:14px; }
  `],
})
export class LoginComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  readonly google = signal<boolean | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');

  ngOnInit(): void {
    if (this.route.snapshot.queryParamMap.get('error') === 'oauth') {
      this.error.set('No pudimos completar el ingreso con Google. Intentá nuevamente.');
    }
    this.auth.providers().subscribe({
      next: ({ google }) => this.google.set(google),
      error: () => this.google.set(false),
    });
  }

  ingresar(): void {
    if (!this.google() || this.loading()) return;
    this.loading.set(true);
    this.auth.loginWithGoogle();
  }
}
