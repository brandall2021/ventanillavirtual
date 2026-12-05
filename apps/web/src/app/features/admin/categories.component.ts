import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Category, Department, OrganizationService, Priority } from './organization.service';

@Component({
  selector: 'app-categories',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatCheckboxModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `
    <section class="admin" aria-labelledby="categories-title">
      <p class="eyebrow">Organización · Catálogo local</p>
      <h2 id="categories-title">Categorías de solicitud</h2>
      <p class="intro">Definí categorías para futuras solicitudes. El área y la prioridad son sugerencias, no derivaciones automáticas.</p>
      <div class="columns">
        <div class="catalog">
          <label for="buscar-categoria">Buscar por código o nombre</label>
          <input id="buscar-categoria" class="search" type="search" [value]="query()"
            (input)="buscar($any($event.target).value)" />
          @if (loading()) { <p role="status">Cargando categorías…</p> }
          @if (listError()) {
            <p role="alert" class="error">{{ listError() }} <button mat-button type="button" (click)="cargar()">Reintentar</button></p>
          }
          @if (!loading() && !listError() && !items().length) {
            <p class="empty">No hay categorías para mostrar. Revisá la búsqueda o creá una.</p>
          }
          <ul class="records">
            @for (category of items(); track category.id) {
              <li><div><strong>{{ category.name }}</strong>
                <small>{{ category.code }} · {{ category.defaultPriority }} · {{ category.active ? 'Activa' : 'Inactiva' }}</small></div>
                <button mat-button type="button" (click)="editar(category)" [attr.aria-label]="'Editar ' + category.name">Editar</button>
              </li>
            }
          </ul>
          <nav class="paging" aria-label="Páginas de categorías">
            <span>{{ total() }} categorías</span>
            <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1 || loading()">Anterior</button>
            <span>{{ page() }}</span>
            <button mat-button type="button" (click)="pagina(1)" [disabled]="page()*20 >= total() || loading()">Siguiente</button>
          </nav>
        </div>
        <form class="editor" [formGroup]="form" (ngSubmit)="guardar()">
          <div class="editor-heading"><h3>{{ selectedId() ? 'Editar categoría' : 'Nueva categoría' }}</h3>
            @if (selectedId()) { <button mat-button type="button" (click)="nueva()">Nueva</button> }
          </div>
          @if (selectedId()) { <p class="hint">El código de una categoría no se puede cambiar.</p> }
          @else {
            <mat-form-field appearance="outline"><mat-label>Código</mat-label>
              <input matInput formControlName="code" maxlength="80" autocomplete="off" />
            </mat-form-field>
          }
          <mat-form-field appearance="outline"><mat-label>Nombre</mat-label>
            <input matInput formControlName="name" maxlength="120" />
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Descripción (opcional)</mat-label>
            <textarea matInput formControlName="description" maxlength="1000" rows="2"></textarea>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Prioridad sugerida</mat-label>
            <mat-select formControlName="defaultPriority">
              @for (priority of priorities; track priority) { <mat-option [value]="priority">{{ priority }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Área sugerida (opcional)</mat-label>
            <mat-select formControlName="suggestedDepartmentId">
              <mat-option [value]="null">Sin área sugerida</mat-option>
              @for (area of areas(); track area.id) { <mat-option [value]="area.id">{{ area.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          @if (areaError()) { <p role="alert" class="error">{{ areaError() }} <button mat-button type="button" (click)="cargarAreas(1)">Reintentar</button></p> }
          @if (selectedId()) { <mat-checkbox formControlName="active">Categoría activa</mat-checkbox> }
          @if (pendingDeactivate()) {
            <p role="status" class="hint">¿Desactivar la categoría? No se borrará del catálogo.</p>
            <button mat-button type="button" (click)="confirmarDesactivacion()">Confirmar desactivación</button>
            <button mat-button type="button" (click)="pendingDeactivate.set(false)">Cancelar</button>
          }
          @if (saveError()) { <p role="alert" class="error">{{ saveError() }}</p> }
          @if (success()) { <p role="status" class="success">{{ success() }}</p> }
          <button mat-flat-button type="submit" [disabled]="form.invalid || saving() || !areasReady()">
            {{ saving() ? 'Guardando…' : selectedId() ? 'Guardar cambios' : 'Crear categoría' }}
          </button>
        </form>
      </div>
    </section>
  `,
  styles: [`
    :host{display:block}.admin{color:#163a50}.eyebrow{color:#257b86;font-size:.73rem;font-weight:700;letter-spacing:.13em;text-transform:uppercase}
    h2{font:normal clamp(2.4rem,5vw,3.6rem) Georgia,serif;letter-spacing:-.05em;margin:12px 0}
    h3{font:normal 1.8rem Georgia,serif;margin:0 0 15px}.intro{color:#536775;line-height:1.6;max-width:58ch;margin-bottom:36px}
    .columns{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(290px,1fr);gap:24px;align-items:start}
    .catalog,.editor{background:#fff;border:1px solid #d7e2e7;padding:clamp(20px,3vw,30px);min-width:0}
    label,.hint{display:block;color:#536775;font-size:.82rem;line-height:1.5;margin:0 0 8px}
    .search{box-sizing:border-box;width:100%;min-height:46px;padding:10px 14px;border:1px solid #9bb4bd;border-radius:4px;font:inherit}
    .records{list-style:none;padding:0;margin:20px 0}.records li{display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid #d7e2e7;padding:13px 0}
    .records strong,.records small{display:block;overflow-wrap:anywhere}.records small{color:#607785;margin-top:6px}
    .paging,.editor-heading{display:flex;align-items:center;gap:6px;justify-content:space-between;flex-wrap:wrap}.paging{border-top:1px solid #d7e2e7;padding-top:12px}
    .editor{display:grid;gap:8px}.editor mat-form-field{width:100%}.editor button[type=submit]{min-height:48px}
    .error{background:#fff2f2;color:#a12740;padding:12px;border-left:3px solid #a12740}
    .empty{color:#536775;padding:24px 0}.success{color:#176b59}:focus-visible{outline:3px solid #3892a0;outline-offset:3px}
    @media(max-width:800px){.columns{grid-template-columns:1fr}}
  `],
})
export class CategoriesComponent implements OnInit {
  private readonly api = inject(OrganizationService);
  readonly priorities: Priority[] = ['BAJA', 'NORMAL', 'ALTA', 'URGENTE'];
  readonly items = signal<Category[]>([]);
  readonly areas = signal<Department[]>([]);
  readonly areasReady = signal(false);
  readonly areaError = signal('');
  readonly page = signal(1);
  readonly total = signal(0);
  readonly query = signal('');
  readonly loading = signal(false);
  readonly listError = signal('');
  readonly selectedId = signal<string | null>(null);
  readonly pendingDeactivate = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly success = signal('');
  readonly form = new FormGroup({
    code: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^[A-Z][A-Z0-9_]*$/), Validators.maxLength(80)] }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
    description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(1000) }),
    suggestedDepartmentId: new FormControl<string | null>(null),
    defaultPriority: new FormControl<Priority>('NORMAL', { nonNullable: true, validators: Validators.required }),
    active: new FormControl(true, { nonNullable: true }),
  });
  private listRequest = 0;

  ngOnInit(): void { this.cargar(); this.cargarAreas(1); }
  cargar(): void {
    const marker = ++this.listRequest;
    this.loading.set(true); this.listError.set('');
    this.api.categories(this.page(), 20, this.query()).subscribe({
      next: (result) => {
        if (marker !== this.listRequest) return;
        this.items.set(result.items); this.total.set(result.total); this.loading.set(false);
      },
      error: () => {
        if (marker !== this.listRequest) return;
        this.listError.set('No se pudieron cargar las categorías. Intentá nuevamente.'); this.loading.set(false);
      },
    });
  }
  cargarAreas(page: number): void {
    if (page === 1) { this.areasReady.set(false); this.areas.set([]); }
    this.areaError.set('');
    this.api.departments(page, 50, '', true).subscribe({
      next: (response) => {
        this.areas.update((current) => page === 1 ? response.items : [...current, ...response.items]);
        if (page * 50 < response.total) this.cargarAreas(page + 1);
        else this.areasReady.set(true);
      },
      error: () => this.areaError.set('No se pudieron cargar todas las áreas.'),
    });
  }
  buscar(q: string): void { this.query.set(q); this.page.set(1); this.cargar(); }
  pagina(delta: number): void { this.page.update((n) => Math.max(1, n + delta)); this.cargar(); }
  editar(item: Category): void {
    this.selectedId.set(item.id); this.pendingDeactivate.set(false);
    this.saveError.set(''); this.success.set('');
    this.form.setValue({
      code: item.code, name: item.name, description: item.description ?? '',
      suggestedDepartmentId: item.suggestedDepartmentId,
      defaultPriority: item.defaultPriority, active: item.active,
    });
  }
  nueva(): void { this.selectedId.set(null); this.form.reset(); this.pendingDeactivate.set(false); this.saveError.set(''); this.success.set(''); }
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
    const value = this.form.getRawValue(), id = this.selectedId();
    this.saving.set(true); this.saveError.set('');
    const operation = id
      ? this.api.updateCategory(id, {
        name: value.name, description: value.description || null,
        suggestedDepartmentId: value.suggestedDepartmentId, defaultPriority: value.defaultPriority, active: value.active,
      })
      : this.api.createCategory({
        code: value.code, name: value.name, description: value.description || null,
        suggestedDepartmentId: value.suggestedDepartmentId, defaultPriority: value.defaultPriority,
      });
    operation.subscribe({
      next: () => {
        this.saving.set(false); this.nueva();
        this.success.set(id ? 'Categoría actualizada.' : 'Categoría creada.'); this.cargar();
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        this.saveError.set(err.status === 409 ? 'Ya existe una categoría con ese código o el área no está activa.'
          : err.status === 403 ? 'No tenés permiso para cambiar esta categoría.' : 'No se pudo guardar la categoría.');
      },
    });
  }
}
