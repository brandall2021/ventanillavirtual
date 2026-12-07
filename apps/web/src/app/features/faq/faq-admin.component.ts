import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatOptionModule } from '@angular/material/core';
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { FaqAnswer, FaqCategory, FaqQuestion, FaqQuestionDetail, FaqService } from './faq.service';

@Component({
  selector: 'app-faq-admin',
  standalone: true,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatOptionModule, MatSelectModule],
  template: `
    <section class="admin" aria-labelledby="faq-admin-title">
      <p class="eyebrow">Conocimiento · Revisión interna</p><h1 id="faq-admin-title">Administrar FAQ</h1>
      <p class="intro">Una persona redacta y otra aprueba. Publicar es un paso separado. Solo se muestra contenido aprobado y vigente en la consulta interna.</p>
      @if (error()) { <p role="alert">{{ error() }} <button mat-button type="button" (click)="recargar()">Reintentar</button></p> }
      @if (notice()) { <p role="status">{{ notice() }}</p> }
      <div class="columns">
        <section class="panel" aria-labelledby="category-title">
          <h2 id="category-title">Categorías FAQ</h2>
          @if (loadingCategories()) { <p>Cargando categorías…</p> }
          @if (!loadingCategories() && !categories().length) { <p>No hay categorías FAQ todavía.</p> }
          <ul>@for (category of categories(); track category.id) {
            <li><span>{{ category.name }} · {{ category.active ? 'Activa' : 'Inactiva' }}</span>
              <button mat-button type="button" (click)="editarCategoria(category)">Editar</button></li>
          }</ul>
          <form [formGroup]="categoryForm" (ngSubmit)="guardarCategoria()">
            <h3>{{ categoryId() ? 'Editar categoría FAQ' : 'Nueva categoría FAQ' }}</h3>
            @if (categoryId()) { <button mat-button type="button" (click)="nuevaCategoria()">Nueva categoría</button> }
            <mat-form-field appearance="outline"><mat-label>Nombre</mat-label><input matInput maxlength="120" formControlName="name"></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Descripción (opcional)</mat-label><textarea matInput maxlength="1000" formControlName="description"></textarea></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Orden</mat-label><input matInput type="number" min="0" max="999999" formControlName="displayOrder"></mat-form-field>
            <button mat-flat-button type="submit" [disabled]="categoryForm.invalid || busy()">{{ categoryId() ? 'Guardar categoría' : 'Crear categoría' }}</button>
            @if (categoryId()) {
              @if (pendingAction() === 'deactivate-category') {
                <p>¿Desactivar la categoría? Sus respuestas dejarán de mostrarse.</p>
                <button mat-button type="button" (click)="cambiarCategoriaActiva()">Confirmar desactivación</button>
                <button mat-button type="button" (click)="pendingAction.set(null)">Cancelar</button>
              } @else {
                <button mat-button type="button" (click)="cambiarCategoriaActiva()">
                  {{ selectedCategoryActive() ? 'Desactivar categoría' : 'Activar categoría' }}</button>
              }
            }
          </form>
        </section>
        <section class="panel" aria-labelledby="questions-title">
          <h2 id="questions-title">Preguntas y versiones</h2>
          <label for="faq-admin-search">Buscar pregunta</label>
          <input class="search" id="faq-admin-search" type="search" [value]="query()" (input)="buscar($any($event.target).value)">
          @if (loadingQuestions()) { <p>Cargando preguntas…</p> }
          @if (!loadingQuestions() && !questions().length) { <p>No hay preguntas FAQ para mostrar.</p> }
          <ul>@for (item of questions(); track item.id) {
            <li><div><strong>{{ item.question }}</strong><small>{{ item.status }} · {{ item.publicationChannel }}</small></div>
              <button mat-button type="button" (click)="seleccionar(item.id)">Abrir</button></li>
          }</ul>
          <nav aria-label="Páginas de preguntas">
            <button mat-button type="button" (click)="pagina(-1)" [disabled]="page() === 1">Anterior</button>
            {{ page() }} / {{ total() }}
            <button mat-button type="button" (click)="pagina(1)" [disabled]="page()*20 >= total()">Siguiente</button>
          </nav>
          <form [formGroup]="questionForm" (ngSubmit)="guardarPregunta()">
            <h3>{{ editingQuestionId() ? 'Editar pregunta en borrador' : 'Nueva pregunta' }}</h3>
            @if (editingQuestionId()) { <button mat-button type="button" (click)="nuevaPregunta()">Cancelar edición</button> }
            <mat-form-field appearance="outline"><mat-label>Categoría FAQ</mat-label>
              <mat-select formControlName="categoryId">@for (category of categories(); track category.id) {
                @if (category.active) { <mat-option [value]="category.id">{{ category.name }}</mat-option> }
              }</mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Pregunta</mat-label><textarea matInput maxlength="500" formControlName="question"></textarea></mat-form-field>
            <mat-form-field appearance="outline"><mat-label>Palabras clave (separadas por coma)</mat-label>
              <input matInput formControlName="keywords">
            </mat-form-field>
            <button mat-flat-button type="submit" [disabled]="questionForm.invalid || busy()">
              {{ editingQuestionId() ? 'Guardar pregunta' : 'Crear pregunta' }}
            </button>
          </form>
        </section>
      </div>
      @if (detail(); as selected) {
        <section class="panel detail" aria-labelledby="detail-title">
          <h2 id="detail-title">{{ selected.question }}</h2><p>Estado: {{ selected.status }} · Canal: INTERNO</p>
          @if (selected.status === 'BORRADOR' && selected.answers.length === 0) {
            <button mat-button type="button" (click)="editarPregunta()">Editar pregunta en borrador</button>
          }
          @if (pendingAction() === 'deactivate-question') {
            <p>¿Desactivar la pregunta? Dejará de mostrarse en la consulta interna.</p>
            <button mat-button type="button" (click)="cambiarPreguntaActiva()">Confirmar desactivación</button>
            <button mat-button type="button" (click)="pendingAction.set(null)">Cancelar</button>
          } @else {
            <button mat-button type="button" (click)="cambiarPreguntaActiva()">
              {{ selected.active ? 'Desactivar pregunta' : 'Activar pregunta' }}</button>
          }
          @if (selected.status === 'PUBLICADA') {
            @if (pendingAction() === 'unpublish') {
              <p>¿Retirar esta pregunta de la consulta interna?</p>
              <button mat-button type="button" (click)="retirar()">Confirmar retiro</button>
              <button mat-button type="button" (click)="pendingAction.set(null)">Cancelar</button>
            } @else { <button mat-button type="button" (click)="pendingAction.set('unpublish')">Retirar publicación</button> }
          }
          <form [formGroup]="answerForm" (ngSubmit)="crearRespuesta()">
            <h3>Nueva versión de respuesta</h3>
            <mat-form-field appearance="outline"><mat-label>Texto de respuesta</mat-label>
              <textarea matInput formControlName="body" maxlength="8000" rows="4"></textarea>
            </mat-form-field>
            <button mat-flat-button type="submit" [disabled]="answerForm.invalid || busy() || !selected.active">Guardar borrador</button>
          </form>
          <ol>@for (answer of selected.answers; track answer.id) {
            <li class="version"><h3>Versión {{ answer.version }}</h3><p class="answer">{{ answer.body }}</p>
              <p>Autor: {{ answer.authoredBy }} · {{ localDate(answer.authoredAt) }}</p>
              @if (answer.approvedBy) { <p>Aprobador: {{ answer.approvedBy }} · {{ localDate(answer.approvedAt) }}</p> }
              @if (answer.validFrom || answer.validUntil) {
                <p>Vigencia: {{ localDate(answer.validFrom) }} — {{ localDate(answer.validUntil) }}</p>
              }
              @if (!answer.approvedAt && answer.authoredBy !== auth.currentUser()?.id) {
                @if (pendingAction() === 'approve:' + answer.id) {
                  <label for="valid-from">Vigente desde (UTC opcional, AAAA-MM-DDTHH:mm:ssZ)</label>
                  <input id="valid-from" type="text" placeholder="2026-12-07T12:00:00Z" [value]="validFrom()" (input)="validFrom.set($any($event.target).value)">
                  <label for="valid-until">Vigente hasta (UTC opcional, AAAA-MM-DDTHH:mm:ssZ)</label>
                  <input id="valid-until" type="text" placeholder="2026-12-08T12:00:00Z" [value]="validUntil()" (input)="validUntil.set($any($event.target).value)">
                  <button mat-button type="button" (click)="aprobar(answer.id)">Confirmar aprobación</button>
                  <button mat-button type="button" (click)="pendingAction.set(null)">Cancelar</button>
                } @else { <button mat-button type="button" (click)="confirmarAprobacion(answer.id)">Aprobar versión</button> }
              }
              @if (answer.approvedAt && selected.publishedAnswerId !== answer.id) {
                @if (pendingAction() === 'publish:' + answer.id) {
                  <p>¿Publicar esta versión en la consulta interna?</p>
                  <button mat-button type="button" (click)="publicar(answer.id)">Confirmar publicación</button>
                  <button mat-button type="button" (click)="pendingAction.set(null)">Cancelar</button>
                } @else { <button mat-button type="button" (click)="confirmarPublicacion(answer.id)">Publicar versión</button> }
              }
               @if (selected.publishedAnswerId === answer.id) {
                 <strong>Versión publicada</strong>
                 @if (isExpired(answer.validUntil)) {
                   <p>Vencida: ya no se muestra en la consulta interna</p>
                 }
               }
            </li>
          }</ol>
        </section>
      }
    </section>
  `,
  styles: [`
    :host{display:block;color:#163a50}.eyebrow,small{font:700 .72rem Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#257b86}
    h1{font:normal clamp(2.4rem,5vw,3.8rem) Georgia,serif;letter-spacing:-.04em;margin:10px 0}
    h2{font:normal 1.9rem Georgia,serif;margin:0 0 20px}.intro{color:#536775;max-width:70ch;line-height:1.6;margin-bottom:32px}
    .columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.panel{background:white;border:1px solid #d7e2e7;padding:clamp(20px,3vw,30px);min-width:0}
    .detail{margin-top:20px;border-top:4px solid #3892a0}ul{list-style:none;margin:15px 0;padding:0}
    ul li{display:flex;justify-content:space-between;align-items:center;border-top:1px solid #d7e2e7;gap:12px;padding:12px 0}
    small{display:block;margin-top:6px}form{display:grid;gap:10px;border-top:1px solid #d7e2e7;padding-top:20px;margin-top:20px}
    mat-form-field{width:100%}.search,input[type=text]{box-sizing:border-box;width:100%;min-height:44px;border:1px solid #9bb4bd;padding:8px;font:inherit}
    .version{padding:18px 0;border-top:1px solid #d7e2e7}.answer{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}
    [role=alert]{background:#fff2f2;color:#a12740;padding:14px}.admin button{min-height:42px}
    :focus-visible{outline:3px solid #3892a0;outline-offset:3px}@media(max-width:850px){.columns{grid-template-columns:1fr}}
  `],
})
export class FaqAdminComponent implements OnInit, OnDestroy {
  private readonly faq = inject(FaqService);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);
  readonly categories = signal<FaqCategory[]>([]);
  readonly questions = signal<FaqQuestion[]>([]);
  readonly detail = signal<FaqQuestionDetail | null>(null);
  readonly categoryId = signal<string | null>(null);
  readonly selectedCategoryActive = signal(true);
  readonly page = signal(1);
  readonly total = signal(0);
  readonly query = signal('');
  readonly loadingCategories = signal(false);
  readonly loadingQuestions = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly pendingAction = signal<string | null>(null);
  readonly editingQuestionId = signal<string | null>(null);
  readonly validFrom = signal('');
  readonly validUntil = signal('');
  readonly categoryForm = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(120)] }),
    description: new FormControl('', { nonNullable: true, validators: Validators.maxLength(1000) }),
    displayOrder: new FormControl(0, { nonNullable: true, validators: [Validators.min(0), Validators.max(999999)] }),
  });
  readonly questionForm = new FormGroup({
    categoryId: new FormControl('', { nonNullable: true, validators: Validators.required }),
    question: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(500)] }),
    keywords: new FormControl('', { nonNullable: true }),
  });
  readonly answerForm = new FormGroup({
    body: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(8000)] }),
  });
  private categoryToken = 0;
  private listToken = 0;
  private detailToken = 0;
  ngOnInit(): void { this.cargarCategorias(); this.cargarPreguntas(); }
  ngOnDestroy(): void { this.categoryToken++; this.listToken++; this.detailToken++; this.detail.set(null); }
  localDate(iso: string | null): string {
    return iso ? new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short',
      timeZone: 'America/Argentina/Tucuman' }).format(new Date(iso)) : 'Sin límite';
  }
  isExpired(validUntil: string | null): boolean {
    return validUntil !== null && Date.parse(validUntil) <= Date.now();
  }
  private fail(error: HttpErrorResponse): void {
    if (error.status === 401 || error.status === 403) {
      this.categoryToken++; this.listToken++; this.detailToken++;
      this.categories.set([]); this.questions.set([]); this.detail.set(null);
      if (error.status === 401) void this.router.navigate(['/login']);
    }
    this.error.set(error.status === 409 ? 'Conflicto: revisá los datos y volvé a intentar sin perder tu edición.'
      : 'No se pudo completar la operación. Reintentá o recargá la página.');
    this.busy.set(false);
  }
  recargar(): void { this.cargarCategorias(); this.cargarPreguntas(); if (this.detail()) this.seleccionar(this.detail()!.id); }
  cargarCategorias(page = 1): void {
    const marker = ++this.categoryToken;
    if (page === 1) { this.categories.set([]); this.loadingCategories.set(true); }
    this.faq.categories(page).subscribe({
      next: (result) => {
        if (marker !== this.categoryToken) return;
        this.categories.update((previous) => page === 1 ? result.items : [...previous, ...result.items]);
        if (page * 50 < result.total) this.cargarCategorias(page + 1);
        else this.loadingCategories.set(false);
      },
      error: (err: HttpErrorResponse) => { if (marker === this.categoryToken) { this.loadingCategories.set(false); this.fail(err); } },
    });
  }
  cargarPreguntas(): void {
    const marker = ++this.listToken;
    this.questions.set([]); this.loadingQuestions.set(true);
    this.faq.questions(this.page(), this.query()).subscribe({
      next: (result) => {
        if (marker !== this.listToken) return;
        this.questions.set(result.items); this.total.set(result.total); this.loadingQuestions.set(false);
      },
      error: (err: HttpErrorResponse) => { if (marker === this.listToken) { this.loadingQuestions.set(false); this.fail(err); } },
    });
  }
  buscar(value: string): void { this.query.set(value); this.page.set(1); this.cargarPreguntas(); }
  pagina(delta: number): void { this.page.update((n) => Math.max(1, n + delta)); this.cargarPreguntas(); }
  seleccionar(id: string): void {
    const marker = ++this.detailToken;
    this.detail.set(null); this.pendingAction.set(null);
    this.faq.question(id).subscribe({
      next: (item) => { if (marker === this.detailToken) this.detail.set(item); },
      error: (err: HttpErrorResponse) => { if (marker === this.detailToken) this.fail(err); },
    });
  }
  editarPregunta(): void {
    const selected = this.detail();
    if (!selected || selected.status !== 'BORRADOR' || selected.answers.length) return;
    this.editingQuestionId.set(selected.id);
    this.questionForm.setValue({
      categoryId: selected.categoryId, question: selected.question, keywords: selected.keywords.join(', '),
    });
  }
  nuevaPregunta(): void { this.editingQuestionId.set(null); this.questionForm.reset(); }
  nuevaCategoria(): void { this.categoryId.set(null); this.categoryForm.reset(); }
  editarCategoria(category: FaqCategory): void {
    this.categoryId.set(category.id); this.selectedCategoryActive.set(category.active);
    this.categoryForm.setValue({ name: category.name, description: category.description ?? '', displayOrder: category.displayOrder });
  }
  guardarCategoria(): void {
    if (this.categoryForm.invalid || this.busy()) { this.categoryForm.markAllAsTouched(); return; }
    this.busy.set(true); this.error.set(''); this.notice.set('');
    const data = this.categoryForm.getRawValue();
    const call = this.categoryId()
      ? this.faq.updateCategory(this.categoryId()!, { name: data.name.trim(), description: data.description, displayOrder: data.displayOrder })
      : this.faq.createCategory({ name: data.name.trim(), description: data.description, displayOrder: data.displayOrder });
    call.subscribe({
      next: () => { this.busy.set(false); this.notice.set('Categoría guardada.'); this.nuevaCategoria(); this.cargarCategorias(); },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  cambiarCategoriaActiva(): void {
    if (!this.categoryId() || this.busy()) return;
    if (this.selectedCategoryActive() && this.pendingAction() !== 'deactivate-category') {
      this.pendingAction.set('deactivate-category'); return;
    }
    this.busy.set(true);
    this.faq.updateCategory(this.categoryId()!, { active: !this.selectedCategoryActive() }).subscribe({
      next: (updated) => {
        this.busy.set(false); this.selectedCategoryActive.set(updated.active);
        this.pendingAction.set(null); this.cargarCategorias(); this.notice.set('Estado de la categoría actualizado.');
      },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  guardarPregunta(): void {
    if (this.questionForm.invalid || this.busy()) { this.questionForm.markAllAsTouched(); return; }
    const data = this.questionForm.getRawValue();
    const keywords = data.keywords.split(',').map((v) => v.trim()).filter(Boolean);
    if (keywords.length > 20 || keywords.some((v) => v.length > 60)) {
      this.error.set('Hasta 20 palabras clave de 60 caracteres cada una.'); return;
    }
    this.busy.set(true); this.error.set('');
    const editingId = this.editingQuestionId();
    const request = editingId
      ? this.faq.updateQuestion(editingId, { categoryId: data.categoryId, question: data.question.trim(), keywords })
      : this.faq.createQuestion({ categoryId: data.categoryId, question: data.question.trim(), keywords });
    request.subscribe({
      next: () => {
        this.busy.set(false); this.nuevaPregunta();
        this.notice.set(editingId ? 'Pregunta actualizada.' : 'Pregunta creada en borrador.');
        if (editingId && this.detail()?.id === editingId) this.seleccionar(editingId);
        this.cargarPreguntas();
      },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  cambiarPreguntaActiva(): void {
    const selected = this.detail();
    if (!selected || this.busy()) return;
    if (selected.active && this.pendingAction() !== 'deactivate-question') {
      this.pendingAction.set('deactivate-question'); return;
    }
    this.busy.set(true);
    this.faq.updateQuestion(selected.id, { active: !selected.active }).subscribe({
      next: () => { this.busy.set(false); this.pendingAction.set(null); this.seleccionar(selected.id); this.cargarPreguntas(); },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  crearRespuesta(): void {
    const selected = this.detail();
    if (!selected || this.answerForm.invalid || this.busy()) { this.answerForm.markAllAsTouched(); return; }
    const selectedToken = this.detailToken;
    this.busy.set(true); this.error.set('');
    this.faq.draft(selected.id, this.answerForm.controls.body.value.trim()).subscribe({
      next: () => {
        this.busy.set(false);
        if (selectedToken !== this.detailToken) return;
        this.answerForm.reset(); this.seleccionar(selected.id);
      },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  confirmarAprobacion(id: string): void { this.pendingAction.set(`approve:${id}`); this.validFrom.set(''); this.validUntil.set(''); }
  aprobar(id: string): void {
    if (this.pendingAction() !== `approve:${id}` || !this.detail() || this.busy()) return;
    const from = this.validFrom(), until = this.validUntil();
    const utc = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/;
    if ((from && (!utc.test(from) || !Number.isFinite(Date.parse(from)))) ||
        (until && (!utc.test(until) || !Number.isFinite(Date.parse(until))))) {
      this.error.set('Las fechas deben estar en UTC y terminar en Z.'); return;
    }
    const validFrom = from || undefined;
    const validUntil = until || undefined;
    if (validFrom && validUntil && Date.parse(validFrom) >= Date.parse(validUntil)) {
      this.error.set('La vigencia final debe ser posterior al inicio.'); return;
    }
    this.busy.set(true); this.error.set('');
    const selectedToken = this.detailToken;
    const questionId = this.detail()!.id;
    this.faq.approve(id, { validFrom, validUntil }).subscribe({
      next: () => {
        this.busy.set(false);
        if (selectedToken === this.detailToken) this.seleccionar(questionId);
        this.cargarPreguntas();
      },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  confirmarPublicacion(id: string): void { this.pendingAction.set(`publish:${id}`); }
  publicar(id: string): void {
    const selected = this.detail();
    if (!selected || this.pendingAction() !== `publish:${id}` || this.busy()) return;
    const selectedToken = this.detailToken;
    this.busy.set(true); this.error.set('');
    this.faq.publish(selected.id, id).subscribe({
      next: () => {
        this.busy.set(false);
        if (selectedToken === this.detailToken) this.seleccionar(selected.id);
        this.cargarPreguntas();
      },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
  retirar(): void {
    const selected = this.detail();
    if (!selected || this.pendingAction() !== 'unpublish' || this.busy()) return;
    const selectedToken = this.detailToken;
    this.busy.set(true); this.error.set('');
    this.faq.unpublish(selected.id).subscribe({
      next: () => {
        this.busy.set(false);
        if (selectedToken === this.detailToken) this.seleccionar(selected.id);
        this.cargarPreguntas();
      },
      error: (err: HttpErrorResponse) => this.fail(err),
    });
  }
}
