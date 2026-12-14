import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-local-login',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <main class="login-page">
      <aside class="identity" aria-label="Ventanilla Virtual FACE UNT">
        <div class="identity-top"><span class="mark" aria-hidden="true">V<span>·</span>V</span><span>FACE / UNT</span></div>
        <div class="identity-message">
          <p class="eyebrow">Gestión institucional</p>
          <h1>Ventanilla<br />Virtual<span class="dot">.</span></h1>
          <p>Un espacio de trabajo para la atención administrativa.</p>
        </div>
        <p class="identity-bottom">Acceso para personal autorizado</p>
      </aside>
      <section class="login-content" aria-labelledby="login-title">
        <div class="form-wrap">
          <p class="eyebrow">Cuenta institucional</p>
          <h2 id="login-title">Ingresar al sistema</h2>
          <p class="help">Acceso de contingencia para el SUPERADMIN. Si tu cuenta es institucional, volvé a /login e ingresá con Google.</p>
          <form [formGroup]="form" (ngSubmit)="ingresar()">
            <mat-form-field appearance="outline">
              <mat-label>Correo electrónico</mat-label>
              <input matInput type="email" autocomplete="username" formControlName="email" />
              @if (form.controls.email.touched && form.controls.email.invalid) {
                <mat-error>Ingresá un correo válido</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Contraseña</mat-label>
              <input matInput type="password" autocomplete="current-password" formControlName="password" />
              @if (form.controls.password.touched && form.controls.password.invalid) {
                <mat-error>Ingresá la contraseña</mat-error>
              }
            </mat-form-field>
            @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
            <button mat-flat-button type="submit" [disabled]="form.invalid || loading()">
              {{ loading() ? 'Ingresando…' : 'Ingresar' }}
            </button>
          </form>
          <p class="assistance">Si no tenés acceso, comunicate con el equipo administrador.</p>
        </div>
      </section>
    </main>
  `,
  styles: [`
    :host { display:block; min-height:100vh; }
    .login-page { display:grid; grid-template-columns:minmax(290px,44%) 1fr; min-height:100vh; }
    .identity { color:#f5f9fa; background:#163a50; display:flex; flex-direction:column; justify-content:space-between;
      padding:clamp(28px,5vw,76px); border-left:12px solid #3892a0; }
    .identity-top { display:flex; align-items:center; justify-content:space-between; letter-spacing:.15em; font-size:.74rem; font-weight:700; }
    .mark { font-family:Georgia,serif; font-size:1.8rem; letter-spacing:-.1em; }
    .mark span, .dot { color:#77d0d0; }
    .identity-message h1 { font:normal clamp(3.3rem,6vw,6.8rem)/.95 Georgia,serif; letter-spacing:-.065em; margin:18px 0 24px; }
    .identity-message p:last-child { max-width:28ch; font-size:1.12rem; line-height:1.6; color:#d5e5e9; }
    .identity-bottom { font-size:.78rem; opacity:.8; }
    .eyebrow { color:#3892a0; font-weight:700; letter-spacing:.14em; font-size:.72rem; text-transform:uppercase; }
    .identity .eyebrow { color:#77d0d0; }
    .login-content { display:flex; align-items:center; justify-content:center; padding:52px 32px; background:#f3f7f9; }
    .form-wrap { width:min(100%,440px); }
    h2 { font:normal clamp(2.2rem,4vw,3.3rem)/1.12 Georgia,serif; color:#163a50; margin:10px 0; letter-spacing:-.04em; }
    .help { color:#536775; line-height:1.6; margin-bottom:34px; }
    form { display:grid; gap:12px; }
    mat-form-field { width:100%; }
    button[type=submit] { min-height:52px; font-weight:700; }
    .assistance { color:#627784; font-size:.86rem; line-height:1.6; margin-top:34px; }
    .error { color:#a12740; padding:12px 14px; border-left:3px solid #a12740; background:#fff2f2; }
    @media(max-width:760px) {
      .login-page { grid-template-columns:1fr; }
      .identity { min-height:230px; border-left:0; border-top:7px solid #3892a0; }
      .identity-message h1 { font-size:3rem; margin:12px 0; }
      .identity-message p:last-child,.identity-bottom { display:none; }
      .login-content { align-items:flex-start; padding:48px 24px; }
    }
  `],
})
export class LocalLoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  readonly loading = signal(false);
  readonly error = signal('');

  ingresar(): void {
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.auth.login(this.form.controls.email.value, this.form.controls.password.value).subscribe({
      next: () => { this.loading.set(false); void this.router.navigateByUrl('/'); },
      error: () => { this.loading.set(false); this.error.set('No pudimos iniciar sesión. Verificá tus credenciales e intentá nuevamente.'); },
    });
  }
}
