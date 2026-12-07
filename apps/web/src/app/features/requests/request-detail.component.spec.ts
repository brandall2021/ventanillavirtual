import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { RequestDetail } from './request.service';
import { RequestDetailComponent } from './request-detail.component';
import { vi } from 'vitest';

const id = '53c9856d-e36e-42de-a1e4-c282ee11e83f';
const area = '48d4ae33-4107-4500-9ea1-e73f6b1faf99';
const item: RequestDetail = {
  id, number:'VV-2026-000001', title:'Consulta de trámite', description:'Texto privado', contactName:'Persona',
  contactEmail:'persona@example.invalid', departmentId:area, categoryId:null, assignedUserId:'op', priority:'NORMAL',
  status:'EN_PROCESO', channel:null, createdAt:'2026-12-07T12:00:00Z', updatedAt:'2026-12-07T12:00:00Z',
  version:3, resolution:null, closureReason:null, closedBy:null, closedAt:null, createdBy:'admin',
};

describe('seguimiento interno de solicitud', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [RequestDetailComponent],
    providers: [
      provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
      { provide:ActivatedRoute, useValue:{ snapshot:{paramMap:convertToParamMap({id})} } },
    ],
  }));
  function load(role: 'OPERADOR'|'ADMIN_FACE', assignedUserId: string|null = 'op') {
    TestBed.inject(AuthService).currentUser.set({ id:role === 'OPERADOR'?'op':'admin', email:'local@example.invalid', roles:[role] });
    const fixture = TestBed.createComponent(RequestDetailComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(`/api/v1/requests/${id}`).flush({...item, assignedUserId});
    http.expectOne(`/api/v1/requests/${id}/history`).flush({
      items:[{id:'event1', action:'CREATED', actorUserId:'admin', createdAt:'2026-12-07T12:00:00Z',
        fromStatus:null, toStatus:'RECIBIDA', detail:null}],
    });
    http.expectOne('/api/v1/requests/options').flush({
      departments:[{id:area,name:'Departamento Alumnos'}], categories:[], operators:[{id:'op',departmentId:area,name:'Operador'}],
    });
    http.expectOne(`/api/v1/requests/${id}/conversations`).flush({items:[]});
    fixture.detectChanges();
    return {fixture,http};
  }

  it('muestra historial y versiona una nota; 409 ofrece recarga sin perder texto', () => {
    const {fixture,http} = load('OPERADOR');
    const view = fixture.nativeElement as HTMLElement;
    expect(view.textContent).toContain('VV-2026-000001');
    expect(view.textContent).toContain('CREATED');
    expect(view.textContent).not.toContain('Cerrar solicitud');
    fixture.componentInstance.noteText.setValue('Se solicitó información.');
    fixture.componentInstance.agregarNota();
    const note = http.expectOne(`/api/v1/requests/${id}/notes`);
    expect(note.request.withCredentials).toBe(true);
    expect(note.request.body).toEqual({ version:3, text:'Se solicitó información.' });
    note.flush({}, {status:409,statusText:'Conflict'});
    fixture.detectChanges();
    expect(view.textContent).toContain('Recargar');
    expect(fixture.componentInstance.noteText.value).toBe('Se solicitó información.');
    http.verify();
  });

  it('impide trabajar al operador no asignado aunque pueda leer el detalle', () => {
    const {fixture,http} = load('OPERADOR', null);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Consulta de trámite');
    fixture.componentInstance.noteText.setValue('Nota que no debe enviarse');
    fixture.componentInstance.agregarNota();
    http.expectNone(`/api/v1/requests/${id}/notes`);
    http.verify();
  });

  it('pide confirmación antes de cerrar con motivo y versión vigentes', () => {
    const {fixture,http} = load('ADMIN_FACE');
    fixture.componentInstance.detail.set({...item, status:'RESUELTA', version:5});
    fixture.componentInstance.statusTarget.setValue('CERRADA');
    fixture.componentInstance.reason.setValue('Trámite finalizado.');
    fixture.componentInstance.cambiarEstado();
    http.expectNone(`/api/v1/requests/${id}/status`);
    fixture.componentInstance.confirmarEstado();
    const action = http.expectOne(`/api/v1/requests/${id}/status`);
    expect(action.request.body).toEqual({ version:5, status:'CERRADA', reason:'Trámite finalizado.' });
    action.flush({...item, status:'CERRADA', version:6});
    http.expectOne(`/api/v1/requests/${id}/history`).flush({items:[]});
    http.verify();
  });

  it('después de derivar limpia el detalle del área anterior y vuelve a la bandeja', () => {
    const {fixture,http} = load('ADMIN_FACE');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const destination = '24db0b6a-b59f-44d8-89c9-d5a6a3b38502';
    fixture.componentInstance.options.set({
      departments:[{id:area,name:'Departamento Alumnos'},{id:destination,name:'Secretaría'}],
      categories:[], operators:[],
    });
    fixture.componentInstance.destination.setValue(destination);
    fixture.componentInstance.deriveReason.setValue('Derivación por competencia.');
    fixture.componentInstance.derivar();
    http.expectNone(`/api/v1/requests/${id}/derive`);
    fixture.componentInstance.confirmarDerivacion();
    const req = http.expectOne(`/api/v1/requests/${id}/derive`);
    expect(req.request.body).toEqual({version:3, departmentId:destination, reason:'Derivación por competencia.'});
    req.flush({...item, departmentId:destination, status:'DERIVADA', version:4});
    expect(fixture.componentInstance.detail()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/solicitudes']);
    http.verify();
  });
  it('borra contenido restringido si la recarga falla al perder acceso al área', () => {
    const {fixture,http} = load('OPERADOR');
    fixture.componentInstance.recargar();
    http.expectOne(`/api/v1/requests/${id}`).flush({}, {status:403,statusText:'Forbidden'});
    fixture.detectChanges();
    expect(fixture.componentInstance.detail()).toBeNull();
    expect(fixture.componentInstance.events()).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('persona@example.invalid');
    http.verify();
  });
  it('ignora una respuesta de historial anterior a la pérdida de acceso', () => {
    const {fixture,http} = load('OPERADOR');
    fixture.componentInstance.cargarHistorial();
    const pending = http.expectOne(`/api/v1/requests/${id}/history`);
    fixture.componentInstance.recargar();
    http.expectOne(`/api/v1/requests/${id}`).flush({}, {status:403,statusText:'Forbidden'});
    pending.flush({items:[{id:'old', action:'NOTE_ADDED', detail:'Nota privada', createdAt:'2026-12-07T12:00:00Z'}]});
    fixture.detectChanges();
    expect(fixture.componentInstance.events()).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Nota privada');
    http.verify();
  });

  it('muestra referencias externas mínimas sin mensajes y no ofrece URL hacia un host desconocido', () => {
    const {fixture,http} = load('OPERADOR');
    fixture.componentInstance.cargarConversaciones();
    const req = http.expectOne(`/api/v1/requests/${id}/conversations`);
    expect(req.request.withCredentials).toBe(true);
    req.flush({items:[{id:'link1',accountId:1,displayId:42,externalStatus:'open',availability:'available',
      inboxId:3,lastExternalAt:null,messages:[{content:'MENSAJE_PRIVADO'}],
      meta:{sender:{email:'privado@example.invalid'}}}]});
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(view.textContent).toContain('Conversación 42');
    expect(view.textContent).toContain('Estado externo: open');
    expect(view.textContent).not.toContain('MENSAJE_PRIVADO');
    expect(view.textContent).not.toContain('privado@example.invalid');
    expect(view.querySelector('a[href*="chatwoot"]')).toBeNull();
    expect(view.textContent).not.toContain('Vincular conversación');
    http.verify();
  });

  it('el administrador vincula enviando versión; ante 503 conserva solicitud y ante 409 conserva formulario', () => {
    const {fixture,http} = load('ADMIN_FACE');
    fixture.componentInstance.accountId.setValue(1);
    fixture.componentInstance.displayId.setValue(42);
    fixture.componentInstance.vincularConversacion();
    const first = http.expectOne(`/api/v1/requests/${id}/conversations`);
    expect(first.request.method).toBe('POST');
    expect(first.request.withCredentials).toBe(true);
    expect(first.request.body).toEqual({accountId:1,displayId:42,version:3});
    first.flush({}, {status:503,statusText:'Unavailable'});
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Chatwoot no disponible');
    expect(fixture.componentInstance.detail()?.contactEmail).toBe('persona@example.invalid');
    expect(fixture.componentInstance.displayId.value).toBe(42);
    fixture.componentInstance.vincularConversacion();
    const second = http.expectOne(`/api/v1/requests/${id}/conversations`);
    second.flush({}, {status:409,statusText:'Conflict'});
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Recargá');
    expect(fixture.componentInstance.displayId.value).toBe(42);
    http.verify();
  });

  it('borra referencias y datos privados si se pierde alcance, incluso ante una respuesta vieja', () => {
    const {fixture,http} = load('ADMIN_FACE');
    fixture.componentInstance.cargarConversaciones();
    const pending = http.expectOne(`/api/v1/requests/${id}/conversations`);
    fixture.componentInstance.recargar();
    http.expectOne(`/api/v1/requests/${id}`).flush({}, {status:403,statusText:'Forbidden'});
    pending.flush({items:[{id:'link-old',accountId:1,displayId:99,availability:'available'}]});
    fixture.detectChanges();
    const view = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.detail()).toBeNull();
    expect(fixture.componentInstance.conversations()).toEqual([]);
    expect(view.textContent).not.toContain('persona@example.invalid');
    expect(view.textContent).not.toContain('Conversación 99');
    http.verify();
  });

  it('permite intentar otro vínculo al recargar después de una respuesta pendiente y descarta la anterior', () => {
    const {fixture,http} = load('ADMIN_FACE');
    fixture.componentInstance.accountId.setValue(1);
    fixture.componentInstance.displayId.setValue(42);
    fixture.componentInstance.vincularConversacion();
    const pending = http.expectOne(`/api/v1/requests/${id}/conversations`);
    fixture.componentInstance.recargar();
    http.expectOne(`/api/v1/requests/${id}`).flush({...item,version:4});
    http.expectOne(`/api/v1/requests/${id}/history`).flush({items:[]});
    http.expectOne(`/api/v1/requests/${id}/conversations`).flush({items:[]});
    pending.flush({}, {status:503,statusText:'Unavailable'});
    expect(fixture.componentInstance.linking()).toBe(false);
    fixture.componentInstance.vincularConversacion();
    expect(http.expectOne(`/api/v1/requests/${id}/conversations`).request.body)
      .toEqual({accountId:1,displayId:42,version:4});
    http.verify({ignoreCancelled:true});
  });
});
