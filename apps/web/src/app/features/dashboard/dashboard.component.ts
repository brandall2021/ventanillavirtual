import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { DashboardApi, DashboardFilters, DashboardOptions, DashboardReport } from './dashboard.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  template: `
    <section class="dashboard">
      <p class="eyebrow">Gestión · FACE</p>
      <div class="heading"><div><h1>Indicadores</h1><p>Cifras de las solicitudes visibles para tu área.</p></div>
        <button mat-stroked-button type="button" (click)="exportar()" [disabled]="exporting() || !!filterError()">
          {{ exporting() ? 'Preparando CSV…' : 'Descargar CSV agregado' }}
        </button></div>
      <div class="workspace">
        <aside class="filters" aria-label="Filtros de indicadores">
          <h2>Período y alcance</h2>
          <p>Sin fechas: últimos 30 días. Máximo 366 días.</p>
          <label for="desde">Desde (Tucumán)</label>
          <input id="desde" type="date" [formControl]="from" (change)="cargar()">
          <label for="hasta">Hasta inclusive (Tucumán)</label>
          <input id="hasta" type="date" [formControl]="to" (change)="cargar()">
          <mat-form-field appearance="outline"><mat-label>Área</mat-label>
            <mat-select [formControl]="departmentId" (selectionChange)="cargar()">
              <mat-option value="">Todas las áreas permitidas</mat-option>
              @for (area of options()?.departments ?? []; track area.id) {
                <mat-option [value]="area.id">{{ area.name }}</mat-option>
              }
            </mat-select></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Categoría</mat-label>
            <mat-select [formControl]="categoryId" (selectionChange)="cargar()">
              <mat-option value="">Todas</mat-option>
              @for (category of options()?.categories ?? []; track category.id) {
                <mat-option [value]="category.id">{{ category.name }}</mat-option>
              }
            </mat-select></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Canal</mat-label>
            <mat-select [formControl]="channel" (selectionChange)="cargar()">
              <mat-option value="">Todos</mat-option>
              @for (value of options()?.channels ?? []; track value) { <mat-option [value]="value">{{ value }}</mat-option> }
            </mat-select></mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Operador asignado</mat-label>
            <mat-select [formControl]="assignedUserId" (selectionChange)="cargar()">
              <mat-option value="">Todos</mat-option>
              @for (operator of options()?.operators ?? []; track operator.id) {
                <mat-option [value]="operator.id">{{ operator.id }}</mat-option>
              }
            </mat-select></mat-form-field>
          @if (optionsError()) { <p role="alert">{{ optionsError() }} <button mat-button type="button" (click)="cargarOpciones()">Reintentar</button></p> }
        </aside>
        <div class="results">
          @if (filterError()) { <p role="alert" class="error">{{ filterError() }}</p> }
          @if (loading()) { <p role="status">Calculando indicadores…</p> }
          @if (error()) { <p role="alert" class="error">{{ error() }}
            <button mat-button type="button" (click)="cargar()">Reintentar</button></p> }
          @if (exportError()) { <p role="alert" class="error">{{ exportError() }}</p> }
          @if (data(); as report) {
            <p class="stamp">Última actualización: {{ fecha(report.generatedAt) }} · Período desde
              {{ fecha(report.period.from) }} hasta {{ fecha(report.period.to) }} (fin excluido)</p>
            <h2>Cohorte y eventos del período</h2>
            <div class="metrics" aria-label="Resultados del período">
              <div class="metric"><span>Recibidas</span><strong>{{ report.received }}</strong></div>
              <div class="metric"><span>Resueltas (eventos)</span><strong>{{ report.resolved }}</strong></div>
              <div class="metric"><span>Solicitudes resueltas</span><strong>{{ report.distinctResolvedRequests }}</strong></div>
              <div class="metric"><span>Reaperturas (eventos)</span><strong>{{ report.reopened }}</strong></div>
            </div>
            <p>Tiempo de resolución: promedio {{ horas(report.resolutionHours.mean) }},
              mediana {{ horas(report.resolutionHours.median) }} ({{ report.resolutionHours.sampleSize }} eventos).</p>
            <p>Tasa de reapertura: {{ report.reopenRate === null ? 'no disponible' : porcentaje(report.reopenRate) }}.</p>
            <h2>Situación actual <small>independiente del período</small></h2>
            <div class="metrics" aria-label="Situación actual">
              <div class="metric"><span>Pendientes</span><strong>{{ report.pendingNow }}</strong></div>
              <div class="metric"><span>En proceso</span><strong>{{ report.inProgressNow }}</strong></div>
              <div class="metric"><span>Sin asignar</span><strong>{{ report.unassignedNow }}</strong></div>
              <div class="metric"><span>Asignadas</span><strong>{{ report.operatorLoad.assignedNow }}</strong></div>
            </div>
            <div class="unknown"><p>Primera respuesta: no disponible · {{ report.firstResponseHours.reason }}</p>
              <p>SLA: no disponible · {{ report.overdue.reason }}</p></div>
            <div class="breakdown">
              <section><h3>Tendencia de recibidas</h3><ul>
                @for (day of report.trend; track day.day) { <li>{{ day.day }}: {{ day.count }}</li> }
              </ul></section>
              <section><h3>Por canal</h3><ul>
                @for (item of report.byChannel; track item.channel) { <li>{{ item.channel }}: {{ item.count }}</li> }
              </ul></section>
              <section><h3>Por categoría</h3><ul>
                @for (item of report.byCategory; track item.categoryId) { <li>{{ item.categoryName }}: {{ item.count }}</li> }
              </ul></section>
              <section><h3>Por área actual</h3><ul>
                @for (item of report.byDepartment; track item.departmentId) { <li>{{ item.departmentName }}: {{ item.count }}</li> }
              </ul></section>
            </div>
            <h2>Gestiones abiertas más antiguas</h2>
            @if (!report.oldestOpen.length) { <p>No hay gestiones abiertas en este alcance.</p> }
            <ol class="older">
              @for (item of report.oldestOpen; track item.number) {
                <li><strong>{{ item.number }}</strong> · {{ item.status }} · {{ fecha(item.createdAt) }}
                  · {{ horas(item.ageHours) }} de antigüedad</li>
              }
            </ol>
          } @else if (!loading() && !error() && !filterError()) {
            <p>No hay datos de indicadores todavía. Elegí un período o reintentá.</p>
          }
        </div>
      </div>
    </section>
  `,
  styles: [`
    :host{display:block;color:#163a50}.eyebrow{font-size:.73rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#257b86}
    h1{font:normal clamp(2.8rem,5vw,4rem) Georgia,serif;letter-spacing:-.05em;margin:8px 0}
    h2{font:normal 1.5rem Georgia,serif;margin:30px 0 18px}h2 small{font:normal .75rem Arial,sans-serif;color:#607785}
    h3{font:normal 1.2rem Georgia,serif}.heading{display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap}
    .workspace{display:grid;grid-template-columns:260px minmax(0,1fr);gap:24px;margin-top:34px}
    .filters,.results{background:#fff;border:1px solid #d7e2e7;padding:clamp(18px,3vw,28px);min-width:0}
    .filters{display:flex;flex-direction:column;gap:8px}.filters h2{margin:0}.filters mat-form-field{width:100%}
    .filters p,.stamp{color:#607785;font-size:.83rem;line-height:1.6}.filters label{font-size:.82rem;color:#536775}
    input[type=date]{padding:10px;border:1px solid #9bb4bd;margin-bottom:10px;max-width:100%}
    .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:0;border:1px solid #d7e2e7}
    .metric{display:grid;align-content:space-between;gap:16px;min-height:110px;padding:16px;border-right:1px solid #d7e2e7;border-bottom:1px solid #d7e2e7}
    .metric span{font-size:.8rem}.metric strong{font:normal 2.3rem Georgia,serif;color:#163a50}
    .unknown{margin:26px 0;padding:12px 20px;border-left:4px solid #3892a0;background:#e8f2f4}
    .breakdown{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:20px}
    .breakdown ul{list-style:none;padding:0}.breakdown li,.older li{padding:9px 0;border-top:1px solid #d7e2e7}
    .error{color:#a12740}:focus-visible{outline:3px solid #3892a0;outline-offset:3px}
    @media(max-width:760px){.workspace{grid-template-columns:1fr}}
  `],
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(DashboardApi);
  readonly data = signal<DashboardReport | null>(null);
  readonly options = signal<DashboardOptions | null>(null);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly error = signal('');
  readonly filterError = signal('');
  readonly optionsError = signal('');
  readonly exportError = signal('');
  readonly from = new FormControl('', { nonNullable: true });
  readonly to = new FormControl('', { nonNullable: true });
  readonly departmentId = new FormControl('', { nonNullable: true });
  readonly categoryId = new FormControl('', { nonNullable: true });
  readonly channel = new FormControl('', { nonNullable: true });
  readonly assignedUserId = new FormControl('', { nonNullable: true });
  private latestRequest = 0;
  private latestExport = 0;
  private currentFilters: DashboardFilters = {};

  ngOnInit(): void { this.cargar(); this.cargarOpciones(); }
  cargarOpciones(): void {
    this.optionsError.set('');
    this.api.options().subscribe({
      next: (value) => this.options.set(value),
      error: () => this.optionsError.set('No se pudieron cargar los filtros.'),
    });
  }
  private filters(): DashboardFilters | null {
    const date = (s: string, nextDay: boolean) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
      const parsed = new Date(`${s}T00:00:00-03:00`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10) !== s) return null;
      if (nextDay) parsed.setUTCDate(parsed.getUTCDate()+1);
      return parsed.toISOString();
    };
    const from = this.from.value ? date(this.from.value, false) : undefined;
    const to = this.to.value ? date(this.to.value, true) : undefined;
    if ((this.from.value && !from) || (this.to.value && !to) ||
      (from && to && (Date.parse(to) <= Date.parse(from) || Date.parse(to)-Date.parse(from) > 366*86400000))) {
      this.filterError.set('El período debe ser válido y no superar 366 días.'); return null;
    }
    this.filterError.set('');
    return {
      ...(from ? {from} : {}), ...(to ? {to} : {}),
      ...(this.departmentId.value ? {departmentId:this.departmentId.value} : {}),
      ...(this.categoryId.value ? {categoryId:this.categoryId.value} : {}),
      ...(this.channel.value ? {channel:this.channel.value} : {}),
      ...(this.assignedUserId.value ? {assignedUserId:this.assignedUserId.value} : {}),
    };
  }
  cargar(): void {
    const marker = ++this.latestRequest;
    this.latestExport++;
    this.exporting.set(false);
    this.exportError.set('');
    this.data.set(null);
    this.error.set('');
    const filters = this.filters();
    if (!filters) { this.loading.set(false); return; }
    this.currentFilters = filters;
    this.loading.set(true);
    this.api.report(filters).subscribe({
      next: (data) => { if (marker !== this.latestRequest) return; this.data.set(data); this.loading.set(false); },
      error: () => { if (marker !== this.latestRequest) return;
        this.loading.set(false); this.error.set('No se pudieron cargar los indicadores.'); },
    });
  }
  exportar(): void {
    if (this.exporting()) return;
    // Una descarga nunca debe utilizar un alcance que no coincida con la pantalla actual.
    if (!this.data() || this.loading() || this.filterError()) return;
    const marker = ++this.latestExport;
    this.exportError.set('');
    this.exporting.set(true);
    this.api.export(this.currentFilters).subscribe({
      next: (blob) => {
        if (marker !== this.latestExport) return;
        this.exporting.set(false);
        if (typeof URL.createObjectURL === 'function') {
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url; anchor.download = 'indicadores.csv'; anchor.click();
          URL.revokeObjectURL(url);
        }
      },
      error: () => { if (marker !== this.latestExport) return;
        this.exporting.set(false); this.exportError.set('No se pudo descargar el CSV. Intentá nuevamente.'); },
    });
  }
  fecha(iso: string): string {
    return new Intl.DateTimeFormat('es-AR', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/Tucuman',
    }).format(new Date(iso));
  }
  horas(value: number | null): string { return value === null ? 'no disponible' : `${value.toFixed(1)} h`; }
  porcentaje(value: number): string { return `${(value * 100).toFixed(1)} %`; }
}
