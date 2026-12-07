# Solicitudes administrativas e historial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gestionar solicitudes administrativas locales con número único, historial inmutable, autorización por área, acciones controladas y bandeja Angular, sin depender de Chatwoot.

**Architecture:** Migración aditiva de tres tablas (`requests`, `request_history`, `request_counters`), servicios NestJS con transacciones SQL/locks y guards existentes; Angular consume API versionada y muestra bandeja/detalle. La autorización debe comprobar el área actual en cada operación; `audit_logs` solo guarda IDs/tipo de acción.

**Tech Stack:** Node 20, NestJS 11, TypeORM/PostgreSQL 16, Angular 20/Material, Vitest/Supertest.

**Spec:** `docs/superpowers/specs/2026-12-07-solicitudes-historial-design.md`

## Global Constraints

- Desarrollo exclusivamente local; no push sin confirmación expresa de rama para **ese** push ni despliegue mientras existan bloqueos de producción. No tocar Chatwoot ni BD FACE puerto 5433.
- Base de pruebas `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test` solo para tests con fixtures; reversibilidad de migraciones **exclusivamente** en BD local vacía `vv_ops_verify`.
- `request_history` contiene textos de dominio restringidos; `audit_logs.metadata`, logs de servidor y listas no incluyen contacto, título, descripción, motivo o notas.
- Una acción de escritura = una transacción con lock, versión concurrente comprobada, un evento de historial y un audit ID-only. No hay integración, adjuntos, SLA ni cierre automático.
- SUPERADMIN/ADMIN_FACE global; RESPONSABLE_AREA limitado a áreas propias activas; OPERADOR lectura/alta en área propia activa y trabajo solo asignado a sí mismo. Guard coarse nunca sustituye comprobación por área.
- Número `VV-AAAA-000001` atómico por año civil `America/Argentina/Tucuman`, base de datos guarda fechas UTC. Contacto opcional nombre+email, sin DNI ni teléfono.

## File map

- `database/migrations/requests-history.migration.ts`: tablas, restricciones e índices; `apps/api/src/database/data-source.ts`: registro explícito.
- `apps/api/src/requests/{requests.dto.ts,requests.controller.ts,requests.service.ts,request-transitions.ts}`: validación de entrada, API/guards, queries/operaciones transaccionales, matriz pura de transiciones.
- `apps/api/src/access/permissions.ts`, `apps/api/src/app.module.ts`: capacidades y wiring.
- `apps/api/test/{requests-migration,requests-create,requests-workflow,requests-access}.spec.ts`: pruebas SQL/HTTP sobre BD aislada.
- `apps/web/src/app/features/requests/{request.service,requests-list.component,request-create.component,request-detail.component}.ts`: contratos/solicitudes HTTP, bandeja, alta, detalle/acciones; specs homónimos. `apps/web/src/app/{app.routes.ts,layout/shell.component.ts}`: rutas/nav.
- `docs/{architecture/{er,authorization}.md,api/README.md,operations/{admin,operador}.md,deployment/rollback.md}` y `README.md`: contratos, reglas locales y operación.

### Task 1: Persistencia de solicitud e historial

**Files:** Create `database/migrations/requests-history.migration.ts`; Modify `apps/api/src/database/data-source.ts`; Test `apps/api/test/requests-migration.spec.ts`.

**Interfaces:** produce `requests`, `request_history`, `request_counters`, con PK/FK/NOT NULL/CHECK/UNIQUE/índices de spec; TypeORM `RequestsHistoryMigration2026120700004`.

- [x] **Step 1: RED.** Crear test migración como `teams-categories-migration.spec.ts` con guard `VV_TEST_DATABASE_URL` para 127.0.0.1/vv_test. Tras `db.runMigrations()` verificar `to_regclass` de las tres tablas, `information_schema.columns` de `requests.version`, insertar dentro de transacción y hacer dos `INSERT` del mismo number esperando `23505`, luego `ROLLBACK` (sin borrar fixtures).
- [x] **Step 2: Ejecutar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- requests-migration` → RED tablas faltantes.
- [x] **Step 3: GREEN.** Migración SQL con `CREATE TABLE request_counters`, `requests`, `request_history`, FK RESTRICT, prioridad/estado/channel CHECK, `version >= 1`, numero único, índices área/estado/created_at, assigned_user, category y `(request_id,created_at,id)`; `down()` drop history, requests, counters solo. Agregar clase en array de `data-source.ts` sin tocar migraciones anteriores.
- [x] **Step 4: Ejecutar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- requests-migration`, `npm run lint` y `npm run build`; cada comando con exit 0. Commit `feat(database): persistir solicitudes e historial local`.

### Task 2: Alta manual, número y consultas con privacidad

**Files:** Create `apps/api/src/requests/{requests.dto.ts,requests.controller.ts,requests.service.ts}`, `apps/api/test/requests-create.spec.ts`; Modify `apps/api/src/{app.module.ts,access/permissions.ts}`.

**Interfaces:** `RequestsService.create(actorId: string, input: CreateRequestDto)`, `.list(actorId,page,limit,filters)`, `.get(actorId,id)`, `.history(actorId,id)`, `.options(actorId)`. Las escrituras reciben `@UseGuards(SessionGuard,AccessGuard,OriginGuard)`, lecturas Session+Access; cada servicio verifica área; POST create genera número en BD usando año civil Tucumán y contador `ON CONFLICT ... UPDATE last_value+1 RETURNING`, inserta evento CREATED y audit `{requestId}` en una transacción.

- [x] **Step 1: RED.** HTTP fixture aislado como `categories-admin.spec.ts`: áreas A/B, admin/responsable/operador con membresía A, usuario B; login real y cookies. `POST /api/v1/requests` con título/descripcion/área A → 201 con número `^VV-\d{4}-\d{6}$`, `version:1`, `status:RECIBIDA`; segundo POST número distinto. `GET /requests` devuelve resumen sin contactName/contactEmail/description; `GET /requests/:id/history` un evento CREATED. Al probar admin buscar por número con `q` inválido, verificar 400 (se usa `number`, no `q`).
- [x] **Step 2: Ejecutar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- requests-create` → RED 404.
- [x] **Step 3: GREEN.** DTO (`title` 1..160, `description` 1..4000, `contactName` ≤160, `contactEmail` email, `departmentId` UUID, `categoryId?` UUID, `priority?`, `channel?` enum); `@Body(new ValidationPipe({expectedType:CreateRequestDto,whitelist:true,forbidNonWhitelisted:true}))`. Permisos `requests:read/create/manage/work` en roles según spec, conectar controller/service, create con query runner, área/categoría activas. List parametriza filtros, orden `created_at DESC,id DESC`, limita 1..50 y delimita mediante `EXISTS user_departments` para no-admin; detail/history consultan permiso con `ScopeService.allowed(actor,'requests:read',areaActual)`; no filtrar contacto en SQL de list. `GET /requests/options`: solo áreas activas permitidas, categorías activas y operadores elegibles según rol.
- [x] **Step 4: Pruebas dirigidas y suite completa API**, `npm run lint && npm run build`, commit `feat(requests): crear y consultar solicitudes por área`.

### Task 3: Alcance, búsqueda y concurrencia

**Files:** Test `apps/api/test/requests-access.spec.ts`; Modify `apps/api/src/requests/{requests.service.ts,requests.controller.ts}`.

**Interfaces:** list filters `{page,limit,number,status,departmentId,categoryId,assignedUserId,channel,priority,from,to,unassigned}`; `GET /requests/:id/history` mismo alcance del detalle; 401/403/404 sin filtrar contenidos de otra área.

- [x] **Step 1: RED.** Fixture dos áreas con solicitud en cada una: responsable A `GET /requests` solo A; filtrar `departmentId=B` 403; `GET /requests/B` y `/requests/B/history` 403; operador A sin sesión 401 y operador A con propia cookie solo A; admin ve ambas. Filtros `from/to` inválidos o invertidos 400, UUID inválido 400, búsqueda `number=VV-%25` no expande `%`, resultados por estado/categoría/asignado/priority. Test de carrera: dos altas concurrentes mediante `Promise.all` producen números distintos.
- [x] **Step 2: Ejecutar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- requests-access` → RED por alcance/filtro faltante, no por import/fixture.
- [x] **Step 3: GREEN.** Completar validación/SQL `EXISTS` para lista, guard de detalle e historial basado en departamento **actual**, filtros enlazados y escape `ILIKE` de comodines; validación de fechas ISO antes de query. Número reservado en transacción; prueba concurrente debe ver dos valores no duplicados.
- [x] **Step 4: Tests API dirigidos y full**, lint/build, commit `feat(requests): filtrar bandeja y proteger alcance territorial`.

### Task 4: Cambios de estado e historial transaccional

**Files:** Create `apps/api/src/requests/request-transitions.ts`, `apps/api/test/requests-workflow.spec.ts`; Modify `apps/api/src/requests/{requests.dto.ts,requests.controller.ts,requests.service.ts}`.

**Interfaces:** `POST /requests/:id/assign|derive|status|priority|notes`, payload con `version` positivo, relaciones y texto según spec; helper `allowedTransition(from: RequestStatus,to: RequestStatus): boolean`. Método servicio `apply(actorId,id,action,payload)` transacción (`SELECT ... FOR UPDATE`), scope actual + asignación si operador, actualiza fila/version y guarda `request_history` + `audit_logs` en mismo commit.

- [ ] **Step 1: RED.** HTTP ADMIN asigna usuario OPERADOR activo del área (201/200, version 2, evento ASSIGNED), rechaza inactivo/otra área 409; OPERADOR sin asignación no puede escribir (403); operador asignado agrega nota y resuelve con resultado; cerrar sin reason 400, cerrar RESUELTA con reason deja closed_at/by, reabrir con reason deja eventos del cierre, asignar a CERRADA 409. Derivar A→B con reason deja from/to area y limpia operador; responsable A ya no ve historial, B sí. Intento con version vieja 409 y ningún evento/audit extra; respuesta sin Origin 403.
- [ ] **Step 2: Ejecutar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- requests-workflow` → RED 404 acciones.
- [ ] **Step 3: GREEN.** Tabla explícita de transiciones de spec; DTOs y guards. No dar `requests:work` por sí mismo acceso a un recurso: verificar asignado y área actual. Validar destino distinto activo, rol/membresía del operador, cambios permitidos por estado; incrementar version, no alterar eventos previos. Escribir un único `request_history` y audit ID-only por acción en la transacción; mapear conflictos 409. No usar `ON CONFLICT DO NOTHING` para historial.
- [ ] **Step 4: Tests dirigidos y full API**, lint/build, commit `feat(requests): controlar asignación derivación y estados con historial`.

### Task 5: Bandeja y detalle Angular

**Files:** Create `apps/web/src/app/features/requests/{request.service.ts,requests-list.component.ts,request-create.component.ts,request-detail.component.ts}` y sus `.spec.ts`; Modify `apps/web/src/app/{app.routes.ts,layout/shell.component.ts}`.

**Interfaces:** `RequestService` HttpClient con `withCredentials:true`, métodos list/get/history/options/create/assign/derive/status/priority/note. Angular form envía `version`, usa zona `America/Argentina/Tucuman`; sin Chatwoot/adjuntos/SLA.

- [ ] **Step 1: RED.** Component specs con HttpTestingController: `/solicitudes` carga lista con cookies, filtros/carrera HTTP (respuesta vieja no pisa nueva), sin contacto en tarjeta; `/solicitudes/nueva` formulario título/descripcion/área y POST, error 409 conserva campos; `/solicitudes/:id` detalle+historial y acción con version, error 409 ofrece recarga, menú no muestra acciones no autorizadas. Test ruta `authGuard` y nav según rol.
- [ ] **Step 2: Ejecutar** `npm test -w apps/web` → RED componentes inexistentes.
- [ ] **Step 3: GREEN.** Servicio typed, rutas hijas lazy de Shell, links visibles si rol requests:read, formularios Material accesibles/responsive según identidad actual. `GET /requests/options` para áreas/categorías/operadores; nunca depender de GET admin categories. Filtros paginados, estados loading/vacío/error/reintentar; acciones confirmadas (cerrar/reabrir/derivar), explicación de conflicto y `reload`; fechas zona Tucumán con Intl o DatePipe timezone. Invalidar respuestas antiguas al cambiar solicitud/búsqueda.
- [ ] **Step 4: `npm test -w apps/web`, `npm run lint && npm run build`**, commit `feat(web): gestionar bandeja y seguimiento de solicitudes`.

### Task 6: Operaciones y verificación integral

**Files:** Modify `README.md`, `docs/architecture/{er,authorization}.md`, `docs/api/README.md`, `docs/operations/{admin,operador}.md`, `docs/deployment/rollback.md`; Test as necessary in API/web files above.

**Interfaces:** documentar número y UTC/Tucumán, matriz ACL, estados provisionales, payloads de API, migración y rollback **solo vacía**, pendientes institucionales y ninguna integración Chatwoot.

- [ ] **Step 1: Revisar spec contra implementado**: alta/listado/detalle/historial/acciones/filtros/UI/AC04–AC07. Para cualquier gap reproducible escribir test RED en seam HTTP o componente antes de corregir; no falsear requisitos ni añadir pantallas estáticas.
- [ ] **Step 2: Actualizar documentos** con tablas/relaciones `requests`, `request_history`, `request_counters`, contratos y rollback solo en base `vv_ops_verify` vacía. Ratificación de cierres/contacto/retención pendiente, producción bloqueada.
- [ ] **Step 3: Verificar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test`, `npm run lint`, `npm run build`, `git diff --check`; comprobar migración run→revert→run **solo** en `vv_ops_verify` tras comprobar que no existen filas de requests y que las demás tablas estaban vacías. Nunca revertir `vv_test` con fixtures.
- [ ] **Step 4: Commit** `docs(requests): documentar operación local de solicitudes`; informar resultados y bloqueos. Antes de cualquier push confirmar rama expresamente otra vez; NO desplegar hasta resolver bloqueos de prod e institucionales.
