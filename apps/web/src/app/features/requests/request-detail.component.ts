import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { ConversationReference, Priority, RequestDetail, RequestEvent, RequestOptions, RequestService, RequestStatus } from './request.service';

const OPEN: RequestStatus[] = ['RECIBIDA','PENDIENTE','EN_PROCESO','ESPERANDO_ESTUDIANTE','DERIVADA','REABIERTA'];

@Component({
  selector: 'app-request-detail',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, RouterLink],
  template: `
    <section class="detail" aria-labelledby="request-title">
      <a class="back" routerLink="/solicitudes">← Volver a la bandeja</a>
      @if (loading()) { <p role="status">Cargando solicitud…</p> }
      @if (error()) { <p role="alert" class="error">{{ error() }} <button mat-button type="button" (click)="recargar()">Reintentar</button></p> }
      @if (conflict()) { <p role="alert" class="error">La solicitud cambió. Recargá para continuar sin perder lo que escribiste.
        <button mat-button type="button" (click)="recargar()">Recargar</button></p> }
      @if (detail(); as request) {
        <p class="eyebrow">{{ request.number }} · {{ request.status.replaceAll('_',' ') }}</p>
        <h1 id="request-title">{{ request.title }}</h1>
        <div class="columns">
          <div>
            <section class="panel"><h2>Descripción</h2><p class="prewrap">{{ request.description }}</p>
              <dl>
                <dt>Prioridad</dt><dd>{{ request.priority }}</dd>
                <dt>Área responsable</dt><dd>{{ areaName(request.departmentId) }}</dd>
                <dt>Operador</dt><dd>{{ operatorName(request.assignedUserId) }}</dd>
                <dt>Canal</dt><dd>{{ request.channel ?? 'Sin informar' }}</dd>
                <dt>Creada</dt><dd>{{ fecha(request.createdAt) }}</dd>
                @if (request.resolution) { <dt>Resultado</dt><dd class="prewrap">{{ request.resolution }}</dd> }
                @if (request.closedAt) { <dt>Cerrada</dt><dd>{{ fecha(request.closedAt) }}</dd> }
              </dl>
            </section>
            @if (request.contactName || request.contactEmail) {
              <section class="panel"><h2>Contacto</h2>
                @if (request.contactName) { <p>{{ request.contactName }}</p> }
                @if (request.contactEmail) { <p>{{ request.contactEmail }}</p> }
              </section>
            }
            <section class="panel"><h2>Historial</h2>
              @if (historyError()) { <p role="alert" class="error">{{ historyError() }} <button mat-button type="button" (click)="cargarHistorial()">Reintentar</button></p> }
              @if (events().length === 0 && !historyError()) { <p role="status">Sin eventos registrados.</p> }
              <ol class="timeline">
                @for (event of events(); track event.id) {
                  <li><span class="time">{{ fecha(event.createdAt) }}</span>
                    <strong>{{ event.action.replaceAll('_',' ') }}</strong>
                    @if (event.toStatus) { <p>Estado: {{ event.toStatus.replaceAll('_',' ') }}</p> }
                    @if (event.detail) { <p class="prewrap">{{ event.detail }}</p> }
                  </li>
                }
              </ol>
            </section>
            <section class="panel" aria-labelledby="conversation-title">
              <h2 id="conversation-title">Conversaciones vinculadas</h2>
              <p class="hint">Referencias externas. Los mensajes y contactos no se copian aquí.</p>
              @if (conversationsError()) {
                <p role="alert" class="error">{{ conversationsError() }}
                  <button mat-button type="button" (click)="cargarConversaciones()">Reintentar</button>
                </p>
              }
              @if (conversations().length === 0 && !conversationsError()) { <p>No hay conversaciones vinculadas.</p> }
              <ul class="references">
                @for (link of conversations(); track link.id) {
                  <li>
                    <strong>Conversación {{ link.displayId }}</strong> · Cuenta {{ link.accountId }}
                    <p>Estado externo: {{ link.externalStatus ?? 'Sin datos' }} ·
                      {{ link.availability === 'available' ? 'Integración configurada' : 'Integración no configurada' }}</p>
                    @if (link.lastExternalAt) { <small>Última actualización: {{ fecha(link.lastExternalAt) }}</small> }
                  </li>
                }
              </ul>
              @if (canManage()) {
                <h3>Vincular conversación</h3>
                <p class="hint">Ingresá los identificadores de la cuenta y conversación autorizadas. La verificación se hace en el servidor.</p>
                <mat-form-field appearance="outline"><mat-label>ID de cuenta</mat-label>
                  <input matInput type="number" min="1" step="1" [formControl]="accountId">
                </mat-form-field>
                <mat-form-field appearance="outline"><mat-label>Número de conversación</mat-label>
                  <input matInput type="number" min="1" step="1" [formControl]="displayId">
                </mat-form-field>
                <button mat-stroked-button type="button" (click)="vincularConversacion()"
                  [disabled]="linking() || accountId.invalid || displayId.invalid">Vincular conversación</button>
                @if (linkError()) { <p role="alert" class="error">{{ linkError() }}</p> }
              }
            </section>
          </div>
          <aside class="panel actions" aria-label="Acciones sobre la solicitud">
            <h2>Acciones</h2>
            <p class="hint">Versión {{ request.version }} · Las acciones conservan un evento en el historial.</p>
            @if (canWork() && request.status !== 'CERRADA') {
              <mat-form-field appearance="outline"><mat-label>Nota interna</mat-label>
                <textarea matInput [formControl]="noteText" maxlength="2000" rows="3"></textarea>
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="agregarNota()" [disabled]="busy() || !noteText.value.trim()">Agregar nota</button>
              <mat-form-field appearance="outline"><mat-label>Nuevo estado</mat-label>
                <mat-select [formControl]="statusTarget">
                  @for (status of availableStatuses(); track status) {
                    <mat-option [value]="status">{{ status.replaceAll('_',' ') }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              @if (statusTarget.value === 'RESUELTA') {
                <mat-form-field appearance="outline"><mat-label>Resultado obligatorio</mat-label>
                  <textarea matInput [formControl]="resolution" maxlength="2000"></textarea>
                </mat-form-field>
              }
              @if (statusTarget.value === 'CERRADA' || statusTarget.value === 'REABIERTA') {
                <mat-form-field appearance="outline"><mat-label>Motivo obligatorio</mat-label>
                  <textarea matInput [formControl]="reason" maxlength="2000"></textarea>
                </mat-form-field>
              }
              @if (confirmStatus()) {
                <p role="status">¿Confirmar {{ statusTarget.value === 'CERRADA' ? 'cierre' : 'reapertura' }}?</p>
                <button mat-flat-button type="button" (click)="confirmarEstado()" [disabled]="busy()">Confirmar</button>
                <button mat-button type="button" (click)="confirmStatus.set(false)">Cancelar</button>
              } @else {
                <button mat-stroked-button type="button" (click)="cambiarEstado()" [disabled]="busy() || !statusTarget.value">Cambiar estado</button>
              }
            }
            @if (canManage() && open()) {
              <hr><h3>Organizar atención</h3>
              <mat-form-field appearance="outline"><mat-label>Asignar operador</mat-label>
                <mat-select [formControl]="assignee">
                  <mat-option value="">Sin asignar</mat-option>
                  @for (operator of eligibleOperators(); track operator.id) {
                    <mat-option [value]="operator.id">{{ operator.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="asignar()" [disabled]="busy() || !options()">Guardar asignación</button>
              <mat-form-field appearance="outline"><mat-label>Prioridad</mat-label>
                <mat-select [formControl]="priorityTarget">
                  @for (priority of priorities; track priority) { <mat-option [value]="priority">{{ priority }}</mat-option> }
                </mat-select>
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="cambiarPrioridad()" [disabled]="busy()">Cambiar prioridad</button>
              @if (request.status !== 'DERIVADA') {
                <mat-form-field appearance="outline"><mat-label>Derivar a otra área</mat-label>
                  <mat-select [formControl]="destination">
                    @for (area of otherAreas(); track area.id) { <mat-option [value]="area.id">{{ area.name }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline"><mat-label>Motivo de derivación</mat-label>
                  <textarea matInput [formControl]="deriveReason" maxlength="2000"></textarea>
                </mat-form-field>
                @if (confirmDerive()) {
                  <p role="status">¿Confirmar derivación? El área anterior dejará de tener acceso.</p>
                  <button mat-flat-button type="button" (click)="confirmarDerivacion()" [disabled]="busy()">Confirmar derivación</button>
                  <button mat-button type="button" (click)="confirmDerive.set(false)">Cancelar</button>
                } @else {
                  <button mat-stroked-button type="button" (click)="derivar()" [disabled]="busy() || !destination.value || !deriveReason.value.trim()">Derivar</button>
                }
              }
            }
            @if (actionError()) { <p role="alert" class="error">{{ actionError() }}</p> }
          </aside>
        </div>
      }
    </section>
  `,
  styles: [`
    .detail{color:#163a50}.back{color:#257b86;text-decoration:none}.eyebrow{color:#257b86;font-size:.75rem;letter-spacing:.12em;text-transform:uppercase;font-weight:700;margin-top:35px}
    h1{font:normal clamp(2.6rem,5vw,4rem) Georgia,serif;letter-spacing:-.05em;overflow-wrap:anywhere}
    h2{font:normal 1.65rem Georgia,serif;margin:0 0 16px}h3{font:normal 1.25rem Georgia,serif;margin:12px 0}
    .columns{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(275px,1fr);gap:24px;align-items:start}
    .panel{background:#fff;border:1px solid #d7e2e7;padding:clamp(20px,3vw,30px);margin-bottom:20px;min-width:0}
    dl{display:grid;grid-template-columns:145px 1fr;gap:12px;border-top:1px solid #d7e2e7;padding-top:20px}
    dt{color:#607785}dd{margin:0;overflow-wrap:anywhere}.prewrap{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}
    .timeline{border-left:2px solid #3892a0;list-style:none;margin:24px 0 0 5px;padding:0 0 0 24px}
    .timeline li{position:relative;margin-bottom:25px}.timeline li:before{content:'';position:absolute;left:-31px;top:5px;width:11px;height:11px;background:#3892a0}
    .references{list-style:none;padding:0;margin:18px 0}.references li{border-top:1px solid #d7e2e7;padding:14px 0}
    .references p{margin:5px 0;color:#607785}.references small{color:#607785}
    .panel mat-form-field{display:block;width:100%}
    .time{display:block;color:#607785;font-size:.82rem;margin-bottom:5px}.timeline p{margin:6px 0}
    .actions{display:flex;flex-direction:column;align-items:stretch;gap:8px}.actions mat-form-field{width:100%}
    .actions hr{width:100%;border:0;border-top:1px solid #d7e2e7}.hint{font-size:.82rem;color:#607785;line-height:1.5}
    .error{color:#a12740;padding:12px;border-left:3px solid #a12740;background:#fff3f5}:focus-visible{outline:3px solid #3892a0;outline-offset:3px}
    @media(max-width:800px){.columns{grid-template-columns:1fr}}@media(max-width:520px){dl{grid-template-columns:1fr;gap:5px}dd{margin-bottom:12px}}
  `],
})
export class RequestDetailComponent implements OnInit {
  private readonly api = inject(RequestService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly id = this.route.snapshot.paramMap.get('id')!;
  readonly priorities: Priority[] = ['BAJA','NORMAL','ALTA','URGENTE'];
  readonly detail = signal<RequestDetail | null>(null);
  readonly events = signal<RequestEvent[]>([]);
  readonly options = signal<RequestOptions | null>(null);
  readonly conversations = signal<ConversationReference[]>([]);
  readonly conversationsError = signal('');
  readonly linkError = signal('');
  readonly linking = signal(false);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly historyError = signal('');
  readonly actionError = signal('');
  readonly conflict = signal(false);
  readonly confirmStatus = signal(false);
  readonly confirmDerive = signal(false);
  readonly noteText = new FormControl('', { nonNullable:true });
  readonly accountId = new FormControl<number | null>(null, [Validators.required, Validators.min(1)]);
  readonly displayId = new FormControl<number | null>(null, [Validators.required, Validators.min(1)]);
  readonly statusTarget = new FormControl<RequestStatus | ''>('', { nonNullable:true });
  readonly reason = new FormControl('', { nonNullable:true, validators:Validators.maxLength(2000) });
  readonly resolution = new FormControl('', { nonNullable:true, validators:Validators.maxLength(2000) });
  readonly assignee = new FormControl('', { nonNullable:true });
  readonly priorityTarget = new FormControl<Priority>('NORMAL', { nonNullable:true });
  readonly destination = new FormControl('', { nonNullable:true });
  readonly deriveReason = new FormControl('', { nonNullable:true });
  private loadToken = 0;
  private conversationToken = 0;

  ngOnInit(): void {
    this.recargar();
    this.api.options().subscribe({
      next:(options) => this.options.set(options),
      error:() => this.actionError.set('No se pudieron cargar las opciones de asignación y derivación.'),
    });
  }
  recargar(): void {
    const marker = ++this.loadToken;
    this.detail.set(null); this.events.set([]); this.conversations.set([]); this.conversationsError.set('');
    this.linkError.set(''); this.linking.set(false); this.conversationToken++;
    this.loading.set(true); this.error.set(''); this.conflict.set(false); this.confirmStatus.set(false); this.confirmDerive.set(false);
    this.api.get(this.id).subscribe({
      next:(value) => {
        if (marker !== this.loadToken) return;
        this.detail.set(value);
        this.assignee.setValue(value.assignedUserId ?? '');
        this.priorityTarget.setValue(value.priority);
        this.statusTarget.setValue('');
        this.loading.set(false);
        this.cargarHistorial();
        this.cargarConversaciones();
      },
      error:() => {
        if (marker !== this.loadToken) return;
        this.loading.set(false); this.error.set('No se pudo cargar la solicitud.');
      },
    });
  }
  cargarHistorial(): void {
    const marker = this.loadToken;
    this.historyError.set('');
    this.api.history(this.id).subscribe({
      next:(history) => { if (marker === this.loadToken && this.detail()) this.events.set(history.items); },
      error:() => { if (marker === this.loadToken && this.detail()) this.historyError.set('No se pudo cargar el historial.'); },
    });
  }
  cargarConversaciones(): void {
    const marker = this.loadToken;
    const conversationMarker = ++this.conversationToken;
    this.conversationsError.set('');
    this.api.conversations(this.id).subscribe({
      next:(value) => {
        if (marker === this.loadToken && conversationMarker === this.conversationToken && this.detail()) {
          // La vista sólo usa la proyección tipada; ignora propiedades no admitidas en la respuesta.
          this.conversations.set(value.items.map((link) => ({
            id:link.id, requestId:link.requestId, accountId:link.accountId, displayId:link.displayId,
            externalStatus:link.externalStatus, inboxId:link.inboxId, lastExternalAt:link.lastExternalAt,
            createdAt:link.createdAt, availability:link.availability,
          })));
        }
      },
      error:(err: HttpErrorResponse) => {
        if (marker !== this.loadToken || conversationMarker !== this.conversationToken || !this.detail()) return;
        if (err.status === 403 || err.status === 401) { this.clearRestricted(); return; }
        this.conversationsError.set('No se pudieron consultar las referencias de Chatwoot. La solicitud sigue disponible.');
      },
    });
  }
  vincularConversacion(): void {
    const request = this.detail();
    if (!request || !this.canManage() || this.linking() || this.accountId.invalid || this.displayId.invalid ||
      !Number.isSafeInteger(this.accountId.value) || !Number.isSafeInteger(this.displayId.value)) return;
    const marker = this.loadToken;
    this.linking.set(true); this.linkError.set('');
    this.api.linkConversation(this.id, { accountId:this.accountId.value!, displayId:this.displayId.value!,
      version:request.version }).subscribe({
      next:() => {
        if (marker !== this.loadToken || !this.detail()) return;
        this.linking.set(false);
        this.accountId.reset(); this.displayId.reset();
        this.cargarConversaciones();
      },
      error:(err: HttpErrorResponse) => {
        if (marker !== this.loadToken || !this.detail()) return;
        this.linking.set(false);
        if (err.status === 403 || err.status === 401) { this.clearRestricted(); return; }
        this.linkError.set(err.status === 503 ? 'Chatwoot no disponible. La solicitud local sigue accesible.' :
          err.status === 409 ? 'La conversación o la solicitud cambió. Recargá y revisá los identificadores.' :
          'No se pudo vincular la conversación.');
      },
    });
  }
  private clearRestricted(): void {
    this.loadToken++; this.conversationToken++;
    this.detail.set(null); this.events.set([]); this.conversations.set([]); this.options.set(null);
    this.linking.set(false); this.linkError.set('');
    this.error.set('Ya no tenés acceso a esta solicitud.'); this.loading.set(false);
  }
  fecha(iso: string): string {
    return new Intl.DateTimeFormat('es-AR', {dateStyle:'medium',timeStyle:'short',timeZone:'America/Argentina/Tucuman'}).format(new Date(iso));
  }
  areaName(id: string): string { return this.options()?.departments.find((area) => area.id === id)?.name ?? 'Área responsable'; }
  operatorName(id: string | null): string {
    return id ? this.options()?.operators.find((user) => user.id === id)?.name ?? 'Operador asignado' : 'Sin asignar';
  }
  canManage(): boolean {
    return this.auth.currentUser()?.roles?.some((role) => role !== 'OPERADOR') ?? false;
  }
  canWork(): boolean {
    const request = this.detail(), actor = this.auth.currentUser();
    return !!request && !!actor && (this.canManage() || request.assignedUserId === actor.id);
  }
  open(): boolean { return OPEN.includes(this.detail()?.status as RequestStatus); }
  eligibleOperators() {
    return this.options()?.operators.filter((user) => user.departmentId === this.detail()?.departmentId) ?? [];
  }
  otherAreas() {
    return this.options()?.departments.filter((area) => area.id !== this.detail()?.departmentId) ?? [];
  }
  availableStatuses(): RequestStatus[] {
    const status = this.detail()?.status;
    const options: Partial<Record<RequestStatus, RequestStatus[]>> = {
      RECIBIDA:['PENDIENTE','EN_PROCESO','RESUELTA'], PENDIENTE:['EN_PROCESO','ESPERANDO_ESTUDIANTE','RESUELTA'],
      EN_PROCESO:['ESPERANDO_ESTUDIANTE','RESUELTA'], ESPERANDO_ESTUDIANTE:['EN_PROCESO','PENDIENTE','RESUELTA'],
      DERIVADA:['PENDIENTE','EN_PROCESO'], REABIERTA:['PENDIENTE','EN_PROCESO','RESUELTA'],
      RESUELTA:['CERRADA'], CERRADA:['REABIERTA'],
    };
    const permitted = status ? options[status] ?? [] : [];
    return this.canManage() ? permitted : permitted.filter((value) => !['CERRADA','REABIERTA'].includes(value));
  }
  agregarNota(): void {
    if (!this.canWork() || !this.noteText.value.trim() || !this.detail() || this.busy() || this.conflict()) return;
    this.execute(this.api.note(this.id,this.detail()!.version,this.noteText.value.trim()), () => this.noteText.setValue(''));
  }
  cambiarEstado(): void {
    if (!this.canWork() || this.busy() || this.conflict() || !this.availableStatuses().includes(this.statusTarget.value as RequestStatus)) return;
    if (this.statusTarget.value === 'RESUELTA' && !this.resolution.value.trim()) {
      this.actionError.set('Ingresá el resultado antes de resolver.'); return;
    }
    if (['CERRADA','REABIERTA'].includes(this.statusTarget.value) && !this.reason.value.trim()) {
      this.actionError.set('Ingresá el motivo antes de continuar.'); return;
    }
    if (this.statusTarget.value === 'CERRADA' || this.statusTarget.value === 'REABIERTA') {
      this.confirmStatus.set(true); return;
    }
    this.confirmarEstado();
  }
  confirmarEstado(): void {
    const value = this.statusTarget.value as RequestStatus;
    if (!this.detail() || !this.canWork() || this.busy() || this.conflict() ||
      !this.availableStatuses().includes(value) ||
      (value === 'RESUELTA' && !this.resolution.value.trim()) ||
      (['CERRADA','REABIERTA'].includes(value) && (!this.canManage() || !this.reason.value.trim() || !this.confirmStatus()))) return;
    this.execute(this.api.status(this.id,this.detail()!.version,value,this.reason.value.trim() || undefined,this.resolution.value.trim() || undefined),
      () => { this.confirmStatus.set(false); this.reason.setValue(''); this.resolution.setValue(''); });
  }
  asignar(): void {
    if (!this.canManage() || !this.open() || !this.detail() || !this.options() || this.busy() || this.conflict()) return;
    const selected = this.assignee.value || null;
    if (selected && !this.eligibleOperators().some((user) => user.id === selected)) return;
    this.execute(this.api.assign(this.id,this.detail()!.version,selected));
  }
  cambiarPrioridad(): void {
    if (!this.canManage() || !this.open() || !this.detail() || this.busy() || this.conflict()) return;
    this.execute(this.api.priority(this.id,this.detail()!.version,this.priorityTarget.value));
  }
  derivar(): void {
    if (!this.canManage() || !this.open() || this.detail()?.status === 'DERIVADA' || this.conflict() ||
      !this.destination.value || !this.otherAreas().some((area) => area.id === this.destination.value) || !this.deriveReason.value.trim()) return;
    this.confirmDerive.set(true);
  }
  confirmarDerivacion(): void {
    if (!this.confirmDerive() || !this.canManage() || !this.open() || !this.detail() || this.busy() || this.conflict() ||
      !this.destination.value || !this.otherAreas().some((area) => area.id === this.destination.value) || !this.deriveReason.value.trim()) return;
    this.execute(this.api.derive(this.id,this.detail()!.version,this.destination.value,this.deriveReason.value.trim()),
      () => { this.confirmDerive.set(false); this.deriveReason.setValue(''); this.destination.setValue(''); }, true);
  }
  private execute(action: Observable<RequestDetail>, onSuccess?: () => void, leaveAfterSuccess = false): void {
    this.busy.set(true); this.actionError.set('');
    action.subscribe({
      next:(updated) => {
        this.busy.set(false); onSuccess?.();
        if (leaveAfterSuccess) {
          this.loadToken++; this.conversationToken++;
          this.detail.set(null); this.events.set([]); this.conversations.set([]);
          this.linking.set(false); this.linkError.set('');
          void this.router.navigate(['/solicitudes']);
          return;
        }
        this.detail.set(updated);
        this.assignee.setValue(updated.assignedUserId ?? '');
        this.priorityTarget.setValue(updated.priority);
        this.statusTarget.setValue('');
        this.cargarHistorial();
      },
      error:(err: HttpErrorResponse) => {
        this.busy.set(false);
        if (err.status === 409) this.conflict.set(true);
        else this.actionError.set(err.status === 403 ? 'No tenés permiso para esta acción.' : 'No se pudo actualizar la solicitud.');
      },
    });
  }
}
