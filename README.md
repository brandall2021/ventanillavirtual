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

- Node 22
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

### Acceso de usuarios

El ingreso principal es **con Google** (OAuth 2.0 / OIDC) para cuentas
institucionales dadas de alta previamente por la administración; no hay
auto-registro. Google sólo autentica: el usuario debe existir, estar activo y
pertenecer al dominio permitido. Las cuentas Google-only no tienen contraseña
local (`password` es opcional al crear un usuario).

Sin las variables `GOOGLE_*`, Google queda deshabilitado y sólo se puede
ingresar con el formulario local de `/login/local`, restringido a un
`SUPERADMIN` activo con contraseña (break-glass). Configuración, alta de
personas y rollback: [docs/deployment/google-oauth.md](docs/deployment/google-oauth.md).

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

> Staging **desplegado y aislado**, con exposición pública **solo detrás de TLS CA válido + BasicAuth**. No usar datos reales ni conectar Chatwoot real.

### Despliegue actual

- Compose: `infra/dokploy/staging.compose.yml` (servicios `db`, `api`, `web`).
- Dokploy: proyecto `ventanillavirtual`, entorno `production`, compose `vv-staging`, app `ventanillavirtual-vv-staging-qa2soh`.
- Fuente: GitHub `brandall2021/ventanillavirtual`, rama `master`, ruta `infra/dokploy/staging.compose.yml`.
- Base exclusiva: PostgreSQL 16 en el servicio `db`, volumen `vv_staging_pg`, base y usuario `vv_staging`. No comparte red, volumen ni credenciales con Chatwoot ni con `sistemas-postgresql`.
- Redes: `private` (interna, solo `db`/`api`/`web`) y `dokploy-network` (solo `web`, para que Traefik la alcance).
- Dominio: `vvirtual.face-unt.ar` → `200.58.102.223`.
- TLS: Traefik + ACME `letsencrypt`; certificado de CA válida (`ssl_verify_result=0`, sin `curl -k`).
- BasicAuth: usuario `staging`, middleware `vv-staging-auth`, aplicado a `/` y `/api/*`.
- Migraciones aplicadas; `/health` y `/ready` OK por red interna; backup + restauración ensayados.

### Puntos críticos de la configuración

- **Alias de API:** en `dokploy-network` existe otro servicio `api` (proyecto `face-preinscripciones`). Para evitar que `web` resuelva el contenedor equivocado, la API publica el alias `vv-staging-api` en la red `private` y nginx usa `proxy_pass http://vv-staging-api:3000`. No volver a `api:3000`.
- **Prefijo `/api`:** las rutas versionadas conservan `/api/v1` (`/api/v1/auth/me` llega igual a la API). Solo `/api/health` y `/api/ready` pierden `/api` porque la API los expone como `/health` y `/ready`.
- **Dominio automático de Dokploy:** el registro `vvirtual.face-unt.ar` del compose está **deshabilitado** para evitar un segundo router sin BasicAuth. La ruta protegida sale de las etiquetas Traefik del Compose. Si se reactiva en la UI, asignarle el middleware `vv-staging-auth` antes de guardar.
- **Entorno de Dokploy:** en cada deploy, Dokploy **regenera** `infra/dokploy/.env` desde su entorno cifrado. El hash de BasicAuth debe estar guardado en ese entorno; editar solo el `.env` no alcanza para sobrevivir un redeploy. Dokploy escapa `$` al escribir, por lo que un hash bcrypt se conserva.
- **Hash manual:** si se edita el `.env` a mano, usar comillas simples o escapar `$` como `$$`. Verificar que el label efectivo tenga 60 caracteres y empiece con `$2y$`.

### Verificación segura (sin imprimir secretos)

```bash
# Sin credenciales: debe ser 401
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/api/health

# TLS: debe ser 0
curl -sS -o /dev/null -w '%{ssl_verify_result}\n' https://vvirtual.face-unt.ar/

# Autenticado: debe ser 200 (curl pide la contraseña de forma interactiva)
curl --fail --user staging https://vvirtual.face-unt.ar/api/health
curl --fail --user staging https://vvirtual.face-unt.ar/api/ready
```

La contraseña de BasicAuth queda bajo custodia del responsable, **fuera del repositorio**.

## Qué falta realizar

### Staging / despliegue

- [ ] Validar un redeploy real de Dokploy y reconfirmar `401` sin credenciales y `200` autenticado.
- [ ] Definir una contraseña de BasicAuth propia del custodio (la actual es temporal) y actualizarla en el entorno de Dokploy.
- [ ] Rotar la contraseña de PostgreSQL de `brandall` expuesta durante la sesión; verificar antes qué servicios la usan.
- [ ] No desplegar en producción hasta cerrar los bloqueos de producto.

### Seguridad / operaciones (pendiente)

- [ ] Rotar cualquier secreto expuesto en chat/logs (API key Dokploy, SSH, PostgreSQL).
- [ ] Mantener secretos solo en Dokploy/gestor del custodio; nunca en Git, logs ni argumentos CLI.
- [ ] Confirmar que el dominio automático de Dokploy siga deshabilitado o con BasicAuth.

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
