import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';
import { FaqService, PublishedFaq } from './faq.service';

@Component({
  selector: 'app-faq-published',
  standalone: true,
  imports: [MatButtonModule],
  template: `
    <section class="knowledge" aria-labelledby="knowledge-title">
      <p class="eyebrow">Conocimiento · Uso interno</p>
      <h1 id="knowledge-title">Respuestas verificadas</h1>
      <p class="intro">Consultá solo respuestas publicadas y dentro de su vigencia. No reemplazan la revisión de cada trámite.</p>
      <label for="faq-search">Buscar pregunta o categoría</label>
      <input id="faq-search" type="search" [value]="query()" (input)="buscar($any($event.target).value)" />
      @if (loading()) { <p role="status">Cargando respuestas…</p> }
      @if (error()) { <p role="alert">{{ error() }} <button mat-button type="button" (click)="cargar()">Reintentar</button></p> }
      @if (!loading() && !error() && !items().length) { <p class="empty">No hay respuestas publicadas para mostrar.</p> }
      <ul>
        @for (item of items(); track item.id) {
          <li><small>{{ item.category }}</small><h2>{{ item.question }}</h2><p class="answer">{{ item.answer }}</p></li>
        }
      </ul>
      <nav aria-label="Páginas FAQ" class="paging">
        <span>{{ total() }} respuestas</span>
        <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1 || loading()">Anterior</button>
        <span>{{ page() }}</span>
        <button mat-button type="button" (click)="pagina(1)" [disabled]="page()*20 >= total() || loading()">Siguiente</button>
      </nav>
    </section>
  `,
  styles: [`
    :host{display:block;color:#163a50}.knowledge{max-width:880px}.eyebrow,small{font:700 .72rem Arial,sans-serif;letter-spacing:.13em;text-transform:uppercase;color:#257b86}
    h1{font:normal clamp(2.5rem,5vw,4rem) Georgia,serif;letter-spacing:-.04em;margin:10px 0}
    .intro{line-height:1.6;color:#536775;margin:0 0 30px;max-width:65ch}
    label{display:block;font-weight:700;margin-bottom:8px}input{width:100%;box-sizing:border-box;border:1px solid #9bb4bd;padding:13px;font:inherit;min-height:48px}
    ul{padding:0;list-style:none;margin:25px 0}li{border-left:4px solid #3892a0;border-top:1px solid #d7e2e7;background:#fff;padding:24px;margin:14px 0}
    h2{font:normal 1.5rem Georgia,serif;margin:10px 0}.answer{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;margin:0}
    .paging{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.empty{padding:30px;background:#fff;color:#536775}
    [role=alert]{color:#a12740;background:#fff2f2;padding:16px}:focus-visible{outline:3px solid #3892a0;outline-offset:3px}
  `],
})
export class FaqPublishedComponent implements OnInit, OnDestroy {
  private readonly faq = inject(FaqService);
  private readonly router = inject(Router);
  readonly items = signal<PublishedFaq[]>([]);
  readonly page = signal(1);
  readonly query = signal('');
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly error = signal('');
  private marker = 0;
  ngOnInit(): void { this.cargar(); }
  ngOnDestroy(): void { this.marker++; this.items.set([]); }
  buscar(q: string): void { this.query.set(q); this.page.set(1); this.cargar(); }
  pagina(delta: number): void { this.page.update((n) => Math.max(1, n + delta)); this.cargar(); }
  cargar(): void {
    const id = ++this.marker;
    this.items.set([]); this.loading.set(true); this.error.set('');
    this.faq.published(this.page(), this.query()).subscribe({
      next: (data) => {
        if (id !== this.marker) return;
        this.items.set(data.items); this.total.set(data.total); this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        if (id !== this.marker) return;
        this.loading.set(false); this.items.set([]);
        this.error.set('No se pudieron cargar las respuestas. Intentá nuevamente.');
        if (err.status === 401) void this.router.navigate(['/login']);
      },
    });
  }
}
