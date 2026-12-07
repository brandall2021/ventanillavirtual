import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaqAdminComponent } from './faq-admin.component';

describe('administración interna FAQ', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [FaqAdminComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('crea categoría y pregunta sin confundir el catálogo de solicitudes', () => {
    const fixture = TestBed.createComponent(FaqAdminComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.componentInstance.categoryForm.setValue({ name: 'Ingreso', description: '', displayOrder: 1 });
    fixture.componentInstance.guardarCategoria();
    const createCategory = http.expectOne('/api/v1/faq/categories');
    expect(createCategory.request.withCredentials).toBe(true);
    createCategory.flush({ id: 'c1', name: 'Ingreso', description: null, displayOrder: 1, active: true });
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [{ id: 'c1', name: 'Ingreso', description: null, displayOrder: 1, active: true }], total: 1, page: 1, limit: 50 });
    fixture.componentInstance.questionForm.setValue({ categoryId: 'c1', question: '¿Dónde consulto?', keywords: 'ingreso,consulta' });
    fixture.componentInstance.guardarPregunta();
    const createQuestion = http.expectOne('/api/v1/faq/questions');
    expect(createQuestion.request.body).toMatchObject({ categoryId: 'c1', keywords: ['ingreso', 'consulta'] });
    createQuestion.flush({ id: 'q1', categoryId: 'c1', question: '¿Dónde consulto?', keywords: [], status: 'BORRADOR',
      publicationChannel: 'INTERNO', active: true, publishedAnswerId: null });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('separa redacción, aprobación ajena y publicación explícita; conserva respuesta ante 409', () => {
    const fixture = TestBed.createComponent(FaqAdminComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [{ id: 'c', name: 'Cat', description: null, displayOrder: 0, active: true }], total: 1, page: 1, limit: 50 });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [{ id: 'q', categoryId: 'c', question: '¿Cómo?', keywords: [], status: 'BORRADOR',
        publicationChannel: 'INTERNO', active: true, publishedAnswerId: null }], total: 1, page: 1, limit: 20 });
    fixture.componentInstance.seleccionar('q');
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', categoryId: 'c', question: '¿Cómo?',
      keywords: [], status: 'BORRADOR', publicationChannel: 'INTERNO', active: true, publishedAnswerId: null, answers: [] });
    fixture.componentInstance.answerForm.setValue({ body: 'Versión redactada' });
    fixture.componentInstance.crearRespuesta();
    const draft = http.expectOne('/api/v1/faq/questions/q/answers');
    expect(draft.request.body).toEqual({ body: 'Versión redactada' });
    draft.flush({}, { status: 409, statusText: 'Conflict' });
    expect(fixture.componentInstance.answerForm.controls.body.value).toBe('Versión redactada');
    fixture.componentInstance.crearRespuesta();
    http.expectOne('/api/v1/faq/questions/q/answers').flush({ id: 'a', version: 1, body: 'Versión redactada' });
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', categoryId: 'c', question: '¿Cómo?',
      keywords: [], status: 'BORRADOR', publicationChannel: 'INTERNO', active: true, publishedAnswerId: null,
      answers: [{ id: 'a', version: 1, body: 'Versión redactada', authoredBy: 'otra-persona',
        authoredAt: '2026-12-07T12:00:00Z', approvedBy: null, approvedAt: null, validFrom: null, validUntil: null }] });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('otra-persona');
    fixture.componentInstance.confirmarAprobacion('a');
    expect(http.match('/api/v1/faq/answers/a/approve')).toHaveLength(0);
    fixture.componentInstance.aprobar('a');
    http.expectOne('/api/v1/faq/answers/a/approve').flush({ id: 'a' });
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', categoryId: 'c', question: '¿Cómo?',
      keywords: [], status: 'APROBADA', publicationChannel: 'INTERNO', active: true, publishedAnswerId: null,
      answers: [{ id: 'a', version: 1, body: 'Versión redactada', authoredBy: 'otra-persona',
        authoredAt: '2026-12-07T12:00:00Z', approvedBy: 'revisor', approvedAt: '2026-12-07T13:00:00Z',
        validFrom: null, validUntil: null }] });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.componentInstance.confirmarPublicacion('a');
    expect(http.match('/api/v1/faq/questions/q/publish')).toHaveLength(0);
    fixture.componentInstance.publicar('a');
    http.expectOne('/api/v1/faq/questions/q/publish').flush({ status: 'PUBLICADA' });
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', categoryId: 'c', question: '¿Cómo?',
      keywords: [], status: 'PUBLICADA', publicationChannel: 'INTERNO', active: true, publishedAnswerId: 'a', answers: [] });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('no vuelve a mostrar otra pregunta tras recibir tarde la confirmación de un borrador', () => {
    const fixture = TestBed.createComponent(FaqAdminComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    const question = (id: string) => ({ id, categoryId: 'c', question: `Pregunta ${id}`, keywords: [],
      status: 'BORRADOR', publicationChannel: 'INTERNO', active: true, publishedAnswerId: null, answers: [] });
    fixture.componentInstance.seleccionar('q1');
    http.expectOne('/api/v1/faq/questions/q1').flush(question('q1'));
    fixture.componentInstance.answerForm.setValue({ body: 'Respuesta a q1' });
    fixture.componentInstance.crearRespuesta();
    const pending = http.expectOne('/api/v1/faq/questions/q1/answers');
    fixture.componentInstance.seleccionar('q2');
    http.expectOne('/api/v1/faq/questions/q2').flush(question('q2'));
    pending.flush({ id: 'a1', version: 1 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Pregunta q2');
    expect(http.match('/api/v1/faq/questions/q1')).toHaveLength(0);
    http.verify();
  });

  it('envía la vigencia escrita en UTC sin convertirla desde la zona del navegador', () => {
    const fixture = TestBed.createComponent(FaqAdminComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.componentInstance.seleccionar('q');
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', question: 'Pregunta',
      categoryId: 'c', keywords: [], status: 'BORRADOR', publicationChannel: 'INTERNO',
      active: true, publishedAnswerId: null, answers: [{
        id: 'a', version: 1, body: 'Borrador', authoredBy: 'otra-persona',
        authoredAt: '2026-12-07T12:00:00Z', approvedBy: null, approvedAt: null,
        validFrom: null, validUntil: null,
      }] });
    fixture.componentInstance.confirmarAprobacion('a');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('#valid-from')?.getAttribute('type')).toBe('text');
    fixture.componentInstance.validFrom.set('2026-12-07T12:00:00Z');
    fixture.componentInstance.aprobar('a');
    const approve = http.expectOne('/api/v1/faq/answers/a/approve');
    expect(approve.request.body).toEqual({ validFrom: '2026-12-07T12:00:00Z', validUntil: undefined });
    approve.flush({ id: 'a' });
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', question: 'Pregunta',
      categoryId: 'c', keywords: [], status: 'APROBADA', publicationChannel: 'INTERNO',
      active: true, publishedAnswerId: null, answers: [] });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('edita una pregunta aún en borrador y no borra el formulario ante conflicto', () => {
    const fixture = TestBed.createComponent(FaqAdminComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [{ id: 'c', name: 'Cat', description: null, displayOrder: 0, active: true }],
        total: 1, page: 1, limit: 50 });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.componentInstance.seleccionar('q');
    http.expectOne('/api/v1/faq/questions/q').flush({ id: 'q', categoryId: 'c', question: '¿Pregunta antigua?',
      keywords: ['original'], status: 'BORRADOR', publicationChannel: 'INTERNO',
      active: true, publishedAnswerId: null, answers: [] });
    fixture.componentInstance.editarPregunta();
    fixture.componentInstance.questionForm.controls.question.setValue('¿Pregunta corregida?');
    fixture.componentInstance.guardarPregunta();
    const update = http.expectOne('/api/v1/faq/questions/q');
    expect(update.request.method).toBe('PATCH');
    expect(update.request.body).toMatchObject({ question: '¿Pregunta corregida?', keywords: ['original'] });
    update.flush({}, { status: 409, statusText: 'Conflict' });
    expect(fixture.componentInstance.questionForm.controls.question.value).toBe('¿Pregunta corregida?');
    http.verify();
  });

  it('advierte al administrador que una versión publicada vencida ya no se sirve', () => {
    const fixture = TestBed.createComponent(FaqAdminComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/faq/categories?page=1&limit=50&q=')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    http.expectOne('/api/v1/faq/questions?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.componentInstance.seleccionar('q');
    http.expectOne('/api/v1/faq/questions/q').flush({
      id: 'q', question: '¿Dónde consulto?', categoryId: 'c', keywords: [], status: 'PUBLICADA',
      publicationChannel: 'INTERNO', active: true, publishedAnswerId: 'a',
      answers: [{
        id: 'a', version: 1, body: 'Respuesta histórica', authoredBy: 'autor',
        authoredAt: '2020-01-01T12:00:00Z', approvedBy: 'revisor',
        approvedAt: '2020-01-02T12:00:00Z', validFrom: null, validUntil: '2020-01-03T12:00:00Z',
      }],
    });
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Vencida: ya no se muestra en la consulta interna');
    http.verify();
  });
});
