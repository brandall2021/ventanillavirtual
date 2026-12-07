import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { Channel, Priority, RequestOptions, RequestService } from './request.service';

@Component({
  selector: 'app-request-create',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, RouterLink],
  template: `
    <section class="create" aria-labelledby="create-title">
      <a routerLink="/solicitudes" class="back">← Volver a la bandeja</a>
      <p class="eyebrow">Nueva gestión · Registro manual</p>
      <h1 id="create-title">Crear solicitud</h1>
      <p class="intro">El número de seguimiento se asigna al guardar. Completá solo los datos necesarios para gestionar el trámite.</p>
      @if (optionsError()) {
        <p role="alert" class="error">{{ optionsError() }}
          <button mat-button type="button" (click)="cargarOpciones()">Reintentar</button></p>
      }
      <form [formGroup]="form" (ngSubmit)="guardar()">
        <div class="fields">
          <mat-form-field appearance="outline"><mat-label>Título</mat-label>
            <input matInput formControlName="title" maxlength="160" required>
            @if (form.controls.title.invalid && form.controls.title.touched) { <mat-error>Ingresá un título.</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Área responsable</mat-label>
            <mat-select formControlName="departmentId" required>
              @for (area of options()?.departments ?? []; track area.id) { <mat-option [value]="area.id">{{ area.name }}</mat-option> }
            </mat-select>
            @if (form.controls.departmentId.invalid && form.controls.departmentId.touched) { <mat-error>Seleccioná un área.</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline" class="full"><mat-label>Descripción</mat-label>
            <textarea matInput formControlName="description" maxlength="4000" rows="5" required></textarea>
            @if (form.controls.description.invalid && form.controls.description.touched) { <mat-error>Describí la solicitud.</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Categoría (opcional)</mat-label>
            <mat-select formControlName="categoryId">
              <mat-option value="">Sin categoría</mat-option>
              @for (category of options()?.categories ?? []; track category.id) { <mat-option [value]="category.id">{{ category.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Prioridad</mat-label>
            <mat-select formControlName="priority">
              @for (item of priorities; track item) { <mat-option [value]="item">{{ item }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Canal (si se conoce)</mat-label>
            <mat-select formControlName="channel">
              <mat-option value="">Sin informar</mat-option>
              @for (item of channels; track item) { <mat-option [value]="item">{{ item }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Nombre de contacto (opcional)</mat-label>
            <input matInput formControlName="contactName" maxlength="160">
          </mat-form-field>
          <mat-form-field appearance="outline"><mat-label>Correo de contacto (opcional)</mat-label>
            <input matInput formControlName="contactEmail" type="email" maxlength="254">
            @if (form.controls.contactEmail.invalid && form.controls.contactEmail.touched) { <mat-error>Ingresá un correo válido.</mat-error> }
          </mat-form-field>
        </div>
        @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
        <button mat-flat-button type="submit" [disabled]="saving() || !options()">
          {{ saving() ? 'Guardando…' : 'Crear solicitud' }}
        </button>
      </form>
    </section>
  `,
  styles: [`
    .create{max-width:850px;color:#163a50}.back{color:#257b86;text-decoration:none}.eyebrow{font-size:.74rem;letter-spacing:.12em;text-transform:uppercase;color:#257b86;font-weight:700;margin-top:36px}
    h1{font:normal clamp(2.8rem,5vw,4rem) Georgia,serif;letter-spacing:-.05em;margin:12px 0}
    .intro{max-width:64ch;color:#607785;line-height:1.6;margin-bottom:32px}
    form{background:white;border:1px solid #d7e2e7;padding:clamp(20px,4vw,40px)}.fields{display:grid;grid-template-columns:1fr 1fr;gap:12px 22px}
    mat-form-field{width:100%}.full{grid-column:1/-1}.error{color:#a12740}button[type=submit]{min-height:48px}
    :focus-visible{outline:3px solid #3892a0;outline-offset:3px}
    @media(max-width:650px){.fields{grid-template-columns:1fr}}
  `],
})
export class RequestCreateComponent implements OnInit {
  private readonly api = inject(RequestService);
  private readonly router = inject(Router);
  readonly priorities: Priority[] = ['BAJA','NORMAL','ALTA','URGENTE'];
  readonly channels: Channel[] = ['PRESENCIAL','TELEFONO','EMAIL','WEB'];
  readonly options = signal<RequestOptions | null>(null);
  readonly optionsError = signal('');
  readonly error = signal('');
  readonly saving = signal(false);
  readonly form = new FormGroup({
    title: new FormControl('', { nonNullable:true, validators:[Validators.required,Validators.maxLength(160),Validators.pattern(/\S/)] }),
    description: new FormControl('', { nonNullable:true, validators:[Validators.required,Validators.maxLength(4000),Validators.pattern(/\S/)] }),
    departmentId: new FormControl('', { nonNullable:true, validators:Validators.required }),
    categoryId: new FormControl('', { nonNullable:true }),
    priority: new FormControl<Priority>('NORMAL', { nonNullable:true }),
    channel: new FormControl('', { nonNullable:true }),
    contactName: new FormControl('', { nonNullable:true, validators:Validators.maxLength(160) }),
    contactEmail: new FormControl('', { nonNullable:true, validators:[Validators.email,Validators.maxLength(254)] }),
  });
  ngOnInit(): void { this.cargarOpciones(); }
  cargarOpciones(): void {
    this.optionsError.set('');
    this.api.options().subscribe({
      next: (options) => this.options.set(options),
      error: () => this.optionsError.set('No se pudieron cargar las áreas y categorías.'),
    });
  }
  guardar(): void {
    if (this.form.invalid || !this.options() || this.saving()) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    this.saving.set(true); this.error.set('');
    this.api.create({
      title:v.title.trim(), description:v.description.trim(), departmentId:v.departmentId, priority:v.priority,
      ...(v.categoryId ? { categoryId:v.categoryId } : {}),
      ...(v.channel ? { channel:v.channel as Channel } : {}),
      ...(v.contactName.trim() ? { contactName:v.contactName.trim() } : {}),
      ...(v.contactEmail.trim() ? { contactEmail:v.contactEmail.trim() } : {}),
    }).subscribe({
      next: (item) => { this.saving.set(false); void this.router.navigate(['/solicitudes', item.id]); },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        this.error.set(err.status === 409 ? 'No se pudo crear: el área o la categoría ya no está disponible.'
          : err.status === 403 ? 'No tenés permiso para crear solicitudes en esta área.'
          : 'No se pudo crear la solicitud. Revisá los campos e intentá nuevamente.');
      },
    });
  }
}
