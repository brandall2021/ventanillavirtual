import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { PROVISIONING_ENABLED, UsersComponent } from './users.component';

describe('administración de usuarios', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UsersComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
  });

  it('muestra lista real, vacío y paginación; envía cookies al servidor', () => {
    TestBed.inject(AuthService).currentUser.set({ id: '1', email: 'admin@example.invalid', roles: ['ADMIN_FACE'] });
    const fixture = TestBed.createComponent(UsersComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const list = http.expectOne('/api/v1/users?page=1&limit=20&q=');
    expect(list.request.withCredentials).toBe(true);
    list.flush({ items: [{ id: 'a', email: 'eva@example.invalid', firstName: 'Eva', lastName: 'Prueba',
      username: null, roles: ['OPERADOR'], departmentIds: [], active: true }], total: 1, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true').flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('eva@example.invalid');
    fixture.componentInstance.buscar('no-existe');
    http.expectOne('/api/v1/users?page=1&limit=20&q=no-existe').flush({
      items: [], total: 0, page: 1, limit: 20,
    });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No hay usuarios para mostrar');
    http.verify();
  });

  it('al guardar muestra el conflicto 409 y preserva los campos para corregir', () => {
    TestBed.inject(AuthService).currentUser.set({ id: '1', email: 'admin@example.invalid', roles: ['ADMIN_FACE'] });
    const fixture = TestBed.createComponent(UsersComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({ items: [], total: 0, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true').flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.componentInstance.form.setValue({
      email: 'eva@example.invalid', firstName: 'Eva', lastName: 'Prueba',
      password: 'contraseña-provisional-123', departmentIds: [], active: true,
    });
    fixture.componentInstance.guardar();
    const save = http.expectOne('/api/v1/users');
    expect(save.request.withCredentials).toBe(true);
    expect(save.request.body.email).toBe('eva@example.invalid');
    expect(save.request.body.role).toBeUndefined();
    save.flush({ message: 'Usuario duplicado' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ya existe');
    expect(fixture.componentInstance.form.controls.email.value).toBe('eva@example.invalid');
    http.verify();
  });

  it('permite crear una cuenta sin contraseña y omite el campo', () => {
    TestBed.inject(AuthService).currentUser.set({ id: '1', email: 'admin@example.invalid', roles: ['ADMIN_FACE'] });
    const fixture = TestBed.createComponent(UsersComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({ items: [], total: 0, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.componentInstance.form.setValue({
      email: 'google-only@example.invalid', firstName: 'G', lastName: 'Only',
      password: '', departmentIds: [], active: true,
    });
    expect(fixture.componentInstance.form.valid).toBe(true);
    fixture.componentInstance.guardar();
    const save = http.expectOne('/api/v1/users');
    expect(save.request.body.password).toBeUndefined();
    save.flush({ id: 'g' });
    http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('SUPERADMIN cambia el rol con una operación separada del perfil', () => {
    TestBed.inject(AuthService).currentUser.set({ id: 's', email: 'super@example.invalid', roles: ['SUPERADMIN'] });
    const fixture = TestBed.createComponent(UsersComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({
      items: [{ id: 'u', email: 'eva@example.invalid', firstName: 'Eva', lastName: 'Prueba',
        username: null, roles: ['OPERADOR'], departmentIds: [], active: true }], total: 1, page: 1, limit: 20,
    });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.componentInstance.editar(fixture.componentInstance.items()[0]!);
    fixture.componentInstance.role.setValue('ADMIN_FACE');
    fixture.componentInstance.cambiarRol();
    const change = http.expectOne('/api/v1/users/u/role');
    expect(change.request.method).toBe('PUT');
    expect(change.request.body).toEqual({ role: 'ADMIN_FACE' });
    expect(http.match('/api/v1/users/u')).toHaveLength(0);
    change.flush({ id: 'u', roles: ['ADMIN_FACE'] });
    http.expectOne('/api/v1/users?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('ignora respuestas de búsquedas anteriores y espera el catálogo completo antes de guardar', () => {
    TestBed.inject(AuthService).currentUser.set({ id: '1', email: 'admin@example.invalid', roles: ['ADMIN_FACE'] });
    const fixture = TestBed.createComponent(UsersComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const oldList = http.expectOne('/api/v1/users?page=1&limit=20&q=');
    const firstAreas = http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true');
    fixture.componentInstance.buscar('eva');
    const newList = http.expectOne('/api/v1/users?page=1&limit=20&q=eva');
    newList.flush({ items: [{ id: 'a', email: 'eva@example.invalid', firstName: 'Eva',
      lastName: 'Prueba', username: null, roles: ['OPERADOR'], departmentIds: [], active: true }],
      total: 1, page: 1, limit: 20 });
    oldList.flush({ items: [], total: 0, page: 1, limit: 20 });
    expect(fixture.componentInstance.items()[0]?.email).toBe('eva@example.invalid');
    firstAreas.flush({ items: [{ id: 'd1', name: 'Área 1', code: 'AREA1', active: true, displayOrder: 0,
      description: null }], total: 51, page: 1, limit: 50 });
    const nextAreas = http.expectOne('/api/v1/departments?page=2&limit=50&q=&active=true');
    fixture.componentInstance.form.setValue({
      email: 'eva@example.invalid', firstName: 'Eva', lastName: 'Prueba',
      password: 'contraseña-provisional-123', departmentIds: [], active: true,
    });
    fixture.componentInstance.guardar();
    expect(http.match('/api/v1/users')).toHaveLength(0);
    nextAreas.flush({ items: [{ id: 'd2', name: 'Área 2', code: 'AREA2', active: true, displayOrder: 1,
      description: null }], total: 51, page: 2, limit: 50 });
    fixture.componentInstance.guardar();
    http.expectOne('/api/v1/users').flush({ id: 'b' });
    http.expectOne('/api/v1/users?page=1&limit=20&q=eva').flush({
      items: [], total: 0, page: 1, limit: 20,
    });
    http.verify();
  });

  it('no presenta ni ejecuta el alta si falta el flujo institucional de credenciales', () => {
    TestBed.overrideProvider(PROVISIONING_ENABLED, { useValue: false });
    const fixture = TestBed.createComponent(UsersComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/users?page=1&limit=20&q=').flush({ items: [], total: 0, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [], total: 0, page: 1, limit: 50 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Crear cuenta');
    fixture.componentInstance.form.setValue({
      email: 'eva@example.invalid', firstName: 'Eva', lastName: 'Prueba',
      password: 'contraseña-provisional-123', departmentIds: [], active: true,
    });
    fixture.componentInstance.guardar();
    expect(http.match('/api/v1/users')).toHaveLength(0);
    http.verify();
  });
});
