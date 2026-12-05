# Equipos y categorías Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Administrar equipos locales, sus integrantes y categorías de solicitud sin conectar todavía Chatwoot.

**Architecture:** Migración aditiva sobre fase 2A; servicios Nest con controles de alcance por área y transacciones auditadas. Angular consume los endpoints reales desde dos rutas administrativas; los permisos de API nunca dependen del menú.

**Tech Stack:** Node 20, NestJS 11, TypeORM, PostgreSQL 16, Angular 20 Material, Vitest/Supertest.

**Spec:** `docs/superpowers/specs/2026-12-05-equipos-categorias-design.md`

## Global Constraints

- Trabajo local en `feature/base-tecnica`; no push, deploy ni cambios en Chatwoot; el repo principal main ya incluye fase 2A.
- Test DB exclusivamente `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test`. Revert de migración sólo en BD vacía separada `vv_ops_verify`.
- Equipo pertenece a una sola área; usuario puede integrar varios equipos si pertenece a sus áreas; ninguna identidad ni ID de Chatwoot se inventa ni se escribe en fase2B.
- `teams:read` sólo en áreas activas propias para RESPONSABLE_AREA. El `AccessGuard` actual permite permisos sin scope: **comprobar scope del área en cada método de servicio de lectura de equipos para no filtrar datos**.
- SUPERADMIN/ADMIN_FACE administran globalmente equipos y categorías; OPERADOR no accede; categorías no se exponen a responsables hasta fase3.
- Auditoría misma transacción, metadata IDs-only; proteger relaciones en servicio, no datos personales en audit; ningún seed institucional.
- No recomendar despliegue: gate API de provisión, rate limit compartido/proxy, auditoría de dependencias, dominio, credenciales institucionales y backup reales pendientes.

## File map

- `database/migrations/teams-categories.migration.ts`: tablas e índices, permiso/rol de fase2B (sin cambiar migraciones antiguas).
- `apps/api/src/teams/{teams.dto,teams.service,teams.controller}.ts`: CRUD y reemplazo de integrantes; servicio verifica scope sobre área resuelta en cada GET.
- `apps/api/src/categories/{categories.dto,categories.service,categories.controller}.ts`: CRUD de catálogo global.
- `apps/api/src/users/users.service.ts`: al quitar un área se eliminan memberships de equipos de esa área en la misma transacción.
- `apps/web/src/app/features/admin/{teams,categories}.component.ts`: vistas reales, accesibles, y administración de miembros.
- `apps/web/src/app/features/admin/organization.service.ts`: contratos HTTP; rutas/menú en `app.routes.ts` y `layout/shell.component.ts`.

---

### Task 1: Migración aditiva e integridad referencial

**Files:** Create `database/migrations/teams-categories.migration.ts`; modify `apps/api/src/database/data-source.ts`; test `apps/api/test/teams-categories-migration.spec.ts`.

**Interfaces:** `teams(id,department_id,name,chatwoot_team_id,active,created_at,updated_at)`, `user_teams(user_id,team_id)`, `categories(id,code,name,description,suggested_department_id,default_priority,active,created_at,updated_at)`; roles/permisos establecidos en `apps/api/src/access/permissions.ts` y en `database/seeds/dev-seed.ts` (adaptar en Task2).

- [x] **Step 1: Test RED**: crear datasource aislado, migrar hasta `OrganizationMigration2026120500002`, insertar área legado, ejecutar migraciones restantes; verificar `information_schema.columns` muestra las tres tablas y `SELECT chatwoot_team_id FROM teams` retorna null al insertar equipo sin ID externo; probar UNIQUE por `lower(name)`+área, UNIQUE `lower(code)` y CHECK prioridad. Ejemplo: `expect(await ds.query("SELECT to_regclass('public.user_teams') AS table_name")).toEqual([{table_name:'user_teams'}]);`. Prueba centrada en tablas, defaults y preservación de perfil previo; constraint tests se incorporarán como siguiente ciclo.
- [x] **Step 2: Correr** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- teams-categories-migration`; RED porque `to_regclass` es null. No correr otro test de migración simultáneamente sobre vv_test.
- [x] **Step 3: Implementar** `TeamsCategoriesMigration2026120500003` con UUID default gen_random_uuid, FKs RESTRICT, índices en las FKs, unique index `(department_id,lower(name))`, unique index `lower(code)`, CHECK `default_priority IN ('BAJA','NORMAL','ALTA','URGENTE')`, nullable `chatwoot_team_id` BIGINT, timestamps; `down()` elimina sólo las tres tablas e índices agregados. Registrar en `createDataSource()` después de organization.
- [x] **Step 4: GREEN** test nuevo y `npm test -w apps/api`, `npm run lint`, `npm run build`; conservar datos fase2A al migrar.
- [x] **Step 5: Commit** `feat(database): incorporar equipos y categorías locales`.

### Task 2: Equipos, alcance e integrantes

**Files:** Create `apps/api/src/teams/{teams.dto.ts,teams.service.ts,teams.controller.ts}`, modify `apps/api/src/{access/permissions.ts,app.module.ts}`, `database/seeds/dev-seed.ts`, `apps/api/src/users/users.service.ts`; tests `apps/api/test/teams-admin.spec.ts`.

**Interfaces:** `GET /api/v1/teams?page&limit&q&departmentId&active`, `GET /teams/:id`, `POST /teams {departmentId,name}`, `PATCH /teams/:id {name?,active?}`, `GET /teams/:id/members`, `PUT /teams/:id/members {userIds:uuid[]}`. `TeamsService` usa `ScopeService.allowed(actorId,'teams:read',departmentId)` siempre en lecturas de responsable, **no** `allowed(actorId,'teams:read')` sin área.

- [x] **Step 1: Test RED HTTP**: fixture crea áreas A/B activas, roles SUPERADMIN/ADMIN_FACE/RESPONSABLE_AREA/OPERADOR, usuario responsable sólo miembro de A; GET lista sin departmentId como responsable →403, con B→403, con A→200 sólo A, GET ID en B→403, GET members ID B→403, GET como operador→403, POST como admin→201 con `chatwootTeamId:null`. Ejemplo: `expect((await request(server).get('/api/v1/teams?departmentId='+deptB).set('Cookie',responsableCookie)).status).toBe(403);`.
- [x] **Step 2: Ejecutar RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- teams-admin`; esperado 404 por ruta inexistente.
- [x] **Step 3: GREEN inicial**: permisos centrales/seed dev sólo códigos (no usuarios), controller `SessionGuard+AccessGuard` con permiso read/write y `OriginGuard` escrituras, `ParseUUIDPipe`, `ValidationPipe({expectedType,whitelist:true,forbidNonWhitelisted:true})`; query param/DTO validan página>=1/limit<=50/q<=100/activo bool; listado filtra/escapa `%_\` y `departmentId`, responsable debe proporcionar área y el servicio comprueba scope con ID; detail/members obtienen equipo y comprueban área antes de devolver información. CRUD con unique case-insensitive, sin escribir chatwootTeamId, transacciones+audit metadata `{teamId}`.
- [x] **Step 4: Test RED de miembros/transacciones**: PUT con dos usuarios activos miembros del área →200, GET→lista de dos; segundo PUT con usuario sin membresía/inactivo/duplicado →409 y lista intacta; update users.departmentIds retirando A elimina user_teams de A en misma transacción; equipo inactivo/área inactiva no recibe miembros; sin `Origin` válido →403. Test de metadata audit JSON sin PII.
- [x] **Step 5: Implementar GREEN**: `user_teams` reemplazo DELETE/INSERT + audit `TEAM_MEMBERS_CHANGED` dentro de `QueryRunner` después de validar usuarios/área, bloquear filas equipo y usuarios donde corresponda; GET members incluye inactivos existentes con `active:false`, PUT sólo acepta activos. En `UsersService.update` borrar `user_teams` con join `teams.department_id` no presente en `departmentIds` antes de reemplazar `user_departments`, usando el mismo runner. Correr focused+full API, lint/build.
- [x] **Step 6: Commit** `feat(teams): administrar equipos e integrantes con alcance`.

### Task 3: Categorías globales

**Files:** Create `apps/api/src/categories/{categories.dto.ts,categories.service.ts,categories.controller.ts}`, modify `apps/api/src/{access/permissions.ts,app.module.ts}`, `database/seeds/dev-seed.ts`; test `apps/api/test/categories-admin.spec.ts`.

**Interfaces:** GET list/page/detail; POST `{code,name,description?,suggestedDepartmentId?,defaultPriority?}`; PATCH same minus code plus active; code immutable, null description/suggestion clears. Responses `{id,code,name,description,suggestedDepartmentId,defaultPriority,active}`.

- [x] **Step 1: HTTP RED**: SUPERADMIN crea con código `TRAMITE_PRUEBA`, área activa, prioridad ALTA →201; list/search filter →200; PATCH nombre/sugerencia null →200; categoría duplicada case-insensitive →409; área inactiva →409; prioridad inválida →400; RESPONSABLE_AREA/OPERADOR →403; audit metadata `{categoryId}`. Ejemplo: `expect((await request(server).post('/api/v1/categories').set('Cookie',adminCookie).send({code:'TRAMITE_PRUEBA',name:'Ejemplo'})).status).toBe(201);`.
- [x] **Step 2: RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- categories-admin`; 404 antes del controller.
- [x] **Step 3: GREEN** DTO class-validator exacto, regex código (`^[A-Z][A-Z0-9_]*$`), cadena no espacios, prioridad enum, null claro para PATCH; controller guards/Origin y servicio query parametrizada/paginada con `ILIKE ... ESCAPE '\\'`, validación área activa y transacciones con audit ID-only; duplicado SQL 23505→409; no seed institucional.
- [x] **Step 4: Verificar** focused+suite API, lint/build; prueba categoría sin área válida y desactivación lógica no la borra.
- [x] **Step 5: Commit** `feat(categories): administrar catálogo local de solicitudes`.

### Task 4: Interfaz funcional de equipos y categorías

**Files:** Create `apps/web/src/app/features/admin/{teams.component.ts,categories.component.ts}` and `.spec.ts`; modify `apps/web/src/app/features/admin/organization.service.ts`, `apps/web/src/app/{app.routes.ts,layout/shell.component.ts}`; tests UI/HTTP mocks.

**Interfaces:** rutas `/administracion/equipos`, `/administracion/categorias`; `OrganizationService` usa withCredentials para GET/POST/PATCH teams/categories, GET/PUT members; `SessionUser.roles` determina menú, `adminGuard` existente protege rutas pero la API decide permisos.

- [x] **Step 1: Escribir tests RED**: lista de equipos con filtro área, paginación y errores 409/403 conservando form; lista de categorías sin registros y alta con prioridad/área opcional; control miembros espera todas las páginas `GET /users` y filtra según pertenencia al área antes de habilitar PUT; respuestas viejas no pisan filtros nuevos; desactivar requiere confirmación. Ejemplo: `expect(screen.getByText('No hay equipos para mostrar')).toBeTruthy();`.
- [x] **Step 2: RED** `npm test -w apps/web -- teams.component` y `... -- categories.component` (componentes inexistentes).
- [x] **Step 3: Implementar** componentes standalone y OrganizationService siguiendo estilo `users.component.ts`/`departments.component.ts`: formularios reactivos Material, búsqueda/área filtro/paginación, estados loading/empty/error/retry, selects a partir de API (no IDs codificados), catálogo completo antes de habilitar membresías, confirmar desactivación, evitar respuesta obsoleta mediante request counter, nav admin con rutas reales; no controles para ID de Chatwoot.
- [x] **Step 4: GREEN** `npm test -w apps/web`, `npm run lint`, `npm run build`; inspeccionar foco, etiquetas y ancho móvil. No confundir categorías con FAQ.
- [x] **Step 5: Commit** `feat(web): administrar equipos y categorías`.

### Task 5: Documentación y verificación sin producción

**Files:** Modify `README.md`, `docs/architecture/{er,authorization}.md`, `docs/api/README.md`, `docs/operations/admin.md`, `docs/deployment/rollback.md`.

**Interfaces:** sólo documentación de rutas existentes, esquema, límites y bloqueos; no nuevas rutas.

- [ ] **Step 1: Verificar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test`, `npm run lint`, `npm run build`, `git diff --check`. Revisar que requests GET no filtren equipos de otra área y no hay rutas sin guards.
- [ ] **Step 2: Documentar** equipos locales vs Chatwoot, asociación/desactivación, categoría global con sugerencia, matriz RBAC y API. `README` fase2 completada sólo tras verificación; fases 3–7 pendientes; bloqueo servidor de provisión y otros bloqueos de prod intactos.
- [ ] **Step 3: Verificar** migración `run→revert→run` EXCLUSIVAMENTE en base vacía `vv_ops_verify`, nunca vv_test; comprobar que revierte sólo fase2B.
- [ ] **Step 4: Commit** `docs: describir equipos y categorías locales`.
