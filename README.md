# Ventanilla Virtual FACE-UNT

Panel administrativo independiente de Chatwoot para el piloto del Departamento Alumnos.

**Estado general:** fases 0–5 publicadas en el repositorio. Fase 4 no está configurada contra una cuenta real. Fase 6 (FAQ con revisión y publicación interna) existe solo en desarrollo local; fase 7 pendiente. **Sin despliegue productivo y sin uso con personas reales.**

La especificación principal es [Especificación Técnica Ventanilla Virtual FACE-UNT v1.0](https://github.com/brandall2021/opencod/blob/main/Especificacion_Tecnica_Ventanilla_Virtual_FACE_UNT.pdf). Antes de desarrollar, consultar [descubrimiento](docs/architecture/discovery.md) y [diseño de la base técnica](docs/superpowers/specs/2026-12-05-base-tecnica-design.md).

El código de la aplicación, los secretos y la base de datos **no** se comparten con Chatwoot. No usar datos reales de estudiantes para desarrollo.

## Stack y estructura

- **API:** NestJS + TypeORM + PostgreSQL (`apps/api`).
- **Web:** Angular (`apps/web`), servida por nginx en contenedor; `/api/` se proxy a la API interna.
- **Base de datos:** PostgreSQL exclusivo (no reutilizar BD de Chatwoot/FACE/preinscripciones).
- **Infra:** Dockerfiles en `infra/docker/`, compose de ejemplo y staging en `infra/dokploy/`.
- **Migraciones:** manuales (`npm run migration:run -w apps/api`), no automáticas al arrancar.

## Requisitos

- Node 20
- npm 11
- PostgreSQL 16 exclusivo
- Navegador moderno

## Ejecución local

Ver guía completa en [docs/deployment/local.md](docs/deployment/local.md).

```sh
npm ci
npm run build -w apps/api
npm run migration:run -w apps/api
npm start -w apps/api
npm start -w apps/web
```

Variables de entorno: usar `.env.example` como referencia (solo nombres y valores no operativos). Configurar `DATABASE_URL` y `APP_ORIGIN` por entorno/gestor de secretos.

### Primer SUPERADMIN (bootstrap manual)

Ver [docs/operations/admin.md](docs/operations/admin.md). El bootstrap se ejecuta una sola vez, por stdin privado, sin pasar contraseña por argumentos/variables ni registrar secretos.

```sh
read -r -p 'Correo institucional: ' VV_EMAIL
read -r -s -p 'Contraseña (mínimo 16): ' VV_PASSWORD
printf '\n'
printf '%s\n%s\n' "$VV_EMAIL" "$VV_PASSWORD" | npm run bootstrap:admin -w apps/api
unset VV_EMAIL VV_PASSWORD
```

## Tests, lint y build

Los tests de integración exigen una base aislada `127.0.0.1/vv_test` (no usar producción).

```sh
export VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test
npm test
npm run lint
npm run build
```

## Estado de staging (Dokploy FACE) — handoff

> Staging **aislado, sin exposición pública**. No usar datos reales ni conectar Chatwoot real.

### Lo realizado

- Compose de staging: `infra/dokploy/staging.compose.yml` (db + api + web, red privada, `VV_STAGING_PUBLIC=false` por defecto).
- Check local del manifiesto: `npm run staging:check`.
- Recurso remoto existente en Dokploy FACE (proyecto `ventanillavirtual-staging`, compose `vv-staging`), fuente GitHub `master` / `infra/dokploy/staging.compose.yml`.
- Variables de staging cargadas en Dokploy (DB/ORIGIN/HOST/BasicAuth); credenciales rotadas en env. **No hay secretos en este repo**.
- Fix de arranque API aplicado y publicado en `master`: `apps/api/src/chatwoot/chatwoot.module.ts` registra `ChatwootClient` con `useFactory` (evita `UnknownDependenciesException` por ctor no inyectable). Commit: `b7634bb`.
- Deploy de staging realizado. Contenedores observados: `db` healthy, `web` up, `api` reiniciada tras corregir contraseña DB.
- Se alineó la contraseña del usuario PostgreSQL del volumen existente con la del env (ejecutado en host Dokploy): `ALTER USER ... WITH PASSWORD ...` y reinicio de `api`.
- Dominio público autoasignado por Dokploy (`vv-staging-...sslip.io`) fue **eliminado por API**. Confirmar en UI que no queden dominios públicos.

### Pendiente inmediato (Tarea 3, ejecutar en host Dokploy)

Ejecutar en el host donde corre el stack (los contenedores `vv-staging-*` no están en esta PC):

```bash
# 1) (ya hecho si no se rotó de nuevo) alinear password DB del volumen con el env
docker exec vv-staging-6qbmtl-db-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "ALTER USER \"$POSTGRES_USER\" WITH PASSWORD '\''$POSTGRES_PASSWORD'\'';"'
docker restart vv-staging-6qbmtl-api-1
sleep 15
docker ps --format "table {{.Names}}\t{{.Status}}" | grep vv-staging-6qbmtl

# 2) Migraciones manuales
docker exec -w /app vv-staging-6qbmtl-api-1 npm run migration:run -w apps/api

# 3) Health/ready por red interna (desde el propio contenedor)
docker exec vv-staging-6qbmtl-api-1 node -e "Promise.all(['/health','/ready'].map(p=>fetch('http://127.0.0.1:3000'+p).then(async r=>({p,status:r.status,body:await r.text()})))).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e);process.exit(1)})"

# 4) Backup + ensayo de restauración (DB staging aislada)
docker exec vv-staging-6qbmtl-db-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/vv_staging.dump'
docker exec vv-staging-6qbmtl-db-1 sh -c 'createdb -U "$POSTGRES_USER" vv_staging_restore_test'
docker exec vv-staging-6qbmtl-db-1 sh -c 'pg_restore -U "$POSTGRES_USER" -d vv_staging_restore_test --clean --if-exists --no-owner --no-privileges /tmp/vv_staging.dump'
docker exec vv-staging-6qbmtl-db-1 sh -c "psql -U \"\$POSTGRES_USER\" -d vv_staging_restore_test -c 'SELECT 1 AS restore_ok;'"
docker exec vv-staging-6qbmtl-db-1 sh -c 'dropdb -U "$POSTGRES_USER" vv_staging_restore_test && rm -f /tmp/vv_staging.dump'
```

Criterio de aceptación Tarea 3: `api` estable, migraciones aplicadas, `/health` y `/ready` OK por red interna, backup + restauración verificados, **sin exposición pública**.

## Qué falta realizar

### Staging / despliegue

- [ ] Completar Tarea 3: migraciones manuales + `/health` `/ready` OK + backup/restauración verificados (comandos arriba).
- [ ] Confirmar en Dokploy que `vv-staging` no tenga dominios públicos y que `VV_STAGING_PUBLIC=false`.
- [ ] Tarea 4 (solo después de Tarea 3): exponer staging **únicamente** con TLS CA válido + BasicAuth verificado (web y `/api/*`), sin `curl -k`; si el certificado no valida, apagar ruta inmediatamente.
- [ ] No desplegar en producción hasta cerrar todos los bloqueos.

### Seguridad / operaciones (pendiente)

- [ ] Rotar credenciales expuestas durante la sesión de staging (API key Dokploy FACE y contraseña SSH compartida en chat). No guardar secretos en repo/chat.
- [ ] Guardar la contraseña de BasicAuth de staging en el gestor del custodio (`dokployb3`) y rotarla si se expuso.
- [ ] Mantener secretos solo en gestor de secretos/Dokploy env; nunca en Git, logs ni argumentos CLI.

### Producto / bloqueos antes de producción

- [ ] Fase 6 (FAQ) validada en entorno local/staging autorizado; fase 7 pendiente.
- [ ] Gate de alta de cuentas en API para producción (el bloqueo visual no reemplaza autorización del servidor).
- [ ] Provisión institucional de credenciales/responsables y política de custodia/rotación.
- [ ] Rate limit compartido para múltiples instancias (el actual in-memory solo sirve una instancia).
- [ ] Resolver vulnerabilidades de dependencias (`npm audit`) con criterio.
- [ ] Dominio/HTTPS definitivo, backup/restore con retención y responsable, política de privacidad/cierre/retención.
- [ ] Ratificación institucional: estados, autorizaciones de cierre/reapertura, SLA/calendario, categorías, aprobadores FAQ, canales y vigencias.
- [ ] Chatwoot: no activar sin cuenta/credenciales autorizadas, egress restringido, webhook secret separado y política de retención de recibos/PII.

## Funcionalidad implementada (resumen)

- **Fase 0-1:** base técnica, auth, RBAC, auditoría, health/ready.
- **Fase 2A/2B:** usuarios/áreas/equipos/categorías (administración local).
- **Fase 3:** solicitudes, bandeja, detalle, historial, asignación/derivación/estado/prioridad/notas; número `VV-AAAA-000001` atómico por año civil de Tucumán.
- **Fase 4 (local, no activada):** referencias Chatwoot verificadas y webhook con recibos mínimos; no copia mensajes ni cambia estados locales automáticamente.
- **Fase 5 (local):** indicadores/CSV agregado auditado; primera respuesta y casos fuera de plazo = “no disponible” hasta tener evidencia/SLA.
- **Fase 6 (solo local):** FAQ interna con borrador/aprobación/publicación/vigencia; solo contenido aprobado y vigente visible en `/conocimiento` para usuarios autenticados.

## Documentación clave

- [Arquitectura / ER](docs/architecture/er.md)
- [Autorización / ACL](docs/architecture/authorization.md)
- [API](docs/api/README.md)
- [Operaciones admin](docs/operations/admin.md)
- [Despliegue local](docs/deployment/local.md)
- [Staging preflight](docs/deployment/staging.md)
- [Rollback](docs/deployment/rollback.md)
- [Dokploy / bloqueos](infra/dokploy/README.md)
- Diseños: [2A](docs/superpowers/specs/2026-12-05-usuarios-areas-design.md), [2B](docs/superpowers/specs/2026-12-05-equipos-categorias-design.md), [3](docs/superpowers/specs/2026-12-07-solicitudes-historial-design.md), [4](docs/superpowers/specs/2026-12-07-chatwoot-integration-design.md), [5](docs/superpowers/specs/2026-12-07-indicadores-gestion-design.md), [6](docs/superpowers/specs/2026-12-07-faq-aprobacion-design.md)
- [Contrato Chatwoot v4.20.1](docs/research/chatwoot-v4.20.1-contract.md)

## Notas importantes

- Fechas guardadas en UTC; visualización en hora local/Tucumán donde corresponde.
- No cargar datos reales ni seeds institucionales.
- Sin adjuntos, SLA automático ni consulta pública en el alcance actual.
- Los supuestos locales (estados, contacto, cierre/reapertura, retención, fórmulas, aprobadores FAQ) requieren ratificación institucional.
