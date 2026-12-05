import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CategoriesComponent } from './categories.component';

describe('categorías de solicitud', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [CategoriesComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('muestra vacío y crea categoría con prioridad y área sugerida opcional', () => {
    const fixture = TestBed.createComponent(CategoriesComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/categories?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay categorías');
    fixture.componentInstance.form.setValue({
      code: 'TRAMITE_LOCAL', name: 'Trámite local', description: '',
      defaultPriority: 'ALTA', suggestedDepartmentId: null, active: true,
    });
    fixture.componentInstance.guardar();
    const create = http.expectOne('/api/v1/categories');
    expect(create.request.withCredentials).toBe(true);
    expect(create.request.body).toMatchObject({ code: 'TRAMITE_LOCAL', defaultPriority: 'ALTA', suggestedDepartmentId: null });
    create.flush({ id: 'c', code: 'TRAMITE_LOCAL' });
    http.expectOne('/api/v1/categories?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('no pierde la búsqueda nueva ante una respuesta tardía y conserva cambios si hay conflicto', () => {
    const fixture = TestBed.createComponent(CategoriesComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const previous = http.expectOne('/api/v1/categories?page=1&limit=20&q=');
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.componentInstance.buscar('reciente');
    http.expectOne('/api/v1/categories?page=1&limit=20&q=reciente')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    previous.flush({ items: [{ id: 'viejo' }], total: 1, page: 1, limit: 20 });
    expect(fixture.componentInstance.items()).toEqual([]);
    fixture.componentInstance.form.setValue({
      code: 'CAT_TEST', name: 'Prueba', description: '',
      defaultPriority: 'NORMAL', suggestedDepartmentId: null, active: true,
    });
    fixture.componentInstance.guardar();
    http.expectOne('/api/v1/categories')
      .flush({}, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ya existe');
    expect(fixture.componentInstance.form.controls.name.value).toBe('Prueba');
    http.verify();
  });
});
