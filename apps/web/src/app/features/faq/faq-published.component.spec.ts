import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaqPublishedComponent } from './faq-published.component';

describe('consulta interna de FAQ', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [FaqPublishedComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('solo presenta respuestas publicadas en texto plano, con cookie', () => {
    const fixture = TestBed.createComponent(FaqPublishedComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne('/api/v1/faq/published?page=1&limit=20&q=');
    expect(req.request.withCredentials).toBe(true);
    req.flush({ items: [{ id: 'q', category: 'Trámites', question: '¿Cómo consulto?',
      answer: '<img src=x onerror=alert(1)> Respuesta aprobada' }], total: 1, page: 1, limit: 20 });
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.textContent).toContain('Respuesta aprobada');
    expect(view.textContent).not.toContain('BORRADOR_PRIVADO');
    expect(view.querySelector('img')).toBeNull();
    http.verify();
  });

  it('descarta respuestas de una búsqueda anterior y permite reintentar', () => {
    const fixture = TestBed.createComponent(FaqPublishedComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const old = http.expectOne('/api/v1/faq/published?page=1&limit=20&q=');
    fixture.componentInstance.buscar('actual');
    http.expectOne('/api/v1/faq/published?page=1&limit=20&q=actual')
      .flush({}, { status: 503, statusText: 'Unavailable' });
    old.flush({ items: [{ id: 'old', category: 'Vieja', question: 'BORRADOR_PRIVADO', answer: 'secreto' }], total: 1, page: 1, limit: 20 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('BORRADOR_PRIVADO');
    fixture.componentInstance.cargar();
    http.expectOne('/api/v1/faq/published?page=1&limit=20&q=actual')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay respuestas publicadas');
    http.verify();
  });

  it('borra respuestas al perder acceso en una recarga', () => {
    const fixture = TestBed.createComponent(FaqPublishedComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/published?page=1&limit=20&q=')
      .flush({ items: [{ id: 'q', category: 'Cat', question: 'Pregunta', answer: 'CONFIDENCIAL' }], total: 1, page: 1, limit: 20 });
    fixture.detectChanges();
    fixture.componentInstance.cargar();
    http.expectOne('/api/v1/faq/published?page=1&limit=20&q=')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('CONFIDENCIAL');
    http.verify();
  });
});
