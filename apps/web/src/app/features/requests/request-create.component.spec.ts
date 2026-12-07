import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RequestCreateComponent } from './request-create.component';

describe('alta manual de solicitud', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [RequestCreateComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('requiere título, descripción y área; conserva campos si hay conflicto', () => {
    const fixture = TestBed.createComponent(RequestCreateComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/requests/options').flush({
      departments: [{ id:'48d4ae33-4107-4500-9ea1-e73f6b1faf99', name:'Departamento Alumnos' }],
      categories: [], operators: [],
    });
    fixture.componentInstance.guardar();
    http.expectNone('/api/v1/requests');
    fixture.componentInstance.form.patchValue({
      title: 'Consulta de trámite', description: 'Solicita documentación', departmentId:'48d4ae33-4107-4500-9ea1-e73f6b1faf99',
    });
    fixture.componentInstance.guardar();
    const create = http.expectOne('/api/v1/requests');
    expect(create.request.withCredentials).toBe(true);
    expect(create.request.body).toMatchObject({ title:'Consulta de trámite', description:'Solicita documentación' });
    expect(create.request.body).not.toHaveProperty('number');
    create.flush({}, { status:409, statusText:'Conflict' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No se pudo crear');
    expect(fixture.componentInstance.form.controls.title.value).toBe('Consulta de trámite');
    http.verify();
  });
});
