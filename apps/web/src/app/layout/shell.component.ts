import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [MatButtonModule, RouterLink, RouterOutlet],
  template: `
    <div class="shell">
      <header class="topbar">
        <a class="brand" routerLink="/"><span class="brand-mark" aria-hidden="true">V·V</span><span>Ventanilla Virtual <small>FACE · UNT</small></span></a>
        <button mat-button type="button" aria-label="Cerrar sesión" (click)="salir()" [disabled]="loading()">Cerrar sesión</button>
      </header>
      @if (puedeVerSolicitudes()) {
        <nav class="requests-nav" aria-label="Solicitudes">
          <a mat-button routerLink="/solicitudes">Bandeja de solicitudes</a>
          <a mat-button routerLink="/solicitudes/nueva">Nueva solicitud</a>
        </nav>
      }
      @if (puedeVerIndicadores()) {
        <nav class="dashboard-nav" aria-label="Indicadores">
          <a mat-button routerLink="/indicadores">Indicadores de gestión</a>
        </nav>
      }
      <nav class="knowledge-nav" aria-label="Conocimiento interno">
        <a mat-button routerLink="/conocimiento">Respuestas frecuentes</a>
      </nav>
      @if (esAdmin()) {
        <nav class="admin-nav" aria-label="Administración">
          <a mat-button routerLink="/administracion/usuarios">Administrar usuarios</a>
          <a mat-button routerLink="/administracion/areas">Administrar áreas</a>
          <a mat-button routerLink="/administracion/equipos">Administrar equipos</a>
          <a mat-button routerLink="/administracion/categorias">Administrar categorías</a>
          <a mat-button routerLink="/administracion/faq">Administrar FAQ</a>
        </nav>
      }
      <main id="contenido">
        @if (router.url === '/') {
          <p class="eyebrow">Espacio de trabajo</p>
          <h1>Mi sesión</h1>
          @if (auth.currentUser(); as user) {
            <section class="session" aria-label="Sesión actual">
              <span class="status" aria-hidden="true"></span>
              <div><p class="label">Sesión activa</p><p class="email">{{ user.email }}</p></div>
            </section>
          } @else {
            <p>Verificando sesión…</p>
          }
          <p class="footnote">Usá la bandeja para consultar las solicitudes de las áreas a las que tenés acceso.</p>
        }
        @if (error()) { <p role="alert" class="error">No se pudo cerrar la sesión. Intentá nuevamente.</p> }
        <router-outlet />
      </main>
    </div>
  `,
  styles: [`
    :host { display:block; min-height:100vh; }
    .shell { min-height:100vh; background:#f3f7f9; color:#163a50; }
    .topbar { background:#fff; border-top:6px solid #3892a0; border-bottom:1px solid #d7e2e7;
      min-height:88px; display:flex; align-items:center; justify-content:space-between; gap:18px; padding:12px clamp(24px,5vw,80px); }
    .brand { display:flex; align-items:center; gap:18px; font:normal 1.25rem Georgia,serif; color:inherit; text-decoration:none; }
    .brand small { display:block; font:700 .65rem Arial,sans-serif; letter-spacing:.14em; margin-top:5px; }
    .brand-mark { display:grid; place-items:center; width:40px; height:40px; background:#163a50; color:#fff; font-size:1rem; }
    .admin-nav,.requests-nav,.dashboard-nav,.knowledge-nav { padding:12px clamp(24px,5vw,80px); background:#e8f2f4; display:flex; gap:12px; flex-wrap:wrap; }
    .requests-nav{background:#163a50}.requests-nav a{color:#fff}
    main { max-width:1160px; margin:0 auto; padding:clamp(44px,8vw,90px) 24px; }
    .eyebrow, .label { text-transform:uppercase; color:#257b86; font-weight:700; letter-spacing:.12em; font-size:.72rem; }
    h1 { font:normal clamp(2.8rem,5vw,4.8rem) Georgia,serif; letter-spacing:-.05em; margin:12px 0 54px; }
    .session { display:flex; align-items:center; gap:18px; padding:28px; border:1px solid #d7e2e7;
      border-left:5px solid #3892a0; background:#fff; }
    .session p { margin:0; } .session .email { font-size:1.12rem; margin-top:8px; overflow-wrap:anywhere; }
    .status { width:11px; height:11px; border-radius:50%; background:#258e79; flex:none; }
    .footnote { margin-top:28px; color:#607785; max-width:55ch; line-height:1.6; }
    .error { color:#a12740; } a:focus-visible { outline:3px solid #3892a0; outline-offset:3px; }
    @media(max-width:500px) { .brand { font-size:1rem; } .brand-mark { display:none; } }
  `],
})
export class ShellComponent {
  readonly auth = inject(AuthService);
  readonly router = inject(Router);
  readonly error = signal(false);
  readonly loading = signal(false);
  esAdmin(): boolean {
    return this.auth.currentUser()?.roles?.some((role) => role === 'SUPERADMIN' || role === 'ADMIN_FACE') ?? false;
  }
  puedeVerSolicitudes(): boolean {
    return this.auth.currentUser()?.roles?.some((role) =>
      ['SUPERADMIN','ADMIN_FACE','RESPONSABLE_AREA','OPERADOR'].includes(role)) ?? false;
  }
  puedeVerIndicadores(): boolean {
    return this.auth.currentUser()?.roles?.some((role) =>
      ['SUPERADMIN','ADMIN_FACE','RESPONSABLE_AREA'].includes(role)) ?? false;
  }

  salir(): void {
    this.loading.set(true);
    this.auth.logout().subscribe({
      next: () => { this.loading.set(false); void this.router.navigateByUrl('/login'); },
      error: () => { this.loading.set(false); this.error.set(true); },
    });
  }
}
