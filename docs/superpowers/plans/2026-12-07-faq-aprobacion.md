# FAQ institucional Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gestionar preguntas frecuentes internas con versiones inmutables, aprobación por otra persona y publicación únicamente de respuestas aprobadas y vigentes.

**Architecture:** Migración PostgreSQL aditiva para categorías FAQ independientes, preguntas y versiones de respuesta; módulo Nest con transacciones, bloqueo de pregunta, permisos y auditoría IDs-only. Angular Material ofrece gestión administrativa y lectura operativa separada, sin publicar hacia Chatwoot ni canales externos.

**Tech Stack:** Node 20, NestJS 11, PostgreSQL 16, TypeORM migrations, Angular 20 Material, Vitest/Supertest.

**Spec:** `docs/superpowers/specs/2026-12-07-faq-aprobacion-design.md`

## Global Constraints

- Solo LOCAL; nunca tocar Chatwoot ni FACE 5433, nunca registrar contenido/PII en audit o logs. No push sin confirmar NUEVA rama destino antes de cada push ni deploy mientras haya bloqueos institucionales/seguridad.
- Base de tests `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test`; no revertir vv_test con fixtures; revert de migración SOLO en BD propia `vv_ops_verify` después de comprobar que todas las tablas están vacías.
- Categoría FAQ ≠ categoría de solicitud. Sin preguntas precargadas ni supuestos de aprobación FACE. Solo canal `INTERNO`, lectura con sesión; sin consulta pública/Chatwoot/IA/documentos fuente.
- Respuesta versionada con cuerpo inmutable; autor != aprobador activo; aprobación y publicación distintas. Lista publicada filtra vigencia al instante SQL, pregunta+categoría activas y aprobación de la versión referida.
- Cada escritura: lock + transacción + audit IDs-only; errores SQL inesperados no filtran query/parameters en logs. Guard Session+Access; Origin en POST/PATCH.

---

### Task 1: Tablas FAQ e integridad de publicación

**Files:** Create `database/migrations/faq.migration.ts`, `apps/api/test/faq-migration.spec.ts`; Modify `apps/api/src/database/data-source.ts`.

**Interfaces:** `FaqMigration2026120700006` crea `faq_categories`, `faq_questions`, `faq_answers` con FK compuesta `(faq_questions.id,published_answer_id)→(faq_answers.question_id,id)`, CHECK de `status='PUBLICADA' ↔ published_answer_id IS NOT NULL`, UNIQUE por `lower(name)` en categoría y `(question_id,version)` en respuestas. `down()` elimina FK primero y tablas en orden answers/questions/categories.

- [x] **Step 1: RED.** Crear prueba SQL real en `apps/api/test/faq-migration.spec.ts` con guard de host/path vv_test, `createDataSource(url).initialize()/runMigrations()`, `to_regclass` de tres tablas y QueryRunner transaccional con fixture propio. Tras insertar dos preguntas y una respuesta de la primera, comprobar rechazo `23503` al publicar segunda con respuesta ajena; `23514` si se marca PUBLICADA sin respuesta; rollback con SAVEPOINT y finalmente transacción completa:
```ts
expect(tables.map((row: { name: string | null }) => row.name))
  .toEqual(['faq_categories', 'faq_questions', 'faq_answers']);
await expect(tx.query("UPDATE faq_questions SET status='PUBLICADA', published_answer_id=$2 WHERE id=$1",
  [otherQuestionId, answerId])).rejects.toMatchObject({ driverError: { code: '23503' } });
```
- [x] **Step 2: Ejecutar RED.** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- faq-migration` → tablas inexistentes.
- [x] **Step 3: GREEN.** SQL columnas/longitudes/CHECK/índices descritos en spec; crear preguntas antes que respuestas, agregar FK compuesta tras ambas; `approved_by` y `approved_at` deben ser ambos null o ambos no null; CHECK de rango de vigencia. Registrar migración explícitamente en data-source. `down()` solo tabla FAQ.
```sql
ALTER TABLE faq_questions ADD CONSTRAINT faq_question_answer_fk
FOREIGN KEY (id,published_answer_id) REFERENCES faq_answers(question_id,id) ON DELETE RESTRICT;
```
- [x] **Step 4: Verificar.** Prueba dirigida, API completa, `npm run lint`, `npm run build`, `git diff --check`; commit `feat(database): persistir FAQ y versiones de respuesta`.

### Task 2: Catálogo y preguntas con permiso de administración

**Files:** Create `apps/api/src/faq/{faq.controller.ts,faq.service.ts,faq.dto.ts}`, `apps/api/test/faq-admin.spec.ts`; Modify `apps/api/src/{access/permissions.ts,app.module.ts}`.

**Interfaces:** REST `GET/POST/PATCH /api/v1/faq/categories`, `GET/POST/PATCH /api/v1/faq/questions`, `GET /api/v1/faq/questions/:id` para admin. `faq:manage` solo SUPERADMIN/ADMIN_FACE, `faq:read` para todo rol (publicado en Task3). DTO `CreateFaqCategoryDto`, `UpdateFaqCategoryDto`, `CreateFaqQuestionDto`, `UpdateFaqQuestionDto`, restricción de keywords 20×60 y preguntas ≤500. Service `FaqService` inyecta `DatabaseService`, usa QueryRunner por escritura; auditoría `FAQ_CATEGORY_CREATED|UPDATED`, `FAQ_QUESTION_CREATED|UPDATED`.

- [x] **Step 1: RED.** Test HTTP fixture usuarios ficticios admin/operador, categoría de solicitud existente con nombre diferente; probar 401 sin sesión, 403 operador al consultar borradores/escribir, 403 sin Origin, crear categoría FAQ y pregunta, listar/paginar/editar sin modificar `categories` de solicitudes, duplicado 409, keywords inválidas 400, desactivar categoría oculta pregunta de futura lectura operativa. Test fixture limpia por IDs en `afterAll` respetando FK.
```ts
expect((await request(server).post('/api/v1/faq/categories').set('Cookie', adminCookie)
  .set('Origin', origin).send({name:'Atención',displayOrder:1})).status).toBe(201);
expect((await request(server).get('/api/v1/faq/questions').set('Cookie', operatorCookie)).status).toBe(403);
```
- [x] **Step 2: Ejecutar RED.** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- faq-admin` → 404 rutas.
- [x] **Step 3: GREEN.** Controllers con `@UseGuards(SessionGuard,AccessGuard)` y `OriginGuard` solo escrituras, `@RequirePermission('faq:manage')` admin; ValidationPipe({expectedType,whitelist:true,forbidNonWhitelisted:true}), ParseUUIDPipe, paginado 1..50, q ≤100 escapado. En servicio, validar categoría activa al crear pregunta, status BORRADOR, campos limitados, pregunta editable solo si no hay respuesta aprobada y no está publicada; category patch nombre/estado/orden con lock, audit solo UUID; SQL inesperado→InternalServerErrorException genérica.
```ts
@Post('questions')
@RequirePermission('faq:manage')
@UseGuards(OriginGuard)
createQuestion(@Req() req: AuthenticatedRequest,
  @Body(new ValidationPipe({expectedType:CreateFaqQuestionDto,whitelist:true,forbidNonWhitelisted:true}))
  dto: CreateFaqQuestionDto) { return this.faq.createQuestion(req.sessionUser!.id,dto); }
```
- [x] **Step 4: Verificar.** Test dirigido y full API, lint/build/diff check; commit `feat(faq): administrar categorías y preguntas internas`.

La ocultación operativa tras desactivar una categoría se comprueba en Task 3, cuando exista `/faq/published`; Task 2 solo crea y administra borradores.

### Task 3: Versiones, aprobación y publicación efectiva

**Files:** Modify `apps/api/src/faq/{faq.controller.ts,faq.service.ts,faq.dto.ts}`; Create `apps/api/test/faq-lifecycle.spec.ts`.

**Interfaces:** `POST /faq/questions/:id/answers {body}` crea versión siguiente bajo `FOR UPDATE`; `POST /faq/answers/:id/approve {validFrom?,validUntil?}`, `POST /faq/questions/:id/publish {answerId}`, `POST /faq/questions/:id/unpublish`, todos admin con Origin; GET `/faq/published?q=&page=&limit=` autenticado `faq:read` para todos, `Cache-Control: private, no-store`, **solo** categoría/pregunta activas, status PUBLICADA, answer aprobado y vigente en `transaction_timestamp()`. Los mutadores serializan el lock de la pregunta y auditan IDs/version antes de commit.

- [x] **Step 1: RED.** Test HTTP dos admins distintos y operador: versión1 por A, A no puede aprobar (403), B aprueba con vigencia UTC, ninguna lista publicada aún; intentar publicar borrador o versión de otra pregunta→409, B publica versión1 y operador la lee; versión2 borrador no desplaza versión1; en fecha `validUntil` exacta ya no visible (para fecha fija usar reloj SQL inyectable en consulta de prueba dentro transacción o fechas relativas en el futuro/pasado, no esperar con sleep); desactivar categoría oculta; despublicar limpia vínculo; audit no contiene texto, sólo IDs. Forzar error INSERT audit en prueba con trigger transitorio para verificar rollback y no SQL ni cuerpo en logs.
```ts
expect((await request(server).post(`/api/v1/faq/answers/${answerId}/approve`)
  .set('Cookie', authorCookie).set('Origin', origin).send({})).status).toBe(403);
expect((await request(server).get('/api/v1/faq/published').set('Cookie', operatorCookie)).body.items).toEqual([]);
```
- [x] **Step 2: Ejecutar RED.** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- faq-lifecycle` → 404 acciones.
- [x] **Step 3: GREEN.** DTOs y guards `faq:manage/approve/publish/read`; approve lee answer, bloquea pregunta, `authored_by != actorId`, valida actor activo y fecha UTC; update answer solo campos de aprobación, una sola vez; publish selecciona answer de la pregunta aprobado/vigente, categoría y pregunta activas, actualiza status/answer FK; unpublish deja APROBADA si existe respuesta aprobada vigente o BORRADOR. GET publicado JOIN explícito a respuesta y categoría, comprobación `valid_from <= transaction_timestamp() < valid_until` (extremos abiertos), proyección estricta texto plano. Cada operación transaccional con audit `{questionId,answerId,version?}`; errores 409/403/404 definidos y SQL inesperado→500 sin cause.
```sql
SELECT q.id,q.question,c.name AS category,a.body
FROM faq_questions q JOIN faq_categories c ON c.id=q.category_id
JOIN faq_answers a ON a.id=q.published_answer_id AND a.question_id=q.id
WHERE q.active AND c.active AND q.status='PUBLICADA'
  AND a.approved_at IS NOT NULL
  AND (a.valid_from IS NULL OR a.valid_from <= transaction_timestamp())
  AND (a.valid_until IS NULL OR transaction_timestamp() < a.valid_until)
```
- [x] **Step 4: Verificar.** Tests dirigidos y full API, lint/build/diff check; commit `feat(faq): aprobar y publicar respuestas internas versionadas`.

### Task 4: Consultas y administración Angular

**Files:** Create `apps/web/src/app/features/faq/{faq.service.ts,faq-published.component.ts,faq-admin.component.ts,faq-published.component.spec.ts,faq-admin.component.spec.ts}`; Modify `apps/web/src/app/{app.routes.ts,layout/shell.component.ts}` y `layout/shell.component.spec.ts`.

**Interfaces:** `FaqService` GET admin categorías/preguntas/detalle/versiones, POST/PATCH gestión y approve/publish/unpublish, GET publicado con `withCredentials:true`. `/conocimiento` guard authGuard para todo usuario; `/administracion/faq` adminGuard; menú diferenciado por rol. Texto plano interpolado, no bypassSecurityTrustHtml, no enlaces Chatwoot.

- [x] **Step 1: RED.** Con HttpTestingController y Angular TestBed, GET publicado sólo renderiza `{question,answer,category}` y no texto malicioso HTML, estado vacío/retry; admin crea pregunta/versión, pide aprobación separada, muestra autor/aprobador/vigencia, confirma publicación, 409 conserva edición; operador no ve admin nav y GETpublished usa cookie; 401/403 limpia contenido sensible o navega login. Escribir specs antes de componentes:
```ts
expect(http.expectOne('/api/v1/faq/published?page=1&limit=20').request.withCredentials).toBe(true);
expect(fixture.nativeElement.textContent).not.toContain('BORRADOR_PRIVADO');
```
- [x] **Step 2: Ejecutar RED.** `npm test -w apps/web` → módulos ausentes.
- [x] **Step 3: GREEN.** Componentes standalone Material reutilizan paleta institucional navy/teal; formularios validan longitudes, confirmación aprobar/publicar/retirar y zona `America/Argentina/Tucuman`; respuestas tardías no restauran contenido si cambia ruta/acceso; draft no se muestra en ruta operativa por API y proyección UI; error/empty/loading/retry. Sólo admin ve gestión y backend la protege.
```ts
const version = ++this.loadToken;
this.faq.published(this.page).subscribe(result => {
  if (version !== this.loadToken) return;
  this.items = result.items;
});
```
- [x] **Step 4: Verificar.** Suite web/full, lint/build, diff check; commit `feat(web): gestionar y consultar FAQ interno`.

### Task 5: Documentación, aceptación y prueba de reversión aislada

**Files:** Modify `README.md`, `docs/{architecture/{er,authorization}.md,api/README.md,operations/{admin,operador}.md,deployment/rollback.md}`, `docs/superpowers/plans/2026-12-07-faq-aprobacion.md`.

**Interfaces:** documentar matriz de permisos/estado/vigencia, ausencia de aprobación institucional y canales externos, API y rollback SOLO sin registros FAQ. AC12 comprobado por HTTP y SQL: no se lista ni sirve borrador/no aprobada/vencida.

- [ ] **Step 1: Comparar spec y código** (aprobación externa a autor, canal INTERNO, lookup al instante, revocación, auditoría/errores). Si falta comportamiento: test RED en HTTP/Angular y corrección mínima, con prueba GREEN.
```ts
expect(published.body.items.some((item: { answer: string }) =>
  item.answer === 'RESPUESTA_NO_APROBADA')).toBe(false);
```
- [ ] **Step 2: Documentar** en archivos listados respuestas versionadas, ACL, supuestos locales, privacidad/vigencia, límites de publicación y ruta de operación; sin afirmar deploy ni personas designadas.
- [ ] **Step 3: Verificar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test`, `npm run lint`, `npm run build`, `git diff --check`, `npm audit --omit=dev`. Migración run→revert→run **solo** en `vv_ops_verify` tras comprobar que todas las tablas (incluidas FAQ) están vacías, nunca vv_test con fixtures.
- [ ] **Step 4: Commit** `docs(faq): documentar ciclo de aprobación local`. Integración FF local a main si ambos limpios y main ancestro, re-verificar en main; worktree host-owned se preserva. No push sin nueva confirmación de rama ni deploy con bloqueos.
