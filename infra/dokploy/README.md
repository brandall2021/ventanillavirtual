# Preparación Dokploy — staging desplegado, producción bloqueada

Este directorio documenta el despliegue en Dokploy. El staging ya está creado y
aislado; **producción sigue bloqueada** hasta cerrar las puertas de producto.
Dokploy aloja además Chatwoot: **no reutilizar** su PostgreSQL, Redis, volúmenes,
redes ni credenciales.

Construcción desde la raíz de este repositorio: API
`infra/docker/api.Dockerfile` (puerto 3000); web `infra/docker/web.Dockerfile`
(puerto 80; nginx hace proxy de `/api/` a `vv-staging-api:3000`, quitando el
prefijo). El [Compose de ejemplo](compose.example.yml) declara solo web/API y
toma variables externas. En Dokploy el build context debe ser la raíz del
repositorio. La API queda solo en la red privada; la web se expone únicamente
por HTTPS/TLS. El acceso de la aplicación se controla mediante login y Google OAuth.

Antes de arrancar API: backup de BD, ejecución **manual** de `migration:run` con
la misma imagen y env, verificación de `/ready`; no ejecutar migraciones
automáticamente en `CMD`. El bootstrap del primer SUPERADMIN requiere operador
en sesión privada, entrada por stdin y auditoría. Ensayar rollback y restauración
antes de habilitar usuarios.

**Bloqueos para producción:** aprobar dominio/HTTPS, responsable de primera
cuenta y provisión institucional con gate de alta API, política de
backup+retención+restauración, tasa compartida de intentos (actual in-memory
sólo sirve una instancia), y resolver vulnerabilidades de dependencias detectadas
en `npm audit`. La fase 4 añade una integración **local no activada**: no
conectar Chatwoot real ni usar datos reales sin cuenta/API token/webhook secret
autorizados, host HTTPS y egress restringidos y política de retención de
recibos. No agregar secretos a este Compose de ejemplo; no desplegar en
**producción** hasta cerrar todos los bloqueos.

## Staging exclusivo (desplegado)

El [manifiesto de staging](staging.compose.yml) define PostgreSQL 16 con volumen
propio (`vv_staging_pg`), API y web. `db` y `api` viven solo en la red interna
`private`; `web` se conecta además a `dokploy-network` para que Traefik la
alcance. No hay puertos publicados ni variables de Chatwoot. La base y el usuario
son `vv_staging`, exclusivos del stack.

- Dominio: `vvirtual.face-unt.ar` → `200.58.102.223`.
- TLS: Traefik + ACME `letsencrypt`, certificado de CA válida.
- No hay BasicAuth en el dominio público; la autenticación corresponde a la aplicación.
- El registro de dominio automático de Dokploy para este compose está
  **deshabilitado**: la ruta protegida proviene de las etiquetas Traefik del
  Compose. Si se reactiva en la UI, asignar `vv-staging-auth` antes de guardar.

### Por qué la API se resuelve como `vv-staging-api`

En `dokploy-network` existe otro servicio `api` de otro proyecto. Si la web
resuelve `api`, puede terminar apuntando al contenedor equivocado (`502`). Por
eso la API publica el alias `vv-staging-api` en la red `private` y nginx usa
`proxy_pass http://vv-staging-api:3000` para `/api/v1/` (conserva el prefijo) y
`proxy_pass http://vv-staging-api:3000/` solo para `/api/` (salud). No volver a
`api:3000` ni quitar `/api` de las rutas versionadas.

### Variables y regeneración de `.env`

Dokploy **regenera** `infra/dokploy/.env` en cada deploy desde su entorno
cifrado (`createEnvFile`). El hash de BasicAuth debe estar guardado en ese
entorno; editar solo el archivo no sobrevive un redeploy. Dokploy escapa `$` como
`\$` al escribir, así que un hash bcrypt se conserva. Si se edita el `.env` a
mano, usar comillas simples o `$$` y verificar que el label efectivo tenga 60
caracteres y empiece con `$2y$`.

Variables requeridas (solo en Dokploy): `VV_STAGING_DB_NAME`,
`VV_STAGING_DB_USER`, `VV_STAGING_DB_PASSWORD`, `VV_STAGING_ORIGIN`,
`VV_STAGING_HOST`, `VV_STAGING_BASIC_AUTH_USER`,
`VV_STAGING_BASIC_AUTH_HASH` y `VV_STAGING_PUBLIC`.

Ingreso con Google (opcional; sin variables queda deshabilitado):
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ALLOWED_DOMAIN` y,
opcionalmente, `GOOGLE_REDIRECT_URI`. Si se define una de las tres primeras,
deben estar las tres o la API no arranca (fail closed). El alta de cuentas sigue
siendo administrativa y el login local queda sólo para el SUPERADMIN. Ver
[`docs/deployment/google-oauth.md`](../../docs/deployment/google-oauth.md).

Migraciones y bootstrap **manuales**; nunca revertir migraciones con datos ni
crear usuarios reales para probar staging. Respaldar y ensayar restauración en
otra base privada antes de abrir acceso. No reutilizar secretos ni redes de
Chatwoot/FACE. Elegir contraseñas aleatorias y sin caracteres reservados de URL
para PostgreSQL hasta implementar percent-encoding de `DATABASE_URL`.

Verificación mínima:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/            # 401
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/api/health  # 401
curl -sS -o /dev/null -w '%{ssl_verify_result}\n' https://vvirtual.face-unt.ar/    # 0
curl --fail --user staging https://vvirtual.face-unt.ar/api/health                 # 200
```

Para el detalle de la operación y las puertas cumplidas, ver
[`docs/deployment/staging.md`](../../docs/deployment/staging.md).
