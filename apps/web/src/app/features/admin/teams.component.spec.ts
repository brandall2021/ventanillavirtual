import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TeamsComponent } from './teams.component';

const area = { id: 'area-a', code: 'AREA_A', name: 'Área A', active: true, description: null, displayOrder: 0 };
const team = { id: 'team-a', departmentId: area.id, name: 'Mesa A', active: true, chatwootTeamId: null };
const user = { id: 'user-a', email: 'operador@example.invalid', firstName: 'Operador', lastName: 'Prueba',
  username: null, active: true, departmentIds: [area.id], roles: ['OPERADOR'] };

describe('equipos de trabajo', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [TeamsComponent],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }));

  it('filtra por área, descarta resultados viejos y mantiene formulario ante 409', () => {
    const fixture = TestBed.createComponent(TeamsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const old = http.expectOne('/api/v1/teams?page=1&limit=20&q=');
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [area], total: 1, page: 1, limit: 50 });
    fixture.componentInstance.buscar('Mesa');
    const newest = http.expectOne('/api/v1/teams?page=1&limit=20&q=Mesa');
    newest.flush({ items: [team], total: 1, page: 1, limit: 20 });
    old.flush({ items: [], total: 0, page: 1, limit: 20 });
    expect(fixture.componentInstance.items()).toEqual([team]);
    fixture.componentInstance.form.setValue({ departmentId: area.id, name: 'Mesa A', active: true });
    fixture.componentInstance.guardar();
    const post = http.expectOne('/api/v1/teams');
    expect(post.request.withCredentials).toBe(true);
    post.flush({ message: 'duplicado' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ya existe');
    expect(fixture.componentInstance.form.controls.name.value).toBe('Mesa A');
    http.verify();
  });

  it('espera todas las páginas de usuarios para editar integrantes y confirma la baja', () => {
    const fixture = TestBed.createComponent(TeamsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/teams?page=1&limit=20&q=')
      .flush({ items: [team], total: 1, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [area], total: 1, page: 1, limit: 50 });
    fixture.componentInstance.editar(team);
    const members = http.expectOne('/api/v1/teams/team-a/members');
    const firstPage = http.expectOne('/api/v1/users?page=1&limit=50&q=');
    members.flush({ items: [{ userId: user.id, active: true }] });
    firstPage.flush({ items: [user], total: 51, page: 1, limit: 50 });
    const secondPage = http.expectOne('/api/v1/users?page=2&limit=50&q=');
    fixture.componentInstance.guardarMiembros();
    expect(http.match('/api/v1/teams/team-a/members')).toHaveLength(0);
    secondPage.flush({ items: [], total: 51, page: 2, limit: 50 });
    fixture.componentInstance.guardarMiembros();
    const save = http.expectOne('/api/v1/teams/team-a/members');
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({ userIds: [user.id] });
    save.flush({ items: [{ userId: user.id, active: true }] });
    fixture.componentInstance.form.controls.active.setValue(false);
    fixture.componentInstance.guardar();
    expect(http.match((req) => req.method === 'PATCH' && req.url === '/api/v1/teams/team-a')).toHaveLength(0);
    fixture.componentInstance.confirmarDesactivacion();
    const patch = http.expectOne('/api/v1/teams/team-a');
    expect(patch.request.body.active).toBe(false);
    patch.flush({ ...team, active: false });
    http.expectOne('/api/v1/teams?page=1&limit=20&q=')
      .flush({ items: [], total: 0, page: 1, limit: 20 });
    http.verify();
  });

  it('no aplica una confirmación de integrantes tardía a otro equipo seleccionado', () => {
    const fixture = TestBed.createComponent(TeamsComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/v1/teams?page=1&limit=20&q=')
      .flush({ items: [team], total: 1, page: 1, limit: 20 });
    http.expectOne('/api/v1/departments?page=1&limit=50&q=&active=true')
      .flush({ items: [area], total: 1, page: 1, limit: 50 });
    fixture.componentInstance.editar(team);
    http.expectOne('/api/v1/teams/team-a/members')
      .flush({ items: [{ userId: user.id, active: true }] });
    http.expectOne('/api/v1/users?page=1&limit=50&q=')
      .flush({ items: [user], total: 1, page: 1, limit: 50 });
    fixture.componentInstance.guardarMiembros();
    const previous = http.expectOne('/api/v1/teams/team-a/members');
    const otherTeam = { ...team, id: 'team-b', name: 'Mesa B' };
    fixture.componentInstance.editar(otherTeam);
    http.expectOne('/api/v1/teams/team-b/members')
      .flush({ items: [] });
    http.expectOne('/api/v1/users?page=1&limit=50&q=')
      .flush({ items: [user], total: 1, page: 1, limit: 50 });
    previous.flush({ items: [{ userId: user.id, active: true }] });
    expect(fixture.componentInstance.selectedId()).toBe('team-b');
    expect(fixture.componentInstance.members()).toEqual([]);
    expect(fixture.componentInstance.savingMembers()).toBe(false);
    http.verify();
  });
});
