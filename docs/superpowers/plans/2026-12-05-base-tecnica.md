# Ventanilla Virtual Base Técnica Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar la fase 1: backend y frontend propios, persistencia PostgreSQL, login/logout revocable y permisos comprobables.

**Architecture:** Monorepo npm `apps/api` NestJS y `apps/web` Angular Material. PostgreSQL independiente con migraciones TypeORM explícitas; cookies de sesión opacas y guard centralizado, sin compartir tablas ni mensajes con Chatwoot.

**Tech Stack:** Node 20.20.2, npm 11.16, TypeScript estricto, NestJS, Angular + Angular Material, TypeORM/pg, PostgreSQL 16, Vitest, Docker/Dokploy (artefactos, no despliegue).

**Spec:** `docs/superpowers/specs/2026-12-05-base-tecnica-design.md` y [PDF de alcance completo](https://github.com/brandall2021/opencod/blob/main/Especificacion_Tecnica_Ventanilla_Virtual_FACE_UNT.pdf).

## Global Constraints

- Proyecto `ventanillavirtual` independiente de Chatwoot; no tocar su código/base ni duplicar conversaciones.
- API versionada `/api/v1`, UUID internos, timestamps UTC; mostrar fechas en `America/Argentina/Tucuman`.
- Backend autoriza por rol, permiso y área; política por defecto: denegar. No guardar tokens/passwords/DNI completos en logs.
- No inventar credenciales, dominio, account ID ni operador real. Seed ficticia solo en entorno local.
- No tocar Dokploy/Chatwoot de producción durante desarrollo local; push requiere confirmación de rama justo antes de ejecutarse.
- Migraciones controladas fuera del arranque automático; `.env.example` sin valores operativos.

---

## File Map

`apps/api/src/main.ts` configura la API; `apps/api/src/config` valida env; `apps/api/src/database` configura TypeORM y `database/migrations` contiene migraciones; `apps/api/src/auth` contiene identidad/sesiones; `apps/api/src/access` concentra matriz y alcance; `apps/api/src/audit` registra eventos sin secretos. `apps/web/src/app/core` gestiona sesión/guard, `apps/web/src/app/features/login` ingreso, `apps/web/src/app/layout` shell. `docs/architecture/er.md` guarda ER, `docs/deployment` instalación/rollback. No crear módulos de solicitudes o Chatwoot vacíos en fase 1.

### Task 1: API inicial verificable

**Files:**
- Create: `package.json`, `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`
- Create: `apps/api/src/main.ts`, `apps/api/src/app.module.ts`, `apps/api/src/health.controller.ts`
- Test: `apps/api/test/health.spec.ts`

**Interfaces:**
- Produces: `GET /health` → `{status:"ok"}`; `GET /ready` usa DB en Task 2; bootstrap global API `/api/v1` para rutas de negocio.

- [x] **Step 1: Escribir test HTTP rojo.**

```ts
const res = await request(app.getHttpServer()).get('/health');
expect(res.status).toBe(200);
expect(res.body).toEqual({ status: 'ok' });
```

- [x] **Step 2: Ejecutar `npm test -w apps/api -- health` y confirmar fallo por endpoint ausente.**
- [x] **Step 3: Crear Nest app mínimo:**

```ts
@Controller()
export class HealthController {
  @Get('/health') health() { return { status: 'ok' }; }
}
```

`main.ts` escucha en `127.0.0.1:3000` en local / `0.0.0.0` en contenedor; `app.setGlobalPrefix('api/v1', {exclude:['health','ready']})`; `enableShutdownHooks()`. Configurar Vitest con `@nestjs/testing` y Supertest.
- [x] **Step 4: Reejecutar test, `npm run build -w apps/api` y `npm run lint -w apps/api`.**
- [x] **Step 5: Commit `feat(api): iniciar NestJS y healthcheck`.**

### Task 2: Persistencia propia y migración inicial

**Files:**
- Create: `apps/api/src/database/data-source.ts`, `database/migrations/initial.migration.ts`, `apps/api/src/config/env.ts`
- Modify: `apps/api/src/app.module.ts`, `apps/api/src/health.controller.ts`, `apps/api/package.json`
- Test: `apps/api/test/migrations.spec.ts`, `apps/api/test/readiness.spec.ts`

**Interfaces:**
- Produces: `createDataSource(databaseUrl:string): DataSource`, CLI `migration:run`/`migration:revert`; DB schema `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `departments`, `user_departments`, `sessions`, `audit_logs`; `GET /ready` → 200 solo si `SELECT 1` y esquema aplicado; 503 de lo contrario.

- [x] **Step 1: Test de migración sobre BD de prueba exclusiva `vv_test` (nunca face_test):**

```ts
await dataSource.runMigrations();
const rows = await dataSource.query(
  "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name='sessions'",
);
expect(rows).toHaveLength(1);
```

- [x] **Step 2: Ejecutar `npm test -w apps/api -- migrations` y confirmar ausencia de la tabla.**
- [x] **Step 3: Crear migración TypeORM transaccional: UUID PK; `users.email` UNIQUE, `roles.code` UNIQUE, relaciones FK, `sessions.token_hash` UNIQUE y `revoked_at`, índice `sessions(user_id,expires_at)`, `audit_logs.created_at timestamptz`; down invierte solo en entorno de prueba. Config: `DATABASE_URL` obligatorio, URL válida `postgres://` o `postgresql://`; no añadir `JWT_ACCESS_SECRET` cuando no se emiten JWT; no aceptar secretos de ejemplo en producción.**

```ts
export function createDataSource(databaseUrl: string): DataSource {
  return new DataSource({ type: 'postgres', url: databaseUrl, migrations: [InitialMigration], synchronize: false });
}
```

- [x] **Step 4: Reejecutar tests de migración/readiness y probar migrar desde cero en BD `vv_test` aislada.**
- [x] **Step 5: Commit `feat(database): crear esquema inicial y readiness`.**

### Task 3: Login local, sesión revocable y auditoría

**Files:**
- Create: `apps/api/src/auth/auth.controller.ts`, `auth.service.ts`, `auth.module.ts`, `session.guard.ts`, `login.dto.ts`
- Create: `apps/api/src/audit/audit.service.ts`, `apps/api/src/config/security.ts`
- Test: `apps/api/test/auth.e2e-spec.ts`

**Interfaces:**
- Produces: `POST /api/v1/auth/login` body `{email,password}`; cookie `vv_session` opaca HttpOnly/SameSite=Lax/Secure bajo HTTPS; `GET /api/v1/auth/me` público solo con sesión válida; `POST /api/v1/auth/logout` revoca por hash; `SessionGuard` inyecta identidad activa; auditoría LOGIN_SUCCESS/LOGIN_FAILURE/LOGOUT sin password.

- [x] **Step 1: Tests rojos con usuario ficticio y hash Argon2id:**

```ts
expect((await request(server).post('/api/v1/auth/login').send({email:'operador@example.invalid',password:'mal'})).status).toBe(401);
const login = await request(server).post('/api/v1/auth/login').send({email:'operador@example.invalid',password:'correcta'});
expect(login.headers['set-cookie'][0]).toContain('HttpOnly');
expect((await request(server).get('/api/v1/auth/me').set('Cookie', login.headers['set-cookie'])).status).toBe(200);
```

- [x] **Step 2: `npm test -w apps/api -- auth` debe fallar por ruta/servicio ausente.**
- [x] **Step 3: Implementar DTO validado, Argon2id verify, tiempo de respuesta indistinguible para usuario desconocido, token aleatorio 32 bytes con hash SHA-256 solo en DB, vencimiento 8h, revocación, cookie limpia al salir, y consulta usuario activo en cada acceso. Audit log con acción/actor y metadatos mínimos. Añadir rate limit por identidad + IP; dejar claro en docs que almacenamiento local solo es aceptable para una instancia dev. Validar `Origin` permitido en operaciones con cookie.**

```ts
const token = randomBytes(32).toString('base64url');
const tokenHash = createHash('sha256').update(token).digest('hex');
```

- [x] **Step 4: Tests login válido/inválido/inactivo, logout y reuso cookie revocada, rate limit, CSRF, ausencia de contraseña en logs, build/lint.**
- [x] **Step 5: Commit `feat(auth): iniciar sesiones revocables y auditoría`.**

### Task 4: Matriz de permisos y aislamiento por área

**Files:**
- Create: `apps/api/src/access/permissions.ts`, `access.guard.ts`, `scope.service.ts`
- Create: `database/seeds/dev-seed.ts`, `apps/api/src/departments/departments.controller.ts`
- Test: `apps/api/test/access.e2e-spec.ts`

**Interfaces:**
- Produces: `@RequirePermission('departments:read')`, `@RequireDepartmentScope('id')`; `GET /api/v1/departments/:id` recurso real de lectura de nombre/UUID de área, nunca lista transversal para un operador; mapear roles SUPERADMIN, ADMIN_FACE, RESPONSABLE_AREA, OPERADOR; sembrar membresías y área ficticia solo dev.

- [x] **Step 1: Test rojo rol OPERADOR → 403 en acción `departments:read`; RESPONSABLE_AREA de área A → 403 para área B aun con ID conocido.** `users:write` no tiene endpoint real en fase 1.

```ts
expect((await request(server).get(`/api/v1/departments/${otherDepartmentId}`).set('Cookie', areaCookie)).status).toBe(403);
```

- [x] **Step 2: Ejecutar `npm test -w apps/api -- access` y confirmar 404/200 indebido.**
- [x] **Step 3: Matriz central con privilegios mínimos y guard aplicado en backend; consultar memberships activas en BD y rechazar acceso cruzado, incluido payload de `departmentId`; documentar permisos en `docs/architecture/authorization.md`. NO crear usuarios con contraseñas de muestra en semilla de producción.**

```ts
export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  SUPERADMIN: ['users:read','users:write','departments:read','departments:write','roles:write'],
  ADMIN_FACE: ['users:read','users:write','departments:read','departments:write'],
  RESPONSABLE_AREA: ['departments:read'],
  OPERADOR: [],
};
```

- [x] **Step 4: Tests 401/403/200 (permiso y área), build/lint.**
- [x] **Step 5: Commit `feat(access): centralizar permisos y alcance por área`.**

### Task 5: Interfaz Angular de ingreso y sesión

**Files:**
- Create: `apps/web/` con Angular CLI/Material standalone y configuración de tests Vitest
- Create: `apps/web/src/app/core/auth.service.ts`, `auth.guard.ts`
- Create: `apps/web/src/app/features/login/login.component.ts`, `apps/web/src/app/layout/shell.component.ts`
- Test: `apps/web/src/app/features/login/login.component.spec.ts`, `apps/web/src/app/core/auth.guard.spec.ts`

**Interfaces:**
- Consumes: `/api/v1/auth/login`, `/api/v1/auth/me`, `/api/v1/auth/logout` de Task 3.
- Produces: `/login` pública, `/` protegida con shell y cierre de sesión; HTTP `withCredentials:true`; sin token en localStorage.

- [x] **Step 1: Test rojo: formulario inválido no hace POST; válido envía credenciales y navega; GET `/me` fallido redirige `/login`; logout envía POST.**

```ts
expect(http.expectOne('/api/v1/auth/login').request.withCredentials).toBe(true);
```

- [x] **Step 2: Correr `npm test -w apps/web` y confirmar fallo por componente/ruta ausente.**
- [x] **Step 3: Construir componentes Angular Material, formularios reactivos y guard funcional con estados carga/error; menú administrativo diferido al no existir todavía rutas reales. Colores institucionales sobrios sin logo inventado; foco/labels/teclado y vista tablet.**
- [x] **Step 4: Test completo, `npm run build -w apps/web`, `npm run lint -w apps/web`.**
- [x] **Step 5: Commit `feat(web): agregar ingreso y panel de sesión`.**

### Task 6: Operación segura, instalabilidad y verificación

**Files:**
- Create: `.env.example`, `infra/docker/api.Dockerfile`, `infra/docker/web.Dockerfile`, `infra/dokploy/README.md`
- Create: `docs/deployment/local.md`, `docs/deployment/rollback.md`, `docs/architecture/er.md`, `docs/operations/admin.md`, `docs/operations/operador.md`, `docs/api/README.md`
- Modify: `README.md`, `package.json`
- Test: `apps/api/test/config.spec.ts`, `apps/api/test/health.spec.ts`

**Interfaces:** startup rechaza env faltantes; script `npm run migration:run -w apps/api` separado de inicio; instalación desde cero reproducible; `/health`, `/ready`, OpenAPI de rutas reales.

- [x] **Step 1: Tests rojos de config sin DB URL/secretos adecuados y readiness sin DB:**

```ts
expect(() => validateEnv({ NODE_ENV:'production', DATABASE_URL:'' })).toThrow();
expect((await request(server).get('/ready')).status).toBe(503);
```

- [x] **Step 2: Ejecutar `npm test -w apps/api -- config` y comprobar fallos esperados.**
- [x] **Step 3: Config validada con `.env.example` no funcional; Dockerfiles sin secretos y sin migración automática; documentación de instalación PostgreSQL propia, backup/restauración **en entorno de prueba**, rollback aplicativo y migratorio, OpenAPI, ER inicial y permisos. No crear despliegues Dokploy ni credenciales durante esta tarea.**
- [x] **Step 4: Ejecutar tests backend/web, lint/build backend/web; correr migración y rollback sobre BD aislada `vv_ops_verify` sin datos reales (no sobre `vv_test` con fixtures); validar `git diff --check` + ausencia de secretos.**
- [x] **Step 5: Commit `docs(operations): documentar instalación y despliegue seguro`.**

## Self-review

Cada módulo de fase 1 figura en Tasks 1–6. Lo diferido del PDF (usuarios CRUD, equipos, categorías, solicitudes, Chatwoot real, dashboard, FAQ, MinIO, SSO, MFA) queda explícitamente en fases posteriores, sin rutas ficticias. Referencias cruzadas: Task 1 crea API, Task 2 DB, Task 3 auth, Task 4 access, Task 5 UI y Task 6 operación. La inspección fase 0 se documenta en `docs/architecture/discovery.md`.
