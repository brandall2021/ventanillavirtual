import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { RequestFilters, RequestOptions, RequestService, RequestStatus, RequestSummary } from './request.service';

@Component({
  selector: 'app-requests-list',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, RouterLink],
  template: `
    <section class="inbox">
      <p class="eyebrow">Atención · Solicitudes</p>
      <div class="heading"><div><h1>Bandeja</h1><p class="intro">Seguimiento de gestiones por área responsable.</p></div>
        <a mat-flat-button routerLink="/solicitudes/nueva">Nueva solicitud</a></div>
      <div class="workspace">
        <aside class="filters" aria-label="Filtros de bandeja">
          <h2>Filtrar</h2>
          <mat-form-field appearance="outline"><mat-label>Número</mat-label>
            <input matInput [formControl]="number" (input)="buscarNumero(number.value)" maxlength="32"></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Estado</mat-label>
            <mat-select [formControl]="status" (selectionChange)="filtrar()">
              <mat-option value="">Todos</mat-option>
              @for (value of statuses; track value) { <mat-option [value]="value">{{ value.replaceAll('_',' ') }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Área</mat-label>
            <mat-select [formControl]="departmentId" (selectionChange)="filtrar()">
              <mat-option value="">Todas las áreas permitidas</mat-option>
              @for (area of options()?.departments ?? []; track area.id) { <mat-option [value]="area.id">{{ area.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Categoría</mat-label>
            <mat-select [formControl]="categoryId" (selectionChange)="filtrar()">
              <mat-option value="">Todas</mat-option>
              @for (category of options()?.categories ?? []; track category.id) { <mat-option [value]="category.id">{{ category.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Operador</mat-label>
            <mat-select [formControl]="assignedUserId" (selectionChange)="filtrar()">
              <mat-option value="">Todos</mat-option>
              @for (operator of options()?.operators ?? []; track operator.id) { <mat-option [value]="operator.id">{{ operator.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Canal</mat-label>
            <mat-select [formControl]="channel" (selectionChange)="filtrar()">
              <mat-option value="">Todos</mat-option>
              @for (value of channels; track value) { <mat-option [value]="value">{{ value }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Prioridad</mat-label>
            <mat-select [formControl]="priority" (selectionChange)="filtrar()">
              <mat-option value="">Todas</mat-option>
              @for (value of priorities; track value) { <mat-option [value]="value">{{ value }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <label for="from">Desde (Tucumán)</label><input id="from" type="date" [formControl]="from" (change)="filtrar()">
          <label for="to">Hasta (Tucumán)</label><input id="to" type="date" [formControl]="to" (change)="filtrar()">
          <label class="check"><input type="checkbox" [formControl]="unassigned" (change)="filtrar()"> Sin asignar</label>
          @if (filterError()) { <p role="alert" class="error">{{ filterError() }}</p> }
          @if (optionsError()) { <p role="alert" class="error">{{ optionsError() }} <button mat-button (click)="cargarOpciones()">Reintentar</button></p> }
        </aside>
        <div class="results">
          @if (loading()) { <p role="status">Cargando solicitudes…</p> }
          @if (error()) { <p role="alert" class="error">{{ error() }} <button mat-button type="button" (click)="cargar()">Reintentar</button></p> }
          @if (!loading() && !error() && items().length === 0) { <p class="empty">No hay solicitudes para mostrar con estos filtros.</p> }
          <ol class="records">
            @for (item of items(); track item.id) {
              <li><a [routerLink]="['/solicitudes', item.id]">
                <span class="number">{{ item.number }}</span>
                <strong>{{ item.title }}</strong>
                <span class="meta">{{ item.status.replaceAll('_',' ') }} · {{ item.priority }} · {{ fecha(item.createdAt) }}</span>
              </a></li>
            }
          </ol>
          <nav class="pager" aria-label="Páginas de solicitudes">
            <span>{{ total() }} solicitudes</span>
            <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1 || loading()">Anterior</button>
            <span>{{ page() }}</span>
            <button mat-button type="button" (click)="pagina(1)" [disabled]="page() * 20 >= total() || loading()">Siguiente</button>
          </nav>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .inbox{color:#163a50}.eyebrow,.number{font-size:.74rem;letter-spacing:.12em;text-transform:uppercase;color:#257b86;font-weight:700}
    h1{font:normal clamp(2.8rem,5vw,4rem) Georgia,serif;letter-spacing:-.05em;margin:8px 0}h2{font:normal 1.5rem Georgia,serif;margin:0 0 18px}
    .heading,.pager{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}.intro{color:#607785}
    .workspace{display:grid;grid-template-columns:260px minmax(0,1fr);gap:24px;margin-top:32px}
    .filters,.results{background:white;border:1px solid #d7e2e7;padding:clamp(18px,3vw,28px);min-width:0}
    .filters{display:flex;flex-direction:column;gap:4px}.filters mat-form-field{width:100%}
    label{font-size:.82rem;color:#536775}input[type=date]{padding:10px;border:1px solid #9bb4bd;margin-bottom:12px}
    .check{display:flex;align-items:center;gap:8px}.records{list-style:none;padding:0;margin:0}
    .records a{display:grid;gap:8px;color:inherit;text-decoration:none;border-top:1px solid #d7e2e7;padding:20px 4px}
    .records strong{font:normal 1.35rem Georgia,serif}.records .meta{color:#536775;font-size:.82rem}
    .records a:hover{background:#f3f7f9}.pager{border-top:1px solid #d7e2e7;padding-top:14px}
    .error{color:#a12740}.empty{padding:36px 4px;color:#607785}:focus-visible{outline:3px solid #3892a0;outline-offset:3px}
    @media(max-width:760px){.workspace{grid-template-columns:1fr}}
  `],
})
export class RequestsListComponent implements OnInit {
  private readonly api = inject(RequestService);
  readonly statuses: RequestStatus[] = ['RECIBIDA','PENDIENTE','EN_PROCESO','ESPERANDO_ESTUDIANTE','DERIVADA','RESUELTA','CERRADA','REABIERTA'];
  readonly priorities = ['BAJA','NORMAL','ALTA','URGENTE'];
  readonly channels = ['PRESENCIAL','TELEFONO','EMAIL','WEB'];
  readonly items = signal<RequestSummary[]>([]);
  readonly options = signal<RequestOptions | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly optionsError = signal('');
  readonly filterError = signal('');
  readonly total = signal(0);
  readonly page = signal(1);
  readonly number = new FormControl('', { nonNullable: true });
  readonly status = new FormControl('', { nonNullable: true });
  readonly departmentId = new FormControl('', { nonNullable: true });
  readonly categoryId = new FormControl('', { nonNullable: true });
  readonly assignedUserId = new FormControl('', { nonNullable: true });
  readonly channel = new FormControl('', { nonNullable: true });
  readonly priority = new FormControl('', { nonNullable: true });
  readonly from = new FormControl('', { nonNullable: true });
  readonly to = new FormControl('', { nonNullable: true });
  readonly unassigned = new FormControl(false, { nonNullable: true });
  private listRequest = 0;

  ngOnInit(): void { this.cargar(); this.cargarOpciones(); }
  cargarOpciones(): void {
    this.optionsError.set('');
    this.api.options().subscribe({
      next: (value) => this.options.set(value),
      error: () => this.optionsError.set('No se pudieron cargar los filtros.'),
    });
  }
  buscarNumero(value: string): void { this.number.setValue(value); this.filtrar(); }
  filtrar(): void { this.page.set(1); this.cargar(); }
  pagina(delta: number): void { this.page.update((n) => Math.max(1,n+delta)); this.cargar(); }
  fecha(iso: string): string {
    return new Intl.DateTimeFormat('es-AR', { dateStyle:'medium', timeStyle:'short', timeZone:'America/Argentina/Tucuman' }).format(new Date(iso));
  }
  cargar(): void {
    const marker = ++this.listRequest;
    const from = this.from.value ? new Date(`${this.from.value}T00:00:00-03:00`).toISOString() : undefined;
    const to = this.to.value ? new Date(`${this.to.value}T23:59:59.999-03:00`).toISOString() : undefined;
    if (from && to && Date.parse(from) > Date.parse(to)) {
      this.items.set([]); this.total.set(0); this.loading.set(false); this.error.set('');
      this.filterError.set('La fecha inicial debe ser anterior a la final.'); return;
    }
    this.filterError.set('');
    this.loading.set(true); this.error.set('');
    const filters: RequestFilters = {
      number: this.number.value || undefined, status: this.status.value as RequestStatus | '',
      departmentId: this.departmentId.value || undefined, categoryId: this.categoryId.value || undefined,
      assignedUserId: this.assignedUserId.value || undefined, channel: this.channel.value as RequestFilters['channel'],
      priority: this.priority.value as RequestFilters['priority'], from, to,
      unassigned: this.unassigned.value ? true : undefined,
    };
    this.api.list(this.page(),20,filters).subscribe({
      next: (response) => {
        if (marker !== this.listRequest) return;
        this.items.set(response.items); this.total.set(response.total); this.loading.set(false);
      },
      error: () => {
        if (marker !== this.listRequest) return;
        this.error.set('No se pudieron cargar las solicitudes.'); this.loading.set(false);
      },
    });
  }
}
