# Staging aislado — operación y puertas de publicación

Estado: **staging desplegado y aislado**, con exposición pública **solo** a
través de TLS de CA válida y BasicAuth en `/` y `/api/*`. Este documento no
autoriza producción, datos reales, credenciales institucionales ni conexión a
Chatwoot. El staging no elimina las puertas de producción documentadas en
`infra/dokploy/README.md`.

## Arquitectura desplegada

- Compose: `infra/dokploy/staging.compose.yml`, servicios `db`, `api`, `web`.
- Dokploy: proyecto `ventanillavirtual`, entorno `production`, compose
  `vv-staging`, app `ventanillavirtual-vv-staging-qa2soh`.
- Fuente: GitHub `brandall2021/ventanillavirtual`, rama `master`, ruta
  `infra/dokploy/staging.compose.yml`.
- Base: PostgreSQL 16 en `db`, volumen `vv_staging_pg`, base y usuario
  `vv_staging`. Exclusiva del stack: no reutiliza Chatwoot ni
  `sistemas-postgresql`.
- Redes:
  - `private`: red interna del compose; solo `db`, `api` y `web`.
  - `dokploy-network`: externa; solo `web` para que Traefik la alcance.
- La API no publica puertos ni routers. La base tampoco.
- Dominio: `vvirtual.face-unt.ar` → `200.58.102.223`.
- TLS: Traefik + ACME `letsencrypt`, certificado de CA válida.
- BasicAuth: usuario `staging`, middleware `vv-staging-auth`, sobre `/` y
  `/api/*`. La contraseña la custodia el responsable, fuera del repositorio.

### Decisiones que no deben revertirse

1. **Alias `vv-staging-api`.** En `dokploy-network` existe otro servicio `api`
   (proyecto `face-preinscripciones`). Si `web` resuelve `api`, puede llegar al
   contenedor equivocado y devolver `502`. Por eso la API publica el alias
   `vv-staging-api` en `private` y nginx usa
   `proxy_pass http://vv-staging-api:3000`.
2. **Prefijo de rutas.** `/api/v1/*` se conserva completo porque la API usa el
   prefijo global `api/v1`. Solo `/api/health` y `/api/ready` pierden `/api`
   porque la API los expone como `/health` y `/ready`. Un `proxy_pass` con `/`
   final para todo `/api/` rompe el login y el resto de las rutas versionadas.
3. **Dominio automático de Dokploy deshabilitado.** El registro de dominio del
   compose para `vvirtual.face-unt.ar` está desactivado para evitar un segundo
   router sin BasicAuth. La ruta protegida proviene de las etiquetas Traefik del
   Compose. Si se reactiva en la UI, asignar `vv-staging-auth` **antes** de
   guardar.
4. **Entorno de Dokploy como fuente de verdad.** En cada deploy Dokploy
   regenera `infra/dokploy/.env` desde su entorno cifrado (`createEnvFile`). El
   hash de BasicAuth debe estar guardado en ese entorno; editar solo el archivo
   no sobrevive un redeploy. Dokploy escapa `$` como `\$` al escribir, así que el
   hash bcrypt se conserva.
5. **Hash manual.** Si se edita el `.env` a mano, usar comillas simples o
   escapar `$` como `$$`. Verificar que el label efectivo tenga 60 caracteres y
   empiece con `$2y$`.

## Evidencia de verificación

Comprobaciones de solo lectura, sin `curl -k` y sin imprimir credenciales:

| Comprobación | Resultado esperado | Resultado |
| --- | --- | --- |
| `https://vvirtual.face-unt.ar/` sin credenciales | `401` | OK |
| `https://vvirtual.face-unt.ar/api/health` sin credenciales | `401` | OK |
| `https://vvirtual.face-unt.ar/api/ready` sin credenciales | `401` | OK |
| `ssl_verify_result` del dominio | `0` | OK |
| `http://vvirtual.face-unt.ar/` | `301` → HTTPS | OK |
| `/api/health` autenticado | `200 {"status":"ok"}` | OK |
| `/api/ready` autenticado | `200 {"status":"ready"}` | OK |
| `/health` y `/ready` por red interna | `200` | OK |
| Base actual | `vv_staging` / `vv_staging` | OK |
| Backup + restauración | restauración válida | OK |
| Chatwoot | intacto | OK |

## Puertas cumplidas

- [x] Proyecto/Compose nuevos, separados de Chatwoot.
- [x] PostgreSQL exclusivo con volumen propio; sin puertos publicados.
- [x] `api` y `db` solo en red privada; sin routers.
- [x] Migraciones aplicadas manualmente.
- [x] `/health` y `/ready` verificados por red interna.
- [x] Backup y ensayo de restauración en base privada.
- [x] TLS de CA válida (sin `curl -k`).
- [x] BasicAuth verificado en `/` y `/api/*` (`401` sin credenciales).
- [x] Exposición pública únicamente a través de la ruta protegida.

## Runbook

### Verificar el estado

```bash
# Sin credenciales: 401
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/api/health
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/api/ready

# TLS: 0
curl -sS -o /dev/null -w '%{ssl_verify_result}\n' https://vvirtual.face-unt.ar/

# Autenticado: 200 (curl pide la contraseña de forma interactiva)
curl --fail --user staging https://vvirtual.face-unt.ar/api/health
curl --fail --user staging https://vvirtual.face-unt.ar/api/ready

# Ruta versionada: 401 sin sesión (404 indicaría prefijo /api/v1 roto)
curl -sS -o /dev/null -w '%{http_code}\n' --user staging https://vvirtual.face-unt.ar/api/v1/auth/me
```

### Verificar la salud interna

```bash
docker exec ventanillavirtual-vv-staging-qa2soh-api-1 node -e \
  "Promise.all(['/health','/ready'].map(p=>fetch('http://127.0.0.1:3000'+p).then(async r=>({p,status:r.status,body:await r.text()})))).then(r=>console.log(JSON.stringify(r)))"
```

### Antes de un redeploy

1. Confirmar que el entorno de Dokploy tenga el hash vigente y
   `VV_STAGING_PUBLIC=true`.
2. Confirmar que el dominio automático siga deshabilitado o con el middleware
   `vv-staging-auth`.
3. Tras el deploy, repetir las comprobaciones de `401` y `200`.

### Rollback de exposición

Deshabilitar el router propio (o poner `VV_STAGING_PUBLIC=false` y recrear
`web`). Rollback de código: volver a un commit conocido sin borrar el volumen ni
revertir migraciones con datos.

## Ingreso con Google en staging

- Redirect URI autorizado en Google Cloud:
  `https://vvirtual.face-unt.ar/api/v1/auth/google/callback`.
- Cargar `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_ALLOWED_DOMAIN`
  como variables del entorno de Dokploy; `GOOGLE_REDIRECT_URI` es opcional.
- Sin esas variables Google queda deshabilitado y el SUPERADMIN conserva
  `/login/local`; el resto de las cuentas no puede usar contraseña local.
- BasicAuth sigue delante de `/login`, `/api/v1/auth/providers` y todo el flujo
  OAuth. No desactivarlo para "probar" Google.
- Antes del primer deploy con Google: garantizar un SUPERADMIN activo con
  contraseña conocida (break-glass) y validar `{"google":true}` en
  `/api/v1/auth/providers` con BasicAuth.

## Pendientes

- [ ] Cargar credenciales Google (cliente Internal) en Dokploy y validar el flujo
      completo con una cuenta de prueba del dominio permitido.
- [ ] Agregar binding del flujo OAuth a cookie de navegador antes de producción
      abierta (mitiga login CSRF).
- [ ] Validar un redeploy real de Dokploy y reconfirmar `401`/`200`.
- [ ] Definir una contraseña de BasicAuth propia del custodio y actualizarla en
      el entorno de Dokploy.
- [ ] Rotar la contraseña de PostgreSQL de `brandall` expuesta durante la
      sesión; verificar antes qué servicios la usan.
- [ ] Ratificar dominio, custodia de secretos, backup/retención y política de
      datos antes de producción.
- [ ] Ignorar o eliminar respaldos locales de secretos una vez validado el
      handoff.
