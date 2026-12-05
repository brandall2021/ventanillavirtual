import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Department, InternalUser, OrganizationService, Team, TeamMember } from './organization.service';

@Component({
  selector: 'app-teams',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `
    <section class="admin" aria-labelledby="teams-title">
      <p class="eyebrow">Organización · Gestión local</p>
      <h2 id="teams-title">Equipos de trabajo</h2>
      <p class="intro">Agrupá personas de una misma área. Los equipos de esta ventanilla aún no están vinculados a Chatwoot.</p>
      <div class="columns">
        <div class="catalog">
          <label for="buscar-equipo">Buscar equipo</label>
          <input id="buscar-equipo" class="search" type="search" [value]="query()" (input)="buscar($any($event.target).value)" />
          <label for="filtrar-area">Filtrar por área</label>
          <select id="filtrar-area" class="search" [value]="departmentFilter()" (change)="filtrarArea($any($event.target).value)">
            <option value="">Todas las áreas</option>
            @for (area of areas(); track area.id) { <option [value]="area.id">{{ area.name }}</option> }
          </select>
          @if (loading()) { <p role="status">Cargando equipos…</p> }
          @if (listError()) { <p role="alert" class="error">{{ listError() }} <button mat-button (click)="cargar()">Reintentar</button></p> }
          @if (!loading() && !listError() && !items().length) { <p class="empty">No hay equipos para mostrar. Revisá el filtro o creá uno.</p> }
          <ul class="records">
            @for (team of items(); track team.id) {
              <li><div><strong>{{ team.name }}</strong>
                <small>{{ areaName(team.departmentId) }} · {{ team.active ? 'Activo' : 'Inactivo' }}</small></div>
                <button mat-button type="button" (click)="editar(team)" [attr.aria-label]="'Editar ' + team.name">Editar</button></li>
            }
          </ul>
          <nav class="paging" aria-label="Páginas de equipos">
            <span>{{ total() }} equipos</span>
            <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1 || loading()">Anterior</button>
            <span>{{ page() }}</span>
            <button mat-button type="button" (click)="pagina(1)" [disabled]="page()*20 >= total() || loading()">Siguiente</button>
          </nav>
        </div>
        <div class="editor">
          <form [formGroup]="form" (ngSubmit)="guardar()">
            <div class="editor-heading"><h3>{{ selectedId() ? 'Editar equipo' : 'Nuevo equipo' }}</h3>
              @if (selectedId()) { <button mat-button type="button" (click)="nuevo()">Nuevo</button> }
            </div>
            @if (selectedId()) { <p class="hint">El área de un equipo existente no se puede cambiar.</p> }
            <mat-form-field appearance="outline"><mat-label>Área</mat-label>
              <mat-select formControlName="departmentId">
                @for (area of areas(); track area.id) { <mat-option [value]="area.id">{{ area.name }}</mat-option> }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Nombre del equipo</mat-label>
              <input matInput formControlName="name" maxlength="120" />
            </mat-form-field>
            @if (selectedId()) { <mat-checkbox formControlName="active">Equipo activo</mat-checkbox> }
            @if (pendingDeactivate()) {
              <p role="status" class="hint">¿Desactivar este equipo? Se conservan sus integrantes para consulta.</p>
              <button mat-button type="button" (click)="confirmarDesactivacion()">Confirmar desactivación</button>
              <button mat-button type="button" (click)="pendingDeactivate.set(false)">Cancelar</button>
            }
            @if (saveError()) { <p role="alert" class="error">{{ saveError() }}</p> }
            @if (success()) { <p role="status" class="success">{{ success() }}</p> }
            <button mat-flat-button type="submit" [disabled]="form.invalid || saving() || !areasReady()">
              {{ saving() ? 'Guardando…' : selectedId() ? 'Guardar cambios' : 'Crear equipo' }}
            </button>
          </form>
          @if (areaError()) { <p role="alert" class="error">{{ areaError() }} <button mat-button (click)="cargarAreas(1)">Reintentar</button></p> }
          @if (selectedId()) {
            <div class="members">
              <h3>Integrantes</h3>
              <p class="hint">Solo podés asignar personas activas que pertenezcan al área del equipo.</p>
              @if (!membersReady()) { <p role="status">Cargando integrantes y personas disponibles…</p> }
              @if (memberError()) { <p role="alert" class="error">{{ memberError() }} <button mat-button (click)="cargarMiembros()">Reintentar</button></p> }
              @if (inactiveMembers().length) { <p class="hint">Asociaciones inactivas: {{ inactiveMembers().length }}. Al guardar se quitarán.</p> }
              <mat-form-field appearance="outline"><mat-label>Personas del área</mat-label>
                <mat-select multiple [formControl]="memberIds">
                  @for (person of availableUsers(); track person.id) {
                    <mat-option [value]="person.id">{{ person.firstName }} {{ person.lastName }} · {{ person.email }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <button mat-flat-button type="button" (click)="guardarMiembros()"
                [disabled]="!membersReady() || !!memberError() || savingMembers() || !form.controls.active.value">
                Guardar integrantes
              </button>
            </div>
          }
        </div>
      </div>
    </section>
  `,
  styles: [`
    :host{display:block}.admin{color:#163a50}.eyebrow{color:#257b86;font-size:.73rem;font-weight:700;letter-spacing:.13em;text-transform:uppercase}
    h2{font:normal clamp(2.4rem,5vw,3.6rem) Georgia,serif;letter-spacing:-.05em;margin:12px 0}
    h3{font:normal 1.8rem Georgia,serif;margin:0 0 15px}.intro{color:#536775;line-height:1.6;max-width:58ch;margin-bottom:36px}
    .columns{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(290px,1fr);gap:24px;align-items:start}
    .catalog,.editor{background:#fff;border:1px solid #d7e2e7;padding:clamp(20px,3vw,30px);min-width:0}
    label,.hint{display:block;color:#536775;font-size:.82rem;line-height:1.5;margin:12px 0 8px}
    .search{box-sizing:border-box;width:100%;min-height:46px;padding:10px 14px;border:1px solid #9bb4bd;border-radius:4px;font:inherit}
    .records{list-style:none;padding:0;margin:20px 0}.records li{display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid #d7e2e7;padding:13px 0}
    .records strong,.records small{display:block;overflow-wrap:anywhere}.records small{color:#607785;margin-top:6px}
    .paging,.editor-heading{display:flex;align-items:center;gap:6px;justify-content:space-between;flex-wrap:wrap}.paging{border-top:1px solid #d7e2e7;padding-top:12px}
    form{display:grid;gap:8px}.members{border-top:1px solid #d7e2e7;margin-top:30px;padding-top:25px}.members mat-form-field,form mat-form-field{width:100%}
    button[type=submit],.members button{min-height:44px}.error{background:#fff2f2;color:#a12740;padding:12px;border-left:3px solid #a12740}
    .empty{color:#536775;padding:24px 0}.success{color:#176b59}:focus-visible{outline:3px solid #3892a0;outline-offset:3px}
    @media(max-width:800px){.columns{grid-template-columns:1fr}}
  `],
})
export class TeamsComponent implements OnInit {
  private readonly api = inject(OrganizationService);
  readonly items = signal<Team[]>([]);
  readonly areas = signal<Department[]>([]);
  readonly areasReady = signal(false);
  readonly areaError = signal('');
  readonly users = signal<InternalUser[]>([]);
  readonly members = signal<TeamMember[]>([]);
  readonly memberIds = new FormControl<string[]>([], { nonNullable: true });
  readonly membersReady = signal(false);
  readonly memberError = signal('');
  readonly savingMembers = signal(false);
  readonly page = signal(1);
  readonly total = signal(0);
  readonly query = signal('');
  readonly departmentFilter = signal('');
  readonly loading = signal(false);
  readonly listError = signal('');
  readonly selectedId = signal<string | null>(null);
  readonly pendingDeactivate = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly success = signal('');
  readonly form = new FormGroup({
    departmentId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
    active: new FormControl(true, { nonNullable: true }),
  });
  private listRequest = 0;
  private selectionRequest = 0;

  ngOnInit(): void { this.cargar(); this.cargarAreas(1); }
  areaName(id: string): string { return this.areas().find((area) => area.id === id)?.name ?? 'Área'; }
  availableUsers(): InternalUser[] { return this.users().filter((u) => u.active && u.departmentIds.includes(this.form.controls.departmentId.value)); }
  inactiveMembers(): TeamMember[] { return this.members().filter((member) => !member.active); }
  cargar(): void {
    const marker = ++this.listRequest;
    this.loading.set(true); this.listError.set('');
    this.api.teams(this.page(), 20, this.query(), this.departmentFilter() || undefined).subscribe({
      next: (result) => {
        if (marker !== this.listRequest) return;
        this.items.set(result.items); this.total.set(result.total); this.loading.set(false);
      },
      error: () => {
        if (marker !== this.listRequest) return;
        this.listError.set('No se pudieron cargar los equipos. Intentá nuevamente.'); this.loading.set(false);
      },
    });
  }
  cargarAreas(page: number): void {
    if (page === 1) { this.areasReady.set(false); this.areas.set([]); }
    this.areaError.set('');
    this.api.departments(page, 50, '', true).subscribe({
      next: (result) => {
        this.areas.update((areas) => page === 1 ? result.items : [...areas, ...result.items]);
        if (page * 50 < result.total) this.cargarAreas(page + 1);
        else this.areasReady.set(true);
      },
      error: () => this.areaError.set('No se pudieron cargar todas las áreas.'),
    });
  }
  buscar(text: string): void { this.query.set(text); this.page.set(1); this.cargar(); }
  filtrarArea(id: string): void { this.departmentFilter.set(id); this.page.set(1); this.cargar(); }
  pagina(delta: number): void { this.page.update((n) => Math.max(1, n + delta)); this.cargar(); }
  nuevo(): void {
    ++this.selectionRequest;
    this.savingMembers.set(false);
    this.selectedId.set(null); this.form.controls.departmentId.enable(); this.form.reset();
    this.pendingDeactivate.set(false); this.saveError.set(''); this.success.set('');
    this.membersReady.set(false); this.memberError.set(''); this.members.set([]); this.memberIds.setValue([]);
  }
  editar(team: Team): void {
    ++this.selectionRequest;
    this.savingMembers.set(false);
    this.selectedId.set(team.id); this.pendingDeactivate.set(false); this.saveError.set(''); this.success.set('');
    this.form.setValue({ departmentId: team.departmentId, name: team.name, active: team.active });
    this.form.controls.departmentId.disable();
    this.cargarMiembros();
  }
  cargarMiembros(): void {
    const id = this.selectedId();
    if (!id) return;
    const marker = ++this.selectionRequest;
    this.membersReady.set(false); this.memberError.set('');
    this.users.set([]); this.members.set([]); this.memberIds.setValue([]);
    let loadedMembers = false, loadedUsers = false;
    const finish = () => {
      if (marker === this.selectionRequest && loadedMembers && loadedUsers) this.membersReady.set(true);
    };
    this.api.teamMembers(id).subscribe({
      next: (response) => {
        if (marker !== this.selectionRequest) return;
        this.members.set(response.items);
        this.memberIds.setValue(response.items.filter((m) => m.active).map((m) => m.userId));
        loadedMembers = true; finish();
      },
      error: () => { if (marker === this.selectionRequest) this.memberError.set('No se pudieron cargar los integrantes.'); },
    });
    const page = (number: number) => this.api.users(number, 50).subscribe({
      next: (response) => {
        if (marker !== this.selectionRequest) return;
        this.users.update((items) => [...items, ...response.items]);
        if (number * 50 < response.total) page(number + 1);
        else { loadedUsers = true; finish(); }
      },
      error: () => { if (marker === this.selectionRequest) this.memberError.set('No se pudieron cargar todas las personas disponibles.'); },
    });
    page(1);
  }
  guardarMiembros(): void {
    const id = this.selectedId();
    if (!id || !this.membersReady() || this.memberError() || this.savingMembers() || !this.form.controls.active.value) return;
    const marker = this.selectionRequest;
    this.savingMembers.set(true); this.saveError.set('');
    this.api.replaceTeamMembers(id, this.memberIds.value).subscribe({
      next: (response) => {
        if (marker !== this.selectionRequest) return;
        this.savingMembers.set(false); this.members.set(response.items); this.success.set('Integrantes guardados.');
      },
      error: (err: HttpErrorResponse) => {
        if (marker !== this.selectionRequest) return;
        this.savingMembers.set(false);
        this.saveError.set(err.status === 409 ? 'Hay integrantes que ya no pertenecen al área o están inactivos.'
          : 'No se pudieron guardar los integrantes.');
      },
    });
  }
  guardar(): void {
    if (this.form.invalid || this.saving() || !this.areasReady() || this.areaError()) {
      this.form.markAllAsTouched(); return;
    }
    if (this.selectedId() && !this.form.controls.active.value && !this.pendingDeactivate()) {
      this.pendingDeactivate.set(true); return;
    }
    this.guardarConfirmado();
  }
  confirmarDesactivacion(): void { if (this.pendingDeactivate() && !this.form.controls.active.value) this.guardarConfirmado(); }
  private guardarConfirmado(): void {
    const data = this.form.getRawValue(), id = this.selectedId();
    this.saving.set(true); this.saveError.set('');
    const op = id ? this.api.updateTeam(id, { name: data.name, active: data.active })
      : this.api.createTeam({ departmentId: data.departmentId, name: data.name });
    op.subscribe({
      next: () => {
        this.saving.set(false); this.nuevo(); this.success.set(id ? 'Equipo actualizado.' : 'Equipo creado.'); this.cargar();
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false); this.saveError.set(err.status === 409 ? 'Ya existe un equipo con ese nombre en el área.'
          : err.status === 403 ? 'No tenés permiso para cambiar este equipo.' : 'No se pudo guardar el equipo.');
      },
    });
  }
}
