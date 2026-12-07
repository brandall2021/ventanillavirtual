import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RequestsListComponent } from './requests-list.component';

describe('bandeja de solicitudes', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [RequestsListComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('consulta sólo el resumen y no muestra datos de contacto', () => {
    const fixture = TestBed.createComponent(RequestsListComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const list = http.expectOne((req) => req.url === '/api/v1/requests');
    expect(list.request.withCredentials).toBe(true);
    list.flush({ items: [{
      id: '53c9856d-e36e-42de-a1e4-c282ee11e83f', number: 'VV-2026-000001', title: 'Certificado',
      status: 'RECIBIDA', priority: 'NORMAL', createdAt: '2026-12-07T12:00:00Z', version: 1,
      contactEmail: 'dato-privado@example.invalid', description: 'Descripción privada',
    }], total: 1, page: 1, limit: 20 });
    http.expectOne('/api/v1/requests/options').flush({ departments: [], categories: [], operators: [] });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('VV-2026-000001');
    expect(text).toContain('Certificado');
    expect(text).not.toContain('dato-privado@example.invalid');
    expect(text).not.toContain('Descripción privada');
    http.verify();
  });

  it('descarta resultados de búsquedas anteriores y permite reintentar', () => {
    const fixture = TestBed.createComponent(RequestsListComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const old = http.expectOne((req) => req.url === '/api/v1/requests');
    http.expectOne('/api/v1/requests/options').flush({ departments: [], categories: [], operators: [] });
    fixture.componentInstance.buscarNumero('VV-2026-000002');
    const current = http.expectOne((req) => req.url === '/api/v1/requests' && req.params.get('number') === 'VV-2026-000002');
    current.flush({ items: [], total: 0, page: 1, limit: 20 });
    old.flush({ items: [{ id: 'viejo', number: 'VV-2026-000001' }], total: 1, page: 1, limit: 20 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay solicitudes');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('VV-2026-000001');
    fixture.componentInstance.cargar();
    http.expectOne((req) => req.url === '/api/v1/requests').flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Reintentar');
    http.verify();
  });
  it('invalida una respuesta anterior al introducir un intervalo de fechas imposible', () => {
    const fixture = TestBed.createComponent(RequestsListComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const pending = http.expectOne((req) => req.url === '/api/v1/requests');
    http.expectOne('/api/v1/requests/options').flush({ departments: [], categories: [], operators: [] });
    fixture.componentInstance.from.setValue('2026-12-08');
    fixture.componentInstance.to.setValue('2026-12-07');
    fixture.componentInstance.filtrar();
    pending.flush({ items: [{
      id: 'old', title: 'Vieja solicitud', number: 'VV-2026-000001',
      status: 'RECIBIDA', priority: 'NORMAL', createdAt: '2026-12-07T12:00:00Z',
    }], total: 1, page: 1, limit: 20 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('fecha inicial');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Vieja solicitud');
    http.verify();
  });
});
