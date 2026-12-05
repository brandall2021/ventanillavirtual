import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DepartmentsComponent } from './departments.component';

describe('administración de áreas', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [DepartmentsComponent], providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('muestra la lista y un estado vacío con búsqueda', () => {
    const fixture = TestBed.createComponent(DepartmentsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const list = http.expectOne('/api/v1/departments?page=1&limit=20&q=');
    expect(list.request.withCredentials).toBe(true);
    list.flush({ items: [{ id: 'a', code: 'AREA', name: 'Área de prueba', description: null,
      displayOrder: 0, active: true }], total: 1, page: 1, limit: 20 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Área de prueba');
    fixture.componentInstance.buscar('no-existe');
    http.expectOne('/api/v1/departments?page=1&limit=20&q=no-existe')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay áreas para mostrar');
    http.verify();
  });

  it('edita una fila, guarda y conserva formulario frente a conflicto', () => {
    const fixture = TestBed.createComponent(DepartmentsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/departments?page=1&limit=20&q=').flush({
      items: [{ id: 'id-1', code: 'AREA', name: 'Área de prueba', description: null,
        displayOrder: 0, active: true }], total: 1, page: 1, limit: 20,
    });
    fixture.componentInstance.editar(fixture.componentInstance.items()[0]!);
    fixture.componentInstance.form.controls.name.setValue('Nombre actualizado');
    fixture.componentInstance.guardar();
    const req = http.expectOne('/api/v1/departments/id-1');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body.name).toBe('Nombre actualizado');
    req.flush({}, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ya existe');
    expect(fixture.componentInstance.form.controls.name.value).toBe('Nombre actualizado');
    http.verify();
  });

  it('no muestra resultados de una búsqueda anterior si llega tarde', () => {
    const fixture = TestBed.createComponent(DepartmentsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const oldList = http.expectOne('/api/v1/departments?page=1&limit=20&q=');
    fixture.componentInstance.buscar('nueva');
    http.expectOne('/api/v1/departments?page=1&limit=20&q=nueva')
      .flush({ items: [{ id: 'n', code: 'NUEVA', name: 'Área nueva', active: true,
        description: null, displayOrder: 0 }], total: 1, page: 1, limit: 20 });
    oldList.flush({ items: [], total: 0, page: 1, limit: 20 });
    expect(fixture.componentInstance.items()[0]?.name).toBe('Área nueva');
    http.verify();
  });
});
