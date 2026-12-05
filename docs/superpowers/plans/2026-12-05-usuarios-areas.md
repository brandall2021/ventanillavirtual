# Usuarios y áreas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Administrar usuarios internos y áreas con autorización, auditoría y formularios funcionales locales, sin vincular Chatwoot.

**Architecture:** Extender el esquema de fase 1 mediante migración TypeORM; agregar servicios Nest que realizan las modificaciones y la auditoría en una misma transacción, y controladores protegidos por los guards existentes. Angular consume las rutas reales sin sustituir la autorización del backend. Equipos y categorías van en fase 2B.

**Tech Stack:** Node 20, NestJS 11, TypeORM/PostgreSQL 16, Angular 20 Material, Vitest/Supertest.

**Spec:** `docs/superpowers/specs/2026-12-05-usuarios-areas-design.md`

## Global Constraints

- Trabajo local en `feature/base-tecnica`; no push, merge, deploy ni cambios en Chatwoot.
- PostgreSQL de pruebas exclusivo `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test`, nunca FACE/Chatwoot.
- Roles fijos; SUPERADMIN altera roles, ADMIN_FACE gestiona usuarios y áreas sin poder otorgar roles privilegiados. No crear cuentas institucionales en seeds.
- Cuenta inactiva sin sesiones válidas; proteger el último SUPERADMIN; auditoría transaccional sin contraseñas/tokens/PII en metadata.
- Solicitudes/equipos/categorías/Chatwoot y provisión real de contraseñas quedan fuera de fase 2A.

---

### Task 1: Migración incremental y perfil

**Files:**
- Create: `database/migrations/organization.migration.ts`
- Modify: `apps/api/src/database/data-source.ts`
- Test: `apps/api/test/organization-migration.spec.ts`

**Interfaces:**
- Produces: columnas `users.first_name`, `users.last_name`, `users.username`; `departments.description`, `departments.display_order`.

- [x] **Step 1: Escribir prueba de migración fallida.**
  ```ts
  // Sobre BD de prueba aislada: runMigrations() preserva el usuario creado
  // con la migración inicial y expone first_name, last_name, username;
  // departments agrega description y display_order=0.
  expect(rows[0]).toMatchObject({ email: 'legacy@example.invalid', first_name: null });
  ```
- [x] **Step 2: Ejecutar RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- organization-migration`; debe fallar por columnas ausentes.
- [x] **Step 3: Implementar** `OrganizationMigration2026120500002` agregando columnas nullable y `display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0)`; índice único `lower(username)` WHERE username IS NOT NULL; registrar migración después de inicial en `createDataSource`. `down` elimina exclusivamente lo agregado.
- [x] **Step 4: Ejecutar GREEN** prueba migración y suite API, lint, build; no revertir migraciones de test con otras fixtures en paralelo.
- [x] **Step 5: Commit** `feat(database): ampliar perfiles y áreas de ventanilla`.

### Task 2: Áreas administrables

**Files:**
- Create: `apps/api/src/departments/departments.service.ts`
- Create: `apps/api/src/departments/departments.dto.ts`
- Modify: `apps/api/src/departments/departments.controller.ts`, `apps/api/src/app.module.ts`
- Test: `apps/api/test/departments-admin.spec.ts`

**Interfaces:**
- `DepartmentsService.list(page,limit,q,active)` retorna `{items,total,page,limit}`; `.create(actorId,dto)` y `.update(actorId,id,dto)` retornan DTO sin campos internos.
- `GET /api/v1/departments` (global administrators), `POST /api/v1/departments`, `PATCH /api/v1/departments/:id`, `GET /:id` existente conserva acceso por membresía.

- [x] **Step 1: Escribir caso HTTP que intenta crear como ADMIN_FACE y falla 404, luego lista/pagina/edita y verifica 403 para RESPONSABLE_AREA.**
  ```ts
  expect(await request(app.getHttpServer()).post('/api/v1/departments')
    .set('Cookie', adminCookie).send({ code: 'TESTLOCAL', name: 'Área de prueba' }))
    .toMatchObject({ status: 201 });
  ```
- [x] **Step 2: RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- departments-admin`.
- [x] **Step 3: Implementar** DTO con class-validator + `ValidationPipe` explícito si metadata decorators no emitida en Vitest; queries parametrizados con paginación 1..50 y búsqueda ILIKE escapando comodines; `POST/PATCH` con `QueryRunner` transacción y `INSERT audit_logs(action,actor_user_id,metadata)` con solo `{departmentId}`; 409 unique code, 404 inexistente, área inactiva devuelve 404 en GET `/:id`.
- [x] **Step 4: GREEN** prueba y suite API; lint/build; comprobar auditoría del alta/cambio sin nombre/código en metadata.
- [x] **Step 5: Commit** `feat(departments): administrar áreas con auditoría`.

### Task 3: Usuarios, membresías y roles seguros

**Files:**
- Create: `apps/api/src/users/users.controller.ts`, `apps/api/src/users/users.service.ts`, `apps/api/src/users/users.dto.ts`
- Modify: `apps/api/src/app.module.ts`, `apps/api/src/auth/auth.controller.ts`, `apps/api/src/auth/auth.service.ts`
- Test: `apps/api/test/users-admin.spec.ts`

**Interfaces:**
- GET `/api/v1/users` lista paginada; GET `/:id`; POST crea usuario con Argon2id, OPERADOR predeterminado; PATCH `/:id` modifica perfil/activo/membresías; PUT `/:id/role` cambia un rol solo para SUPERADMIN.
- GET `/api/v1/auth/me` incluye `roles: RoleCode[]` conocidos para navegación Angular, sin `password_hash`.

- [x] **Step 1: Escribir test HTTP RED para ADMIN_FACE creando operador con membresía, listado sin hash, prohibición de rol privilegiado, SUPERADMIN cambiando rol, desactivación que revoca sesión y 409 al quitar último SUPERADMIN.**
  ```ts
  const created = await request(server).post('/api/v1/users').set('Cookie', adminCookie)
    .send({ email:'operador@example.invalid', firstName:'Eva', lastName:'Prueba',
      password:'clave-ficticia-de-prueba', departmentIds:[departmentId] });
  expect(created.status).toBe(201);
  expect(created.body).not.toHaveProperty('password_hash');
  ```
- [x] **Step 2: RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- users-admin`.
- [x] **Step 3: Implementar** DTO validado; normalizar email, 409 duplicados, no imprimir password; `QueryRunner` transacción para alta/cambio/membresías/revocación/audit; bloquear cuentas SUPERADMIN para modificaciones por ADMIN_FACE (no solo cambios de rol); serializar cambios de rol/desactivación con advisory transaction lock y contar usuarios SUPERADMIN activos con join; rol exacto (no multirrol); validar IDs de áreas existentes activas; solo ids en metadata. GET me consulta roles en sesión, no confiar en UI; permitir perfil legacy NULL.
- [x] **Step 4: GREEN** agregar tests de 400, 401, 403, 404, 409 y listado con filtros; correr suite API y lint/build.
- [x] **Step 5: Commit** `feat(users): administrar usuarios y membresías sin escalamiento`.

### Task 4: Pantallas de administración

**Files:**
- Create: `apps/web/src/app/features/admin/organization.service.ts`
- Create: `apps/web/src/app/features/admin/users.component.ts`, `apps/web/src/app/features/admin/departments.component.ts`
- Test: `apps/web/src/app/features/admin/users.component.spec.ts`, `apps/web/src/app/features/admin/departments.component.spec.ts`
- Modify: `apps/web/src/app/app.routes.ts`, `apps/web/src/app/layout/shell.component.ts`, `apps/web/src/app/core/auth.service.ts`

**Interfaces:** `OrganizationService` consume GET/POST/PATCH `/users` y `/departments` con `withCredentials`; GET `/auth/me` devuelve roles. Rutas protegidas `/administracion/usuarios`, `/administracion/areas`.

- [ ] **Step 1: Tests de componente RED:** tabla vacía muestra instrucción, lista renderiza registros reales, botón guardar envía payload validado y muestra error 409; menú solo para admin/SUPERADMIN; usuario sin permiso redirigido y backend sigue protegiendo.
  ```ts
  expect(screen.getByText('No hay áreas para mostrar')).toBeTruthy();
  ```
- [ ] **Step 2: RED** `npm test -w apps/web -- users.component` y equivalente `departments.component`.
- [ ] **Step 3: Implementar** tablas Material con paginación, búsqueda y formulario reactivo; mensajes de error y loading; áreas para membresía desde API, sin IDs hardcoded; menú gated por roles GET me; navegación coherente y responsive. No pantalla de equipos/categorías falsas.
- [ ] **Step 4: GREEN** `npm test -w apps/web`, `npm run lint`, `npm run build`; revisar teclado y estados.
- [ ] **Step 5: Commit** `feat(web): administrar usuarios y áreas desde la interfaz`.

### Task 5: Verificación y documentación de fase 2A

**Files:**
- Modify: `docs/architecture/authorization.md`, `docs/architecture/er.md`, `docs/api/README.md`, `docs/operations/admin.md`, `README.md`

**Interfaces:** reflejar endpoints reales, separación fase 2A/2B y bloqueos producción.

- [ ] **Step 1: Verificar** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test`, `npm run lint`, `npm run build`, `git diff --check`.
- [ ] **Step 2: Documentar** flujo de administración, protección de último SUPERADMIN, auditoría, campos legacy nullable, alcance, provisionamiento de cuentas pendiente; no recomendar deploy.
- [ ] **Step 3: Verificar** migración `run/revert` solo en BD aislada vacía `vv_ops_verify` (no `vv_test` con fixtures) y actualizar comandos de rollback.
- [ ] **Step 4: Revisar** que no haya rutas sin guards, cambios ajenos ni secretos en Git; commit `docs: describir administración local de fase dos`.
