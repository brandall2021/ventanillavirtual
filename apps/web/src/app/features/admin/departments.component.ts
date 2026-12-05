import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { Department, OrganizationService } from './organization.service';

@Component({
  selector: 'app-departments',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatCheckboxModule],
  template: `
    <section aria-labelledby="areas-title" class="admin">
      <p class="eyebrow">Organización · Gestión local</p>
      <h2 id="areas-title">Áreas de trabajo</h2>
      <p class="intro">Administrá las áreas que organizan la atención. Solo se muestran datos cargados en esta ventanilla.</p>
      <div class="columns">
        <div class="catalog">
          <label for="buscar-area">Buscar por código o nombre</label>
          <input id="buscar-area" class="search" type="search" [value]="query()" (input)="buscar($any($event.target).value)" />
          @if (loading()) { <p role="status">Cargando áreas…</p> }
          @if (listError()) { <p role="alert" class="error">{{ listError() }}</p> }
          @if (!loading() && !listError() && items().length === 0) { <p class="empty">No hay áreas para mostrar. Revisá la búsqueda o cargá una nueva.</p> }
          <ul class="record-list">
            @for (area of items(); track area.id) {
              <li><div><strong>{{ area.name }}</strong><small>{{ area.code }} · {{ area.active ? 'Activa' : 'Inactiva' }}</small></div>
                <button mat-button type="button" (click)="editar(area)" [attr.aria-label]="'Editar ' + area.name">Editar</button>
              </li>
            }
          </ul>
          <nav class="paging" aria-label="Páginas de áreas">
            <span>{{ total() }} áreas</span>
            <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1 || loading()">Anterior</button>
            <span>{{ page() }}</span>
            <button mat-button type="button" (click)="pagina(1)" [disabled]="page()*20 >= total() || loading()">Siguiente</button>
          </nav>
        </div>
        <form class="editor" [formGroup]="form" (ngSubmit)="guardar()">
          <div class="editor-heading"><h3>{{ selectedId() ? 'Editar área' : 'Nueva área' }}</h3>
            @if (selectedId()) { <button mat-button type="button" (click)="nueva()">Nueva</button> }
          </div>
          @if (selectedId()) { <p class="hint">El código del área no se puede cambiar.</p> }
          @else {
            <mat-form-field appearance="outline"><mat-label>Código</mat-label>
              <input matInput formControlName="code" autocomplete="off" maxlength="40" />
            </mat-form-field>
          }
          <mat-form-field appearance="outline"><mat-label>Nombre</mat-label>
            <input matInput formControlName="name" maxlength="120" />
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Descripción (opcional)</mat-label>
            <textarea matInput formControlName="description" maxlength="500" rows="2"></textarea>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Orden de aparición</mat-label>
            <input matInput type="number" min="0" formControlName="displayOrder" />
          </mat-form-field>
          @if (selectedId()) { <mat-checkbox formControlName="active">Área activa</mat-checkbox> }
          @if (saveError()) { <p role="alert" class="error">{{ saveError() }}</p> }
          @if (success()) { <p role="status" class="success">{{ success() }}</p> }
          <button mat-flat-button type="submit" [disabled]="form.invalid || saving()">
            {{ saving() ? 'Guardando…' : selectedId() ? 'Guardar cambios' : 'Crear área' }}
          </button>
        </form>
      </div>
    </section>
  `,
  styles: [`
    :host { display:block; } .admin { color:#163a50; } .eyebrow { color:#257b86; font-size:.73rem; font-weight:700; letter-spacing:.13em; text-transform:uppercase; }
    h2 { font:normal clamp(2.4rem,5vw,3.6rem) Georgia,serif; letter-spacing:-.05em; margin:12px 0; }
    .intro { color:#536775; line-height:1.6; max-width:58ch; margin-bottom:36px; }
    .columns { display:grid; grid-template-columns:minmax(0,1.25fr) minmax(290px,1fr); gap:24px; align-items:start; }
    .catalog,.editor { background:#fff; border:1px solid #d7e2e7; padding:clamp(20px,3vw,30px); min-width:0; }
    label,.hint { display:block; font-size:.82rem; color:#536775; margin:0 0 8px; }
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
export class DepartmentsComponent implements OnInit {
  private readonly api = inject(OrganizationService);
  readonly items = signal<Department[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly query = signal('');
  readonly loading = signal(false);
  readonly listError = signal('');
  readonly selectedId = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saveError = signal('');
  readonly success = signal('');
  readonly form = new FormGroup({
    code: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]{2,40}$/)] }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(120)] }),
    description: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    displayOrder: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    active: new FormControl(true, { nonNullable: true }),
  });
  private listRequest = 0;

  ngOnInit(): void { this.cargar(); }
  cargar(): void {
    const request = ++this.listRequest;
    this.loading.set(true);
    this.listError.set('');
    this.api.departments(this.page(), 20, this.query()).subscribe({
      next: (response) => {
        if (request !== this.listRequest) return;
        this.items.set(response.items); this.total.set(response.total); this.loading.set(false);
      },
      error: () => {
        if (request !== this.listRequest) return;
        this.listError.set('No se pudieron cargar las áreas. Reintentá la búsqueda.'); this.loading.set(false);
      },
    });
  }
  buscar(q: string): void { this.query.set(q); this.page.set(1); this.cargar(); }
  pagina(delta: number): void { this.page.update((current) => Math.max(1, current + delta)); this.cargar(); }
  editar(area: Department): void {
    this.selectedId.set(area.id);
    this.saveError.set(''); this.success.set('');
    this.form.setValue({
      code: area.code, name: area.name, description: area.description ?? '',
      displayOrder: area.displayOrder, active: area.active,
    });
  }
  nueva(): void { this.selectedId.set(null); this.form.reset(); this.saveError.set(''); this.success.set(''); }
  guardar(): void {
    if (this.saving() || this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true); this.saveError.set(''); this.success.set('');
    const value = this.form.getRawValue();
    const selectedId = this.selectedId();
    const operation = selectedId
      ? this.api.updateDepartment(selectedId, {
        name: value.name, description: value.description, displayOrder: value.displayOrder, active: value.active,
      })
      : this.api.createDepartment({
        code: value.code, name: value.name, description: value.description, displayOrder: value.displayOrder,
      });
    operation.subscribe({
      next: () => {
        this.saving.set(false); this.success.set(selectedId ? 'Cambios guardados.' : 'Área creada.');
        this.selectedId.set(null); this.form.reset(); this.cargar();
      },
      error: (response: HttpErrorResponse) => {
        this.saving.set(false);
        this.saveError.set(response.status === 409 ? 'Ya existe un área con esos datos.' : 'No se pudo guardar el área. Revisá los datos e intentá nuevamente.');
      },
    });
  }
}
