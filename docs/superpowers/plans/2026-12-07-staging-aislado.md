# Staging aislado de Ventanilla Virtual Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preparar y, si se cumplen todos los controles, desplegar un staging aislado de Ventanilla Virtual con PostgreSQL propio, acceso restringido y HTTPS válido, sin datos reales.

**Architecture:** Un stack Compose independiente aloja una API, una web y PostgreSQL 16 con volumen persistente; solo la web se enruta por el proxy. Migraciones, respaldo/restauración y bootstrap son pasos explícitos, separados del arranque. La exposición externa es un paso final y reversible que requiere TLS CA válido y control de acceso probado sobre web y API.

**Tech Stack:** Node 20, NestJS 11, Angular 20, PostgreSQL 16, Docker Compose, nginx, Dokploy y Traefik.

**Spec:** `docs/superpowers/specs/2026-12-07-staging-aislado-design.md`

## Global Constraints

- Nunca reutilizar contenedor/BD/credenciales/red de Chatwoot ni FACE; nunca revertir `vv_test` con fixtures. Sin datos reales, cuentas institucionales, integración Chatwoot ni semillas de usuarios.
- Un único staging de una sola instancia; producción permanece bloqueada por provisión API, rate limit/proxy multiinstancia, vulnerabilidades transitivas, reglas FACE y custodia de secretos.
- No exponer ningún servicio hasta verificar barrera de acceso + TLS con certificado CA válido. Dokploy **no proporciona HTTPS para dominios gratuitos `sslip.io`** en su flujo integrado; emisión explícita ACME es una hipótesis que debe probarse. Certificado autofirmado o `curl -k` no pasan el gate.
- Solo web enrutada, nginx proxya `/api/`; API y PostgreSQL sin `ports` ni router externo. `APP_ORIGIN` coincide exactamente con el HTTPS público. Secrets solo en gestor remoto, nunca archivos versionados, chat ni logs.
- Commits locales autorizados; **antes de cada push confirmar nuevamente rama fuente/destino**. No desplegar cambios no publicados sin confirmar remoto, commit y permisos. Trabajo remoto sólo en recursos nuevos exclusivos, nunca en Chatwoot.

---

### Task 1: Manifiesto reproducible y verificación local

**Files:** Create `infra/dokploy/staging.compose.yml`, `infra/dokploy/staging-check.mjs`; Modify `infra/dokploy/README.md`, `package.json`.

**Interfaces:** `npm run staging:check` valida de forma estática el Compose del staging; `docker compose -f infra/dokploy/staging.compose.yml config --quiet` valida sintaxis con variables ficticias. Compose solo referencia variables secretas `${VV_STAGING_DB_*}` y `${VV_STAGING_BASIC_AUTH_*}` entregadas desde Dokploy, nunca valores.

- [x] **Step 1 (RED):** Crear verificador que comprueba existencia del manifiesto y exige servicios `db`, `api`, `web`, volumen para `/var/lib/postgresql/data`, `postgres:16`, Dockerfiles de este repo, ausencia de `ports:`, ausencia de valores `CHATWOOT_*`, router Traefik websecure con middleware BasicAuth + resolver ACME y `traefik.enable` deshabilitado por defecto. Ejecutar `node infra/dokploy/staging-check.mjs`: falla porque aún falta el manifiesto.
  ```js
  // Aserciones mínimas del contrato del verificador, sin imprimir config ni secretos:
  assert.deepEqual(Object.keys(config.services).sort(), ['api', 'db', 'web']);
  assert.equal(config.services.web.labels['traefik.enable'], 'false');
  assert.equal(config.services.db.ports, undefined);
  assert.equal(config.services.api.ports, undefined);
  assert.equal(config.services.web.ports, undefined);
  assert.ok(config.services.web.labels['traefik.http.routers.vv-staging-secure.tls.certresolver']);
  assert.match(config.services.web.labels['traefik.http.middlewares.vv-staging-auth.basicauth.users'], /:/);
  ```
- [x] **Step 2 (GREEN):** Agregar Compose con `db` Postgres16 + healthcheck + volumen, API en red privada con `DATABASE_URL=postgresql://${VV_STAGING_DB_USER}:${VV_STAGING_DB_PASSWORD}@db:5432/${VV_STAGING_DB_NAME}` y `NODE_ENV=production`, `EXPOSE_DOCS=false`, `APP_ORIGIN=${VV_STAGING_ORIGIN}`, web nginx proxy a API. Sin `ports` ni dominios Dokploy automáticos. Router en **web solamente** condicionado a `${VV_STAGING_PUBLIC:-false}`: HTTPS con BasicAuth hash y `tls.certresolver=letsencrypt`, HTTP únicamente redirección a HTTPS; activación solo al configurar y comprobar ACME y controles, si Isolated Deployments reescribe redes adaptar antes de publicar. Secretos no interpolados en logs.
  ```yaml
  services:
    db:
      image: postgres:16-alpine
      environment:
        POSTGRES_DB: ${VV_STAGING_DB_NAME:?}
        POSTGRES_USER: ${VV_STAGING_DB_USER:?}
        POSTGRES_PASSWORD: ${VV_STAGING_DB_PASSWORD:?}
      volumes:
        - vv_staging_pg:/var/lib/postgresql/data
      networks: [private]
      healthcheck:
        test: ["CMD-SHELL", "pg_isready -U \"$${POSTGRES_USER}\" -d \"$${POSTGRES_DB}\""]
        interval: 10s
        timeout: 5s
        retries: 5
      restart: unless-stopped
    api:
      build:
        context: ../..
        dockerfile: infra/docker/api.Dockerfile
      environment:
        NODE_ENV: production
        DATABASE_URL: postgresql://${VV_STAGING_DB_USER:?}:${VV_STAGING_DB_PASSWORD:?}@db:5432/${VV_STAGING_DB_NAME:?}
        APP_ORIGIN: ${VV_STAGING_ORIGIN:?}
        EXPOSE_DOCS: "false"
      depends_on:
        db: {condition: service_healthy}
      networks: [private]
      restart: unless-stopped
    web:
      build:
        context: ../..
        dockerfile: infra/docker/web.Dockerfile
      depends_on: [api]
      networks: [private]
      restart: unless-stopped
      labels:
        traefik.enable: "${VV_STAGING_PUBLIC:-false}"
        traefik.http.routers.vv-staging-secure.rule: "Host(`${VV_STAGING_HOST:?}`)"
        traefik.http.routers.vv-staging-secure.entrypoints: websecure
        traefik.http.routers.vv-staging-secure.tls: "true"
        traefik.http.routers.vv-staging-secure.tls.certresolver: letsencrypt
        traefik.http.routers.vv-staging-secure.middlewares: vv-staging-auth
        traefik.http.middlewares.vv-staging-auth.basicauth.users: "${VV_STAGING_BASIC_AUTH_USER:?}:${VV_STAGING_BASIC_AUTH_HASH:?}"
        traefik.http.routers.vv-staging-secure.service: vv-staging-web
        traefik.http.services.vv-staging-web.loadbalancer.server.port: "80"
        traefik.http.routers.vv-staging-http.rule: "Host(`${VV_STAGING_HOST:?}`)"
        traefik.http.routers.vv-staging-http.entrypoints: web
        traefik.http.routers.vv-staging-http.middlewares: vv-staging-https-only
        traefik.http.routers.vv-staging-http.service: vv-staging-web
        traefik.http.middlewares.vv-staging-https-only.redirectscheme.scheme: https
        traefik.http.middlewares.vv-staging-https-only.redirectscheme.permanent: "true"
  networks:
    private: {internal: true}
  volumes:
    vv_staging_pg: {}
  ```
  Los labels nunca habilitan contenido HTTP: el router `web` solo redirige a HTTPS. La red del web necesita alcance de Traefik adicional en Dokploy; verificarla antes de `VV_STAGING_PUBLIC=true`.
- [x] **Step 3 (GREEN):** Ejecutar `npm run staging:check` y `docker compose -f infra/dokploy/staging.compose.yml config --quiet` con credenciales de prueba inventadas solo en shell local (no usar secretos remotos). Confirmar servicios/redes/labels efectivos con `docker compose config --format json` y búsqueda de puertos publicados, rutas API/DB y Chatwoot; correr `npm run lint`, `npm run build` y tests existentes.
- [x] **Step 4:** Documentar en `infra/dokploy/README.md` que el ejemplo de fase 1 no se despliega; el staging se activa solo si pasan TLS/proxy/backup. Commit `feat(infra): preparar stack de staging aislado`.

### Task 2: Preflight remoto de solo lectura

**Files:** Modify `infra/dokploy/README.md`; Create `docs/deployment/staging.md`.

**Interfaces:** runbook con resultados observados (sin IDs de proyectos ajenos, secrets ni URLs privadas), dominio esperado, controles de red, certificados, Git privado y checkpoints.

- [x] **Step 1:** Verificar por lectura que el DNS actual del host Dokploy coincide con `200.58.102.223` y que el hostname elegido resuelve igual. Consultar recursos existentes y soporte documental de Isolated Deployments sin crear nada. Permisos específicos/versiones y Preview Compose de un recurso nuevo **no pueden acreditarse antes de crearlo**: documentarlos como gate de Task 3, sin leer env ni ficheros de Chatwoot.
- [x] **Step 2:** Verificar en documentación oficial si Compose admite etiquetas manuales ACME/BasicAuth e Isolated Deployments; documentar que **la emisión ACME en este host y el acceso de un proyecto nuevo al Git privado siguen sin probarse**, como gates de Tasks 3–4. No copiar tokens ajenos ni interpretar el acceso Git local como acceso desde Dokploy.
- [x] **Step 3:** Documentar resultados, punto de detención si no hay TLS válido, red aislada o acceso Git; usar dominio institucional aprobado como alternativa solo después de autorización expresa. Commit `docs(deployment): registrar preflight de staging`.

### Task 3: Preparación remota sin dominio público

**Files:** Modify `docs/deployment/staging.md`.

**Interfaces:** proyecto Dokploy nuevo, Compose propio y secretos exclusivos; DB privada y persistente. No se ejecutan automáticamente migraciones ni bootstrap; ningún router externo habilitado en esta etapa.

- [ ] **Step 1:** Solicitar al usuario custodio/método seguro de recuperación de los secretos y confirmar rama para push del manifiesto si Dokploy lo obtiene desde Git. Confirmar acceso Git del proyecto nuevo; si faltan, detener operaciones remotas y dejar entregable local.
- [ ] **Step 2:** Crear solo proyecto/stack nuevo de staging con `VV_STAGING_PUBLIC=false`; generar credenciales aleatorias y almacenar en variables de ese stack, con `CHATWOOT_*` ausentes. Inspeccionar Compose final y contenedores: `db`+`api` sin puertos, router ni acceso a Chatwoot; comprobar que la red privada no comunica con el stack existente. No añadir dominio externo aún.
- [ ] **Step 3:** Aplicar migraciones **manualmente** en la BD staging recién creada, comprobar seis migraciones y `/ready` por red interna. Hacer `pg_dump` del volumen y restaurar en base temporal aislada, comprobar integridad y política de conservación de respaldo; no habilitar usuarios ni datos reales. Registrar solo resultados e IDs propios, sin URLs con contraseñas.

### Task 4: Publicación controlada y smoke

**Files:** Modify `docs/deployment/staging.md`.

**Interfaces:** origen temporal HTTPS con certificado validable, BasicAuth aplicado a web y `/api/*`, smoke sin datos personales.

- [ ] **Step 1:** Preparar DNS temporal/TLS CA y BasicAuth hash de Traefik, inspeccionar labels/routers y entonces activar `VV_STAGING_PUBLIC=true` en una sola operación con el middleware en el mismo router. Verificar respuesta HTTPS sin credenciales `401` en `/` y `/api/health`, HTTPS con credenciales hasta `/api/health` y `/api/ready`, HTTP solo redirecciona, certificado válido sin `-k`; comprobar que el API/PG no tienen acceso directo. Si cualquiera falla, deshabilitar exposición y detener, sin enviar credenciales sobre TLS inválido.
- [ ] **Step 2:** Verificar UI frontend, rutas API protegidas con sesión `401`, escrituras con Origin indebido `403`, `GET /faq/published` anónimo `401`, y que `CHATWOOT_*` no están configuradas. Login/ACL solo tras bootstrap por persona autorizada con cuenta ficticia y contraseña introducida por stdin privado.
- [ ] **Step 3:** Reiniciar únicamente recursos propios del staging, comprobar volumen de PG/persistencia y conexión, documentar rollback seguro: quitar router para cortar exposición; rollback de app a commit conocido sin revertir migraciones ni perder volumen. Registrar resultado, commit y deploy ID, limitaciones y custodio; no declarar producción lista.

## Gates y salida

- Si Dokploy no demuestra TLS válido para `sslip.io`, pedir dominio institucional aprobado; nunca fallback HTTP/autofirmado ni credenciales reales. Si no se puede probar barrera o restauración, mantener staging sin dominio.
- Antes de **cada** push, pedir rama explícita. Ningún cambio de Chatwoot, datos FACE ni producción queda autorizado por este plan.
