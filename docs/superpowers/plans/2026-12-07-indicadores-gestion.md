# Indicadores de gestión Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ofrecer indicadores reales y CSV agregado de solicitudes para administrativos y responsables, sin inferir primera respuesta ni SLA.

**Architecture:** Un servicio NestJS calcula cohortes sobre requests e historial bajo instantánea SQL y ACL del área actual; un controller protegido expone dashboard/options/export. Una pantalla Angular con filtros usa ese contrato, preserva el alcance y etiqueta explícitamente cifras actuales frente a período.

**Tech Stack:** Node 20, NestJS 11, TypeORM/pg/PostgreSQL16, Angular20/Material, Vitest/Supertest.

**Spec:** `docs/superpowers/specs/2026-12-07-indicadores-gestion-design.md`

## Global Constraints

- Exclusivamente local; no usar base FACE/Chatwoot ni tocar secretos/infra; no push sin CONFIRMAR rama destino otra vez antes de cada push; sin deploy con bloqueos.
- Fuente únicamente requests y request_history; no inferir respuesta de nota/asignación ni calcular SLA sin definición; nunca cifras ficticias.
- Fechas UTC [from,to), zona civil Tucumán para días; máximo 366 días, por defecto últimos 30 días. Dimensiones actuales; área ACTUAL de solicitud, no área histórica.
- SUPERADMIN/ADMIN_FACE global, RESPONSABLE_AREA solo membresías activas, OPERADOR 403. ACL SQL y export idénticos; sin títulos/contactos/notas/identificadores de personas en listados agregados.
- `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test` con fixtures transaccionales. No hay migración nueva fase5; no revertir vv_test; no Chatwoot real.

---

### Task 1: Contrato y alcances del dashboard

**Files:** Create `apps/api/src/dashboard/{dashboard.controller.ts,dashboard.dto.ts,dashboard.service.ts}`; Test `apps/api/test/dashboard-access.spec.ts`; Modify `apps/api/src/{app.module.ts,access/permissions.ts}`.

**Interfaces:** `DashboardQueryDto {from?,to?,departmentId?,categoryId?,channel?,assignedUserId?}`; `DashboardService.report(actorId,query)`; GET `/api/v1/dashboard`, GET `/api/v1/dashboard/options`; SessionGuard+AccessGuard `dashboard:read`; sin rutas públicas.

- [x] **Step 1: RED**. Fixture local con áreas A/B vacías, admin, responsable de A y operador; probar anon 401, operador 403, responsable dashboard B 403 y A 200, options responsable sin área B y admin con A/B, fechas inválidas/intervalo >366d 400. Task2 introduce solicitudes y verifica que los conteos nunca mezclen áreas.
```ts
expect((await request(server).get(`/api/v1/dashboard?departmentId=${areaB}`).set('Cookie', responsibleCookie)).status).toBe(403);
expect((await request(server).get('/api/v1/dashboard').set('Cookie', operatorCookie)).status).toBe(403);
```
- [x] **Step 2: Ejecutar RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- dashboard-access` → 404 (no hay controller).
- [x] **Step 3: GREEN**. Añadir permisos `dashboard:read` y `dashboard:export` a admins y responsable, no operador. DTO validado (UTC ISO `Z` y fechas de calendario válidas, UUID, canal permitido, whitelist y no parámetros desconocidos). Servicio resuelve área global vs membresía activa, prohíbe B con 403 y construye filtros SQL parametrizados con `EXISTS user_departments` para no global. `options` limita áreas y operadores elegibles en SQL y ofrece categorías activas.
```sql
AND d.active=true AND EXISTS
  (SELECT 1 FROM user_departments ud WHERE ud.user_id=$actor AND ud.department_id=r.department_id)
```
- [x] **Step 4: Verificar y commit** prueba dirigida y suite API completa, `npm run lint && npm run build`, `git diff --check`; commit `feat(dashboard): proteger indicadores por área`.

### Task 2: Fórmulas verificadas de período y situación actual

**Files:** Modify `apps/api/src/dashboard/dashboard.service.ts`; Test `apps/api/test/dashboard-metrics.spec.ts`.

**Interfaces:** `DashboardService.report` devuelve `{generatedAt,period,timeZone,received,resolved,distinctResolvedRequests,pendingNow,inProgressNow,unassignedNow,reopened,reopenedRequests,reopenRate,resolutionHours,firstResponseHours,overdue,trend,byChannel,byCategory,byDepartment,operatorLoad,oldestOpen}` conforme spec. `operatorLoad` es un total agregado `{assignedNow:number}` sin nombres ni IDs de personas; `assignedUserId` sigue permitido como filtro autorizado. Se calcula mediante transacción `REPEATABLE READ READ ONLY` con ACL/membresía verificadas **dentro** de esa instantánea y mismo `WHERE` SQL para todos los subconjuntos. Contadores/medianas derivan de eventos del período, dimensiones actuales; no PII.

- [x] **Step 1: RED**. Fixture aislado con período `[2026-12-01T00:00:00Z,2026-12-04T00:00:00Z)`: una solicitud creada `2026-12-01T00:00:00Z`, dos eventos RESUELTA suyos `2026-12-02T00:00:00Z` y `2026-12-03T00:00:00Z` (tras cierre/reapertura), de modo que duraciones son 24 h y 48 h, promedio/mediana 36 h; otra solicitud creada antes, CLOSED previo y REOPENED en período; otra en área B y canal null. Verificar recibidas por `created_at`, resueltas por eventos, reopened distinto, denominador previo al período, pendingNow independiente de fecha, tendencias TZ y cero explícito, null métrica sin evidencia; mover request A→B prueba área actual.
```ts
expect(report.body).toMatchObject({
  received: 1, resolved: 2, distinctResolvedRequests: 1,
  resolutionHours: {sampleSize: 2, mean: 36, median: 36},
  firstResponseHours: {available: false},
  overdue: {available: false},
});
```
Usar esos timestamps fijos y expectativas independientes de producción. Para `oldestOpen` comprobar máximo 10 y sin PII. Verificar que fuera de alcance no afecta ningún contador.
- [x] **Step 2: Ejecutar RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- dashboard-metrics` → falta reporte real.
- [x] **Step 3: GREEN**. CTE `visible AS (SELECT r.id,... FROM requests r JOIN departments d ... WHERE <SQL del Task1>)` sin título/contacto/descr; subqueries agrupadas por CREATED y STATUS_CHANGED to_status RESUELTA y REOPENED, cierre anterior a `to`, `percentile_cont(0.5)`, NOW snapshot; agrupación días `AT TIME ZONE 'America/Argentina/Tucuman'` y completar ceros en período. Resultado numérico definido (0 o null cuando denominador no existe) y distribuciones/operador sin nombres PII. Guardar generatedAt del mismo instante del reporte.
```sql
SELECT count(*) FILTER (WHERE r.status IN ('RECIBIDA','PENDIENTE'))::int AS pending_now
FROM visible r;
```
- [x] **Step 4: Verificar y commit** pruebas dirigidas/full API, lint/build y diff check; commit `feat(dashboard): calcular cohortes y situación actual`.

### Task 3: CSV agregado seguro y auditado

**Files:** Create `apps/api/src/dashboard/dashboard.csv.ts`; Modify `apps/api/src/dashboard/{dashboard.controller.ts,dashboard.service.ts}`; Test `apps/api/test/dashboard-export.spec.ts`.

**Interfaces:** `DashboardService.export(actorId,query)` comparte cálculo con Task2 dentro de la **misma transacción** de lectura (`REPEATABLE READ`; para export, no READ ONLY porque escribe audit), registra `DATA_EXPORTED` con metadata de IDs/filtros seguros, retorna bytes CSV solo después de commit del audit. GET `/api/v1/dashboard/export`, `dashboard:export`, cabeceras `text/csv; charset=utf-8`, private no-store.

- [x] **Step 1: RED**. Responsable área B 403, operador 403; admin CSV métricas+dimensiones sin title/contactEmail/description/nota, fórmula categoria o área con nombre `=1+1` escapada; audit solo IDs+período; trigger transitorio DB provoca error audit → HTTP 500 genérico sin CSV ni logs PII, rollback y limpiar trigger en finally.
```ts
expect(csv.text).not.toContain('CONTACTO_PRIVADO_TEST');
expect(csv.text).toContain("'=1+1");
expect(log.metadata).toEqual({departmentId: areaA, from: start, to: end});
```
- [x] **Step 2: Ejecutar RED** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- dashboard-export` → falta ruta.
- [x] **Step 3: GREEN**. Extraer `calculateWithinRunner(runner,actorId,normalizedQuery)` de report para reusar en export sin abrir otra transacción; serializador de celdas CSV protege prefijos peligrosos tras espacios iniciales, comillas y CR/LF; filas agregadas con cabecera estática, ninguna fila request. Insert audit en el runner antes de commit y antes de retornar; excepciones SQL inesperadas → InternalServerErrorException sin causa/SQL/body en logs. Mantener ACL y snapshot mismos que dashboard.
```ts
const safe = /^[\s]*[=+\-@]/u.test(value) ? `'${value}` : value;
return `"${safe.replace(/"/g, '""')}"`;
```
- [x] **Step 4: Verificar y commit** pruebas dirigidas/full API, lint/build, diff check; commit `feat(dashboard): exportar indicadores agregados con auditoría`.

### Task 4: Pantalla Angular de indicadores

**Files:** Create `apps/web/src/app/features/dashboard/{dashboard.service.ts,dashboard.component.ts,dashboard.component.spec.ts}`; Modify `apps/web/src/app/{app.routes.ts,layout/shell.component.ts}` y test de shell si cambia navegación.

**Interfaces:** servicio GET `/api/v1/dashboard`, `/options`, `/export` con `withCredentials:true`; ruta `/indicadores` bajo Shell+authGuard, nav solo admin/responsable; componente sin bypass HTML, gráficos accesibles como tablas/tendencia SVG opcional.

- [x] **Step 1: RED**. Tests HttpTestingController: admin obtiene widgets de período, situación actual, no disponible SLA/respuesta y generatedAt; responsable lista solo áreas propias como options; operador no ve nav; cambio filtros invalida respuesta vieja, errors/retry; CSV usa mismos filtros, cookie y respuesta `Blob` con nombre local sin URL externa.
```ts
expect(http.expectOne('/api/v1/dashboard/options').request.withCredentials).toBe(true);
expect(fixture.nativeElement.textContent).toContain('Primera respuesta: no disponible');
```
- [x] **Step 2: Ejecutar RED** `npm test -w apps/web` → componentes inexistentes.
- [x] **Step 3: GREEN**. Filtros fecha/área/categoría/canal/operador; `requestId`/token para ignorar HTTP tardío; estados loading/vacío/error/retry; tarjetas con etiqueta de cohorte y situación actual, tendencias/distribuciones/oldestOpen sin PII, muestra de duración/reapertura, generatedAt con Intl TZ Tucumán. Botón CSV con misma query y control de acceso UI. Mantener paleta y foco institucional; sin rankings individuales ni datos simulados.
```ts
if (token !== this.latestRequest) return;
this.report = response;
```
- [x] **Step 4: Verificar y commit** suite web, full `npm test`, lint/build y diff check; commit `feat(web): visualizar indicadores reales por área`.

### Task 5: Manuales, consistencia y verificación

**Files:** Modify `README.md`, `docs/{architecture/{authorization,er}.md,api/README.md,operations/{admin,operador}.md}`; Test relevant API/web files if review reveals a gap.

**Interfaces:** documentar fórmulas/exclusiones/área actual, rango [from,to) UTC/días Tucumán, permisos/export/retención y 2 KPIs no disponibles. No migración nueva ni rollback.

- [ ] **Step 1: Revisar spec línea por línea** vs API/CSV/web y fijar gaps sólo tras test rojo en el seam apropiado; documentar explícitamente cohorte/eventos/estado actual y límites de interpretación.
```text
AC08: actor A no puede consultar/exportar área B, filtros alteran cifras reales, ningún número estático.
```
- [ ] **Step 2: Documentar** contratos y fórmula, permisos, error CSV, ausencia de evento de respuesta y SLA, sin afirmar despliegue ni datos institucionales aprobados.
```text
Resolución = evento STATUS_CHANGED → RESUELTA dentro de [from,to), área responsable actual.
```
- [ ] **Step 3: Verificación fresca** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test`, `npm run lint`, `npm run build`, `git diff --check`, `npm audit --omit=dev`; sin `audit fix --force`; nunca tocar ni revertir DB FACE/Chatwoot.
- [ ] **Step 4: Commit** `docs(dashboard): documentar cálculos y límites locales` y actualizar memoria; no push ni deploy sin gates.
