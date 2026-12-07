# Integración de referencias Chatwoot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vincular solicitudes con conversaciones Chatwoot verificadas y recibir eventos externos firmados sin copiar mensajes ni afectar el flujo local.

**Architecture:** Migración aditiva para enlaces 0..N, caché externa mínima y recibos idempotentes; cliente Chatwoot aislado con configuración opcional y transporte falso para tests; rutas Nest privadas para enlaces y pública solo para webhook firmado. Angular muestra referencias externas/degradación sin exponer token.

**Tech Stack:** Node 20, NestJS 11/Express, TypeORM/PostgreSQL 16, Angular 20/Material, Vitest/Supertest.

**Spec:** `docs/superpowers/specs/2026-12-07-chatwoot-integration-design.md`

## Global Constraints

- Solo desarrollo local, sin cuenta/credenciales reales; no registrar webhooks ni modificar Chatwoot, FACE o Dokploy. Para cada push futuro confirmar rama explícita. No desplegar con los bloqueos institucionales pendientes.
- `display_id` de conversación se identifica **dentro** de `account_id`; no confundir con PK interno REST. El webhook `id` es el display_id.
- Nunca persistir, responder ni loguear payload HTTP crudo, mensajes, contactos, tokens o secreto. Audit logs ID-only; los eventos externos no cambian estados ni historial de solicitudes.
- Probar únicamente en `vv_test` aislada `127.0.0.1:5544` con fixtures; migration revert solo `vv_ops_verify` vacía después de verificar filas cero.
- Preservar las rutas y permisos existentes, incluidos `requests:read/manage` y scope por área ACTUAL; las consultas locales siguen funcionando si Chatwoot no responde.

---

## File map

- `database/migrations/chatwoot-links.migration.ts`, `apps/api/src/database/data-source.ts`: tablas propias de integración.
- `apps/api/src/chatwoot/{chatwoot.config.ts,chatwoot.client.ts,chatwoot.links.service.ts,chatwoot.links.controller.ts,chatwoot.webhook.service.ts,chatwoot.webhook.controller.ts,chatwoot.module.ts}`: configuración, adaptador HTTP, enlaces, webhook y wiring. `ChatwootModule` importa `AuthModule` (exporta DatabaseService/SessionGuard) y provee `ScopeService`, `AccessGuard`, servicios y cliente; AppModule importa ChatwootModule. Separar cliente de rutas/DB para no dejar pasar contenido externo.
- `apps/api/src/main.ts`: body raw de webhook antes de JSON global; `apps/api/test/{chatwoot-migration,chatwoot-client,chatwoot-links,chatwoot-webhook}.spec.ts`: seams DB/HTTP/cliente inyectado.
- `apps/web/src/app/features/requests/{request.service.ts,request-detail.component.ts,request-detail.component.spec.ts}`: sección de enlaces en detalle existente; sin editor de mensajes.
- `docs/{architecture/er.md,architecture/authorization.md,api/README.md,operations/admin.md,deployment/rollback.md}`, `README.md`, `.env.example`: contrato y restricciones operativas.

### Task 1: Migración aditiva propia

**Files:** Create `database/migrations/chatwoot-links.migration.ts`, `apps/api/test/chatwoot-migration.spec.ts`; Modify `apps/api/src/database/data-source.ts`.

**Interfaces:** `ChatwootLinksMigration2026120700005`; tablas `request_conversations(request_id,account_id,display_id,...)`, `chatwoot_conversations(account_id,display_id,...)`, `chatwoot_deliveries(account_id,delivery_key,...)`.

- [x] **Step 1 RED:** Test `createDataSource(testUrl)` con guard de `vv_test`, `runMigrations()`, `SELECT to_regclass('public.request_conversations')`, `...chatwoot_conversations`, `...chatwoot_deliveries`; insertar dos enlaces a una solicitud de fixture con account/display distintos y verificar UNIQUE de `(request_id,account_id,display_id)`, FK. Dentro de transacción con `ROLLBACK` para no ensuciar otras suites:

```ts
expect(tables.map((row) => row.name)).toEqual(['request_conversations', 'chatwoot_conversations', 'chatwoot_deliveries']);
```

- [x] **Step 2 RED:** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test -w apps/api -- chatwoot-migration`; falla por tablas inexistentes.
- [x] **Step 3 GREEN:** Migración SQL crea tres tablas con `bigint > 0`, FKs `ON DELETE RESTRICT`, unique triple/PK par, `delivery_key char(64)` único por cuenta, indices request/lookup y `received_at`; `down()` elimina SOLO estas tres en orden inverso. Registrar clase en `createDataSource()` (no editar migraciones históricas).
- [x] **Step 4 verificar y commit:** test dirigido + `npm run lint && npm run build`, `git diff --check`; commit `feat(database): persistir vínculos y recibos de Chatwoot`.

### Task 2: Cliente HTTP seguro, opcional y proyectado

**Files:** Create `apps/api/src/chatwoot/{chatwoot.config.ts,chatwoot.client.ts}`, `apps/api/test/chatwoot-client.spec.ts`; Modify `apps/api/src/app.module.ts`.

**Interfaces:** `getChatwootConfig(env)` retorna `null` si configuración incompleta; sino `{apiBaseUrl,accountId,token,webhookSecret,appOrigin?}`. `ChatwootClient.verify(accountId:number,displayId:number): Promise<{displayId:number;externalStatus:string;inboxId:number|null;lastExternalAt:string|null}>`; fetch inyectable en test y fake respuesta con `messages`/`meta.sender`, jamás se retornan.

- [x] **Step 1 RED:** Tests con `fetch` falso: entrada `{id:17,display_id:42,status:'open',inbox_id:3,messages:[{content:'PII'}],meta:{sender:{email:'PII'}}}` se proyecta solo a `{displayId:42,externalStatus:'open',inboxId:3,lastExternalAt:null}`. Display ID distinto/status no permitido → fallo genérico; timeout/429 → como máximo segundo GET, 404 → conversación no verificable, token jamás en URL/log; config `http://127.0.0.1` rechazada, incompleta desactiva. `Redirect: error`, límite de bytes, timeout y concurrencia acotados probados en adapter.
- [x] **Step 2 RED:** `npm test -w apps/api -- chatwoot-client` falla por módulo ausente.
- [x] **Step 3 GREEN:** URL HTTPS absoluta sin credenciales/query/hash; números positivos safe integers; Account/token/secret de env server-only, sin fallback de secretos. GET fijo `/api/v1/accounts/${accountId}/conversations/${displayId}`, bearer header, `redirect:'error'`, AbortSignal.timeout(3000), respuesta acotada antes de JSON; retry una vez solo GET red/429/502/503/504 con backoff corto, semáforo simple con tope. Cualquier error transportado como excepción genérica propia sin cause/response crudos; mapear 404 vs indisponibilidad sin filtrar PII. El proveedor `ChatwootClient` se registra en `ChatwootModule` durante Task 3 y permite override del proveedor en tests; no invocar red real.
- [x] **Step 4 verificar y commit:** test dirigido, full API, lint/build/diff check; commit `feat(chatwoot): verificar conversaciones mediante cliente seguro`.

### Task 3: API de vínculos con control de área

**Files:** Create `apps/api/src/chatwoot/{chatwoot.links.service.ts,chatwoot.links.controller.ts,chatwoot.module.ts}`, `apps/api/test/chatwoot-links.spec.ts`; Modify `apps/api/src/app.module.ts`.

**Interfaces:** `GET /api/v1/requests/:id/conversations`, `POST /api/v1/requests/:id/conversations {accountId,displayId,version}`; SessionGuard y AccessGuard con `requests:read/manage` + OriginGuard POST. `ChatwootLinksService.list(actorId,requestId)`, `.link(actorId,requestId,{accountId,displayId,version})`; cliente de Task2.

- [ ] **Step 1 RED:** Fixture 2 áreas + roles ADMIN_FACE/RESPONSABLE_AREA/OPERADOR, cookie real; GET solo scope de solicitud actual, admin POST verificado → 201 y GET lista mínima, segundo vínculo y otra solicitud con mismo display ID permitidos; duplicado 409, versión vieja 409, operador 403, sin Origin 403, sesión ausente 401. Fake response contiene mensajes/emails y `JSON.stringify(res.body)` NO los contiene; audit solo `{requestId,conversationLinkId}`. Simular verificación lenta y derivación A→B antes de commit: vincular de A →403/409 y DB intacta. 404 externo→409, 503 externo→503; GET solicitud local continúa 200.
- [ ] **Step 2 RED:** `npm test -w apps/api -- chatwoot-links` falla por 404 de rutas.
- [ ] **Step 3 GREEN:** Verificar cuenta configurada, GET externo antes de transacción; bajo `SELECT ... FOR UPDATE` revalidar versión y `ScopeService.allowed(...,'requests:manage',department_id)` y area activa, insert link/cache projection + audit ID-only dentro de mismo commit. No incrementar versión de solicitud ni escribir `request_history`. Lectura local `SELECT` enlaza caché, filtra por scope actual. SQL unique→409, error DB inesperado→500 genérico sin cause ni parámetros; no loguear payload. Provider inyectable para fake.
- [ ] **Step 4 verificar y commit:** focused/full API, lint/build/diff check; commit `feat(chatwoot): vincular conversaciones verificadas a solicitudes`.

### Task 4: Recepción webhook firmada e idempotente

**Files:** Create `apps/api/src/chatwoot/{chatwoot.webhook.service.ts,chatwoot.webhook.controller.ts}`, `apps/api/test/chatwoot-webhook.spec.ts`; Modify `apps/api/src/{main.ts,app.module.ts}` y módulo Task3.

**Interfaces:** `POST /api/v1/integrations/chatwoot/webhook` con `Buffer` sin JSON previo; `ChatwootWebhookService.receive(raw:Buffer,headers:Record<string,string|undefined>)` verifica firma/tiempo/cuenta, proyecta `{accountId,displayId,event,externalStatus,inboxId}`, inserta receipt+cache solo vinculada en transacción.

- [ ] **Step 1 RED:** Usar boot HTTP que instale misma cadena de parser de main; firmar `timestamp + '.' + rawBytes` con HMAC de secreto ficticio; enviar JSON que incluya `messages/meta.sender`. Primera vez 202, repetir idéntico con/sin `X-Chatwoot-Delivery` 202 sin nuevos receipts; payload/timestamp alterado/firma errónea/secret ausente 401/503, body grande 413, cuenta/evento/ID inválido 400. Verificar `requests.status`, `request_history`, `audit_logs` sin cambios; caché mínima solo para conversación vinculada, receipt sin payload ni PII; fallo DB transaccional→503 sin receipt. Intentar entrega firmada con status `resolved` no cierra solicitud.
- [ ] **Step 2 RED:** `npm test -w apps/api -- chatwoot-webhook` falla por 404 de endpoint.
- [ ] **Step 3 GREEN:** Parser `express.raw({type:'application/json',limit:'64kb'})` en ruta exacta **antes** de `express.json` existente; exportar instalador reutilizable para boot de test. Controller extrae Buffer, headers allowlist; HMAC timingSafeEqual, timestamp epoch tolerancia 300s; delivery key HMAC de delivery id o bytes autenticados, única por cuenta; `INSERT ... ON CONFLICT DO NOTHING RETURNING id` y proyección/status en una transacción. Receipts duplicados no escriben cache; `processed_at=now()` tras proyección; sin vínculo no actualizar caché. No propagar QueryFailedError a logs; respuestas 202 genéricas.
- [ ] **Step 4 verificar y commit:** focused/full API, lint/build/diff check; commit `feat(chatwoot): registrar webhooks firmados sin duplicar eventos`.

### Task 5: Detalle Angular con degradación

**Files:** Modify `apps/web/src/app/features/requests/{request.service.ts,request-detail.component.ts,request-detail.component.spec.ts}`.

**Interfaces:** `RequestService.conversations(requestId)` GET, `.linkConversation(requestId,body)` POST withCredentials, typed response mínimo; UI separa estado local/externo, no navega a URL arbitraria ni muestra mensajes.

- [ ] **Step 1 RED:** Component test con HttpTestingController: muestra lista de referencias y badge externo sin mensajes/PII, no ofrece enlace a host no configurado, operador no puede crear vínculo, admin enlaza y versión se envía; respuesta 503 indica indisponibilidad pero solicitud local sigue visible, 409 conserva formulario y propone recargar, derivación/403 borra detalle y vínculos previamente visibles.
- [ ] **Step 2 RED:** `npm test -w apps/web` falla por UI/enlaces ausentes.
- [ ] **Step 3 GREEN:** Sección Angular Material en detalle, vínculo manual solo admin/responsable, números positivos, estado degradado explícito; nunca insertar HTML externo ni `window.open` sin origen HTTPS Chatwoot permitido configurado, UI sin URL hasta verificarla. Invalidar respuestas HTTP tardías con `loadToken` existente al perder scope/cambiar solicitud, igual que historial.
- [ ] **Step 4 verificar y commit:** full web, lint/build/diff check; commit `feat(web): mostrar vínculos Chatwoot sin bloquear solicitudes`.

### Task 6: Documentar y verificar fase 4 local

**Files:** Modify `README.md`, `.env.example`, `docs/architecture/{er,authorization}.md`, `docs/api/README.md`, `docs/operations/admin.md`, `docs/deployment/rollback.md`; tests de Tasks2–5 si aparecen gaps reproducibles.

**Interfaces:** fuentes contrato versionado, flags deshabilitados por defecto, bootstrap de webhook **manual y autorizado** (fuera de esta fase), runbook de 503/rotación sin revelar token, retención pendiente, no automatismos ni deploy.

- [ ] **Step 1:** Comprobar spec AC09–AC11 frente a endpoints y test de privacidad con payload inesperado; escribir RED previo a cualquier corrección. No declarar producción lista.
- [ ] **Step 2:** Documentar ER, ACL, contrato webhook/limitaciones de idempotencia, API/scope, integración deshabilitada si faltan credenciales, operaciones/rollback y decisiones FACE pendientes. `.env.example` solo nombres de variables (sin IDs/secrets reales).
- [ ] **Step 3:** `VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test npm test`, `npm run lint`, `npm run build`, `git diff --check`, `npm audit --omit=dev` (reportar hallazgos). Migración run→revert→run solo en `vv_ops_verify` después de comprobar 0 filas en todas sus tablas, preservando tablas anteriores.
- [ ] **Step 4:** commit `docs(chatwoot): documentar integración local y límites operativos`; informar verificación y bloqueos, sin push ni deploy automáticos.
