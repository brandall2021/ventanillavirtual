import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DashboardComponent } from './dashboard.component';

const options = {
  departments: [{ id: 'area-a', name: 'Área A' }],
  categories: [], operators: [], channels: ['WEB'],
};
const report = {
  period: { from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z' },
  generatedAt: '2026-12-07T16:00:00Z', timeZone: 'America/Argentina/Tucuman',
  received: 3, resolved: 2, distinctResolvedRequests: 2, pendingNow: 1, inProgressNow: 1,
  unassignedNow: 1, operatorLoad: { assignedNow: 1 }, reopened: 1, reopenedRequests: 1,
  reopenRate: 0.5, resolutionHours: { sampleSize: 2, mean: 12, median: 12 },
  firstResponseHours: { available: false, reason: 'No se registra una primera respuesta humana verificable' },
  overdue: { available: false, reason: 'SLA y calendario institucional pendientes' },
  trend: [{ day: '2026-12-01', count: 3 }], byChannel: [{ channel: 'WEB', count: 3 }],
  byCategory: [], byDepartment: [{ departmentId: 'area-a', departmentName: 'Área A', count: 3 }],
  oldestOpen: [{ number: 'VV-2026-000001', status: 'PENDIENTE', departmentId: 'area-a',
    createdAt: '2026-12-01T12:00:00Z', ageHours: 12 }],
};

describe('indicadores de gestión', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [DashboardComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('muestra cifras reales del período, estado actual y dos métricas no disponibles', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const pending = http.expectOne((req) => req.url === '/api/v1/dashboard');
    expect(pending.request.withCredentials).toBe(true);
    const opts = http.expectOne('/api/v1/dashboard/options');
    expect(opts.request.withCredentials).toBe(true);
    opts.flush(options);
    pending.flush(report);
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Recibidas');
    expect(text).toContain('Primera respuesta: no disponible');
    expect(text).toContain('SLA: no disponible');
    expect(text).toContain('VV-2026-000001');
    expect(text).toContain('Última actualización');
    expect(text).not.toContain('dato-privado@example.invalid');
    http.verify();
  });

  it('descarta respuestas antiguas al filtrar y permite reintentar un error', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const old = http.expectOne((req) => req.url === '/api/v1/dashboard');
    http.expectOne('/api/v1/dashboard/options').flush(options);
    fixture.componentInstance.departmentId.setValue('area-a');
    fixture.componentInstance.cargar();
    const current = http.expectOne((req) =>
      req.url === '/api/v1/dashboard' && req.params.get('departmentId') === 'area-a');
    current.flush({ ...report, received: 4 });
    old.flush({ ...report, received: 999 });
    fixture.detectChanges();
    expect(fixture.componentInstance.data()?.received).toBe(4);
    fixture.componentInstance.cargar();
    http.expectOne((req) => req.url === '/api/v1/dashboard')
      .flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Reintentar');
    fixture.componentInstance.cargar();
    http.expectOne((req) => req.url === '/api/v1/dashboard').flush(report);
    http.verify();
  });

  it('exporta CSV con los mismos filtros y cookie, como Blob local', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url === '/api/v1/dashboard').flush(report);
    http.expectOne('/api/v1/dashboard/options').flush(options);
    fixture.componentInstance.departmentId.setValue('area-a');
    fixture.componentInstance.cargar();
    http.expectOne((req) => req.url === '/api/v1/dashboard').flush(report);
    // Una edición aún no aplicada no cambia el alcance de lo que se está viendo.
    fixture.componentInstance.channel.setValue('WEB');
    fixture.componentInstance.exportar();
    const csv = http.expectOne((req) => req.url === '/api/v1/dashboard/export');
    expect(csv.request.params.get('departmentId')).toBe('area-a');
    expect(csv.request.params.has('channel')).toBe(false);
    expect(csv.request.withCredentials).toBe(true);
    expect(csv.request.responseType).toBe('blob');
    csv.flush(new Blob(['tipo,codigo,nombre,valor'], { type: 'text/csv' }));
    http.verify();
  });
  it('envía límites UTC exclusivos de días tucumanos y bloquea intervalos inválidos sin reponer datos viejos', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const old = http.expectOne((req) => req.url === '/api/v1/dashboard');
    http.expectOne('/api/v1/dashboard/options').flush(options);
    fixture.componentInstance.from.setValue('2026-12-01');
    fixture.componentInstance.to.setValue('2026-12-02');
    fixture.componentInstance.cargar();
    const current = http.expectOne((req) => req.url === '/api/v1/dashboard' && req.params.has('from'));
    expect(current.request.params.get('from')).toBe('2026-12-01T03:00:00.000Z');
    expect(current.request.params.get('to')).toBe('2026-12-03T03:00:00.000Z');
    current.flush(report);
    fixture.componentInstance.to.setValue('2026-11-30');
    fixture.componentInstance.cargar();
    old.flush({ ...report, received: 999 });
    fixture.detectChanges();
    expect(fixture.componentInstance.data()).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('El período debe ser válido');
    http.verify();
  });
});
