import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, InjectionToken, isDevMode, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { AuthService } from '../../core/auth.service';
import { Department, InternalUser, OrganizationService, RoleCode } from './organization.service';

export const PROVISIONING_ENABLED = new InjectionToken<boolean>('PROVISIONING_ENABLED', {
  providedIn: 'root',
  factory: () => isDevMode(),
});

@Component({
  selector: 'app-users',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatCheckboxModule],
  template: `
    <section aria-labelledby="users-title" class="admin">
      <p class="eyebrow">Organización · Gestión local</p>
      <h2 id="users-title">Personas con acceso</h2>
      <p class="intro">Administrá las cuentas internas, sus roles y las áreas en las que trabajan.</p>
      <div class="columns">
        <div class="catalog">
          <label for="buscar-usuario">Buscar por nombre o correo</label>
          <input id="buscar-usuario" class="search" type="search" [value]="query()" (input)="buscar($any($event.target).value)" />
          @if (loading()) { <p role="status">Cargando usuarios…</p> }
          @if (listError()) { <p role="alert" class="error">{{ listError() }}</p> }
          @if (!loading() && !listError() && items().length === 0) {
            <p class="empty">No hay usuarios para mostrar. Revisá la búsqueda o creá una cuenta nueva.</p>
          }
          <ul class="record-list">
            @for (user of items(); track user.id) {
              <li><div><strong>{{ user.firstName }} {{ user.lastName }}</strong>
                  <small>{{ user.email }} · {{ user.roles.join(', ') }} · {{ user.active ? 'Activo' : 'Inactivo' }}</small>
                </div>
                <button mat-button type="button" (click)="editar(user)" [attr.aria-label]="'Editar ' + user.email">Editar</button>
              </li>
            }
          </ul>
          <nav class="paging" aria-label="Páginas de usuarios">
            <span>{{ total() }} usuarios</span>
            <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1 || loading()">Anterior</button>
            <span>{{ page() }}</span>
            <button mat-button type="button" (click)="pagina(1)" [disabled]="page()*20 >= total() || loading()">Siguiente</button>
          </nav>
        </div>
        @if (selectedId() || canProvision) {
        <form class="editor" [formGroup]="form" (ngSubmit)="guardar()">
          <div class="editor-heading"><h3>{{ selectedId() ? 'Editar persona' : 'Nueva cuenta' }}</h3>
            @if (selectedId() && canProvision) { <button mat-button type="button" (click)="nueva()">Nueva</button> }
          </div>
          @if (!selectedId()) { <p class="hint">La contraseña es opcional: sin contraseña, la persona ingresa con Google.</p> }
          <mat-form-field appearance="outline"><mat-label>Nombre</mat-label>
            <input matInput formControlName="firstName" maxlength="100" autocomplete="off" />
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Apellido</mat-label>
            <input matInput formControlName="lastName" maxlength="100" autocomplete="off" />
          </mat-form-field>
          @if (!selectedId()) {
            <mat-form-field appearance="outline"><mat-label>Correo institucional</mat-label>
              <input matInput type="email" formControlName="email" maxlength="254" autocomplete="off" />
            </mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Contraseña local (opcional)</mat-label>
              <input matInput type="password" formControlName="password" autocomplete="new-password" />
            </mat-form-field>
          } @else {
            <p class="hint">Cuenta: {{ selectedEmail() }}. No se puede cambiar el correo desde aquí.</p>
            <mat-checkbox formControlName="active">Cuenta activa</mat-checkbox>
          }
          @if (!areasReady() && !areaError()) { <p role="status">Cargando áreas para asignar membresías…</p> }
          @if (areaError()) { <p role="alert" class="error">{{ areaError() }}</p> }
          <mat-form-field appearance="outline"><mat-label>Áreas asignadas</mat-label>
            <mat-select multiple formControlName="departmentIds">
              @for (area of areas(); track area.id) {
                <mat-option [value]="area.id">{{ area.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          @if (esSuperadmin()) {
            <mat-form-field appearance="outline"><mat-label>Rol</mat-label>
              <mat-select [formControl]="role">
                @for (code of roleOptions; track code) { <mat-option [value]="code">{{ code }}</mat-option> }
              </mat-select>
            </mat-form-field>
            @if (selectedId()) {
              <button mat-button type="button" [disabled]="saving() || role.value === selectedRole()" (click)="cambiarRol()">
                Cambiar rol
              </button>
            }
          } @else if (selectedId()) {
            <p class="hint">Rol actual: {{ selectedRole() }}. Solo SUPERADMIN puede cambiar roles.</p>
          }
          @if (saveError()) { <p role="alert" class="error">{{ saveError() }}</p> }
          @if (success()) { <p role="status" class="success">{{ success() }}</p> }
          <button mat-flat-button type="submit" [disabled]="form.invalid || saving() || !areasReady() || !!areaError()">
            {{ saving() ? 'Guardando…' : selectedId() ? 'Guardar cambios' : 'Crear cuenta' }}
          </button>
        </form>
        } @else {
          <p class="empty">El alta de cuentas está deshabilitada hasta definir la entrega institucional de credenciales. Podés editar cuentas existentes.</p>
        }
      </div>
    </section>
  `,
  styles: [`
    :host { display:block; } .admin { color:#163a50; } .eyebrow { color:#257b86; font-size:.73rem; font-weight:700; letter-spacing:.13em; text-transform:uppercase; }
    h2 { font:normal clamp(2.4rem,5vw,3.6rem) Georgia,serif; letter-spacing:-.05em; margin:12px 0; }
    .intro { color:#536775; line-height:1.6; max-width:58ch; margin-bottom:36px; }
    .columns { display:grid; grid-template-columns:minmax(0,1.25fr) minmax(290px,1fr); gap:24px; align-items:start; }
    .catalog,.editor { background:#fff; border:1px solid #d7e2e7; padding:clamp(20px,3vw,30px); min-width:0; }
    label,.hint { display:block; font-size:.82rem; color:#536775; margin:0 0 8px; line-height:1.5; }
    .search { box-sizing:border-box; width:100%; min-height:46px; padding:10px 14px; border:1px solid #9bb4bd; border-radius:4px; font:inherit; }
    .record-list { list-style:none; padding:0; margin:20px 0 0; }
    .record-list li { display:flex; align-items:center; justify-content:space-between; border-top:1px solid #d7e2e7; padding:13px 0; gap:12px; }
    .record-list strong,.record-list small { display:block; overflow-wrap:anywhere; }
    .record-list small { color:#607785; margin-top:6px; } .paging { display:flex; flex-wrap:wrap; align-items:center; gap:6px; border-top:1px solid #d7e2e7; padding-top:12px; }
    .editor { display:grid; gap:8px; } .editor-heading { display:flex; align-items:center; justify-content:space-between; }
    h3 { font:normal 1.8rem Georgia,serif; margin:0 0 15px; }
    mat-form-field { width:100%; } button[type=submit] { min-height:48px; }
    .empty { color:#536775; line-height:1.6; padding:24px 0; }
    .error { background:#fff2f2; color:#a12740; padding:12px; border-left:3px solid #a12740; }
    .success { color:#176b59; } :focus-visible { outline:3px solid #3892a0; outline-offset:3px; }
    @media(max-width:800px) { .columns { grid-template-columns:1fr; } }
  `],
})
export class UsersComponent implements OnInit {
  private readonly api = inject(OrganizationService);
  private readonly auth = inject(AuthService);
  readonly canProvision = inject(PROVISIONING_ENABLED);
  readonly roleOptions: RoleCode[] = ['OPERADOR', 'RESPONSABLE_AREA', 'ADMIN_FACE', 'SUPERADMIN'];
  readonly role = new FormControl<RoleCode>('OPERADOR', { nonNullable: true });
  readonly items = signal<InternalUser[]>([]);
  readonly areas = signal<Department[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly query = signal('');
  readonly loading = signal(false);
  readonly listError = signal('');
  readonly areaError = signal('');
  readonly areasReady = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly selectedEmail = signal('');
  readonly selectedRole = signal<RoleCode>('OPERADOR');
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly success = signal('');
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    firstName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    lastName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.pattern(/^$|^.{12,}$/), Validators.maxLength(512)] }),
    departmentIds: new FormControl<string[]>([], { nonNullable: true }),
    active: new FormControl(true, { nonNullable: true }),
  });
  private listRequest = 0;

  esSuperadmin(): boolean { return this.auth.currentUser()?.roles?.includes('SUPERADMIN') ?? false; }
  ngOnInit(): void { this.cargar(); this.cargarAreas(1); }
  cargar(): void {
    const request = ++this.listRequest;
    this.loading.set(true); this.listError.set('');
    this.api.users(this.page(), 20, this.query()).subscribe({
      next: (response) => {
        if (request !== this.listRequest) return;
        this.items.set(response.items); this.total.set(response.total); this.loading.set(false);
      },
      error: () => {
        if (request !== this.listRequest) return;
        this.listError.set('No se pudieron cargar los usuarios. Reintentá la búsqueda.'); this.loading.set(false);
      },
    });
  }
  private cargarAreas(page: number): void {
    this.areaError.set('');
    this.api.departments(page, 50, '', true).subscribe({
      next: (response) => {
        this.areas.update((current) => page === 1 ? response.items : [...current, ...response.items]);
        if (page * 50 < response.total) this.cargarAreas(page + 1);
        else this.areasReady.set(true);
      },
      error: () => this.areaError.set('No se pudieron cargar las áreas. Reintentá la página antes de asignar membresías.'),
    });
  }
  buscar(q: string): void { this.query.set(q); this.page.set(1); this.cargar(); }
  pagina(delta: number): void { this.page.update((current) => Math.max(1, current + delta)); this.cargar(); }
  editar(user: InternalUser): void {
    this.selectedId.set(user.id); this.selectedEmail.set(user.email);
    this.selectedRole.set(user.roles[0] ?? 'OPERADOR');
    this.role.setValue(this.selectedRole());
    this.saveError.set(''); this.success.set('');
    this.form.controls.password.clearValidators();
    this.form.controls.email.clearValidators();
    this.form.setValue({
      email: user.email, firstName: user.firstName ?? '', lastName: user.lastName ?? '',
      password: '', departmentIds: user.departmentIds, active: user.active,
    });
    this.form.controls.password.updateValueAndValidity();
    this.form.controls.email.updateValueAndValidity();
  }
  nueva(): void {
    this.selectedId.set(null); this.selectedEmail.set(''); this.selectedRole.set('OPERADOR');
    this.role.setValue('OPERADOR');
    this.form.controls.password.setValidators([Validators.pattern(/^$|^.{12,}$/), Validators.maxLength(512)]);
    this.form.controls.email.setValidators([Validators.required, Validators.email]);
    this.form.reset(); this.form.controls.password.updateValueAndValidity(); this.form.controls.email.updateValueAndValidity();
    this.saveError.set(''); this.success.set('');
  }
  guardar(): void {
    if (!this.selectedId() && !this.canProvision) return;
    if (this.saving() || this.form.invalid || !this.areasReady() || this.areaError()) {
      this.form.markAllAsTouched(); return;
    }
    this.saving.set(true); this.saveError.set(''); this.success.set('');
    const value = this.form.getRawValue();
    const selectedId = this.selectedId();
    const password = value.password;
    const operation = selectedId
      ? this.api.updateUser(selectedId, {
        firstName: value.firstName, lastName: value.lastName, active: value.active, departmentIds: value.departmentIds,
      })
      : this.api.createUser({
        email: value.email, firstName: value.firstName, lastName: value.lastName,
        ...(password ? { password } : {}),
        departmentIds: value.departmentIds,
        ...(this.esSuperadmin() ? { role: this.role.value } : {}),
      });
    operation.subscribe({
      next: () => this.guardado(!!selectedId),
      error: (response: HttpErrorResponse) => this.errorGuardar(response),
    });
  }
  cambiarRol(): void {
    const id = this.selectedId();
    if (!id || !this.esSuperadmin() || this.role.value === this.selectedRole() || this.saving()) return;
    this.saving.set(true); this.saveError.set(''); this.success.set('');
    this.api.changeRole(id, this.role.value).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.selectedRole.set(user.roles[0] ?? this.role.value);
        this.success.set('Rol actualizado.');
        this.cargar();
      },
      error: (response: HttpErrorResponse) => this.errorGuardar(response),
    });
  }
  private guardado(editado: boolean): void {
    this.saving.set(false); this.nueva();
    this.success.set(editado ? 'Cambios guardados.' : 'Cuenta creada.');
    this.cargar();
  }
  private errorGuardar(response: HttpErrorResponse): void {
    this.saving.set(false);
    this.saveError.set(response.status === 409 ? 'Ya existe una cuenta con esos datos o debe quedar un SUPERADMIN activo.'
      : response.status === 403 ? 'No tenés permiso para hacer este cambio.'
        : 'No se pudieron guardar los cambios. Revisá los datos e intentá nuevamente.');
  }
}
