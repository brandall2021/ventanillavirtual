# Ingreso con Google (OAuth 2.0 / OIDC) — diseño

Estado: **aprobado para planificación**. No autoriza producción ni datos reales.
Implementación y validación se harán primero en staging, con BasicAuth activo.
BasicAuth de Traefik **no se reemplaza**: sigue siendo el portón de
infraestructura; Google OAuth es el login dentro de la aplicación.

## Objetivo

Permitir que las personas pre-alta ingresen a Ventanilla Virtual con su cuenta
institucional de Google, sin auto-registro y sin contraseña local. El login
local email+contraseña queda solo como **break-glass** para un SUPERADMIN.

## Decisiones aprobadas

1. **Pre-alta obligatoria.** Google solo autentica; el usuario debe existir y
   estar activo. Sin alta automática.
2. **Login local solo break-glass.** `POST /api/v1/auth/login` acepta
   únicamente usuarios activos con rol `SUPERADMIN` y contraseña local. Para el
   resto, `401` genérico.
3. **Solo dominio institucional.** El correo debe pertenecer al dominio
   configurado en `GOOGLE_ALLOWED_DOMAIN` (ej. `face.unt.edu.ar`), verificado en
   servidor. Se usa además `hd` como hint y, si el claim viene, se exige que
   coincida.
4. **Usuarios Google-only sin contraseña.** `users.password_hash` pasa a
   nullable. El SUPERADMIN de break-glass conserva contraseña.
5. **UI:** `/login` muestra solo “Ingresar con Google”. El formulario local vive
   en `/login/local`, sin enlace desde la pantalla principal. Si Google no está
   configurado, `/login` muestra un aviso y un enlace de contingencia a
   `/login/local` para no dejar el entorno inutilizable.

## Flujo

```
Navegador → /login → botón Google
  → GET /api/v1/auth/google/start
      crea flujo state+PKCE en BD (10 min, un solo uso)
      302 a accounts.google.com
  → Google (cliente OAuth tipo Internal)
  → GET /api/v1/auth/google/callback?code&state
      consume state (atómico)
      intercambia code + verifier
      verifica ID token (firma, aud, iss, exp) con google-auth-library
      exige email_verified y dominio permitido
      busca usuario por google_sub; si no, por email pre-alta
      vincula google_sub en el primer ingreso
      exige usuario activo
      crea sesión en `sessions` (8 h) y cookie `vv_session`
      302 a returnTo validado o `/`
  → app autenticada (roles/permisos sin cambios)
```

Los errores siempre redirigen a `/login?error=oauth` con mensaje genérico. No se
revela si el correo existe, el motivo exacto ni datos de la cuenta.

## Modelo de datos (migración aditiva)

- `users.google_sub text` + índice único parcial
  `users_google_sub_unique (google_sub) WHERE google_sub IS NOT NULL`.
- `users.password_hash` pasa a **nullable**.
- `oauth_flows`:
  - `state_hash char(64) PRIMARY KEY` (SHA-256 del state; el state en claro no se
    guarda),
  - `code_verifier text NOT NULL` (PKCE, server-side),
  - `return_to text NULL`,
  - `created_at timestamptz NOT NULL DEFAULT now()`,
  - `expires_at timestamptz NOT NULL` (10 minutos),
  - `consumed_at timestamptz NULL`.
- Consumo atómico:
  `UPDATE ... SET consumed_at=now() WHERE state_hash=$1 AND consumed_at IS NULL
  AND expires_at > now() RETURNING ...`; si no hay fila, el flujo es inválido.
- Limpieza oportunista de flujos vencidos al crear uno nuevo. No se guardan
  correos, subs, tokens ni códigos OAuth en `oauth_flows`.

El state y el verifier viven en el servidor (no en cookie): evita fijación de
login por escritura de cookies y hace el “un solo uso” comprobable en BD.

## API

| Método | Ruta | Autorización |
|---|---|---|
| GET | `/api/v1/auth/providers` | pública; `{ google: boolean }` |
| GET | `/api/v1/auth/google/start` | pública; rate limit por IP; crea flujo y redirige |
| GET | `/api/v1/auth/google/callback` | pública; valida state/code; crea sesión y redirige |
| POST | `/api/v1/auth/login` | solo SUPERADMIN activo con contraseña local |

- `start` acepta `returnTo` opcional: solo ruta relativa (`/...`), sin `//`,
  sin barras invertidas ni caracteres de control, máximo 200 caracteres.
  Cualquier otro valor se descarta y se usa `/`.
- `callback` no acepta `Origin` (es navegación GET de Google). La protección es
  state de un solo uso + PKCE + validación del ID token.
- `providers` no expone IDs, dominios ni secretos, solo si Google está
  configurado.
- Rate limit básico en memoria para `start`/`callback` (20 por minuto por IP,
  tope global de 10.000 entradas), igual que el login local. Suficiente para una
  instancia; antes de escalar horizontalmente debe ser compartido. Detrás del
  proxy, Express puede ver la IP del proxy: el límite es una defensa de
  disponibilidad, no un control por usuario.

## Seguridad

- Librería oficial `google-auth-library` (CommonJS), sin implementar
  criptografía propia.
- PKCE S256 + state aleatorio de 32 bytes; state hasheado en BD; un solo uso y
  vencimiento absoluto de 10 minutos.
- Validación del ID token: firma, `aud` = client ID, `iss` de Google, `exp`;
  `email_verified === true`.
- Dominio: se compara la parte posterior a `@` del email normalizado con
  `GOOGLE_ALLOWED_DOMAIN`; si el claim `hd` está presente, debe coincidir.
- `google_sub` único: si el `sub` ya pertenece a otro usuario, o el correo ya
  está vinculado a otro `sub`, se rechaza y se audita.
- El flujo no está atado a una cookie de navegador. Un insider con una cuenta
  válida del dominio podría intentar login CSRF (iniciar su propio flujo y
  enviar el callback a otra persona). Se acepta en staging por el perímetro
  BasicAuth + cliente Internal; antes de una producción abierta, agregar una
  cookie de binding del flujo además del state en base.
- Sin auto-registro, sin creación de usuarios, sin cambios de rol automáticos.
- Errores genéricos al cliente; la auditoría guarda solo códigos de motivo
  (`state`, `token`, `email_unverified`, `domain`, `not_provisioned`,
  `inactive`, `sub_mismatch`, `link_conflict`), nunca correo, `sub` ni token.
- El login local solo se evalúa después de verificar la contraseña y exige rol
  `SUPERADMIN`; no se filtra si el usuario existe.
- La cookie de sesión mantiene `HttpOnly`, `SameSite=Lax`, `Secure` en
  producción y `Path=/api/v1`. El callback no devuelve tokens en la URL.
- BasicAuth sigue delante de todo el sitio, incluido `/api/v1/auth/google/*`.

## Frontend

- `AuthService`:
  - `providers(): Observable<{ google: boolean }>` → `GET /api/v1/auth/providers`.
  - `loginWithGoogle(): void` → navegación completa a
    `/api/v1/auth/google/start` (no XHR; es un redirect OAuth).
- `/login`: botón “Ingresar con Google”; lee `?error=oauth` y muestra un mensaje
  genérico. Si `google=false`, muestra aviso y enlace a `/login/local`. Ese
  acceso solo funciona para un SUPERADMIN activo con contraseña local.
- `/login/local`: formulario actual email+contraseña (break-glass), sin enlace
  desde `/login` cuando Google está habilitado.
- `authGuard`, `me()` y `logout()` no cambian.
- Administración de usuarios: la contraseña de alta pasa a ser **opcional** con
  la leyenda “Sin contraseña: la persona ingresa con Google”. El payload omite
  `password` si está vacío.

## Prerrequisito de plataforma

El proxy web (`nginx`) debe conservar el prefijo `/api/v1` al reenviar a la API;
solo `/api/health` y `/api/ready` pierden `/api`. Este defecto se corrigió en
staging (`c3d1e57`): sin él, el callback de Google y todas las rutas versionadas
devuelven `404`. La verificación mínima es
`GET /api/v1/auth/me` con BasicAuth → `401` (no `404`).

## Configuración

Solo en Dokploy/gestor de secretos, nunca en Git:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_ALLOWED_DOMAIN` (sin `@`, minúsculas)
- `GOOGLE_REDIRECT_URI` (opcional; por defecto
  `${APP_ORIGIN}/api/v1/auth/google/callback`)

Reglas de validación al arrancar:

- Si no hay ninguna variable de Google → integración deshabilitada
  (`providers.google=false`) y el resto de la app funciona.
- Si hay alguna → se exigen las tres obligatorias; configuración incompleta
  impide arrancar (fail closed).
- `GOOGLE_ALLOWED_DOMAIN` se normaliza a minúsculas y debe ser un dominio
  válido.
- `GOOGLE_REDIRECT_URI` debe pertenecer al mismo origen que `APP_ORIGIN` y ser
  HTTPS en producción.
- Staging: `https://vvirtual.face-unt.ar/api/v1/auth/google/callback`.

## Google Cloud (prerrequisito operativo)

1. Crear un proyecto o usar el institucional de FACE.
2. Configurar la pantalla de consentimiento como **Internal** (solo cuentas del
   Workspace institucional).
3. Crear credenciales **OAuth client ID → Web application**.
4. Authorized redirect URI: el `GOOGLE_REDIRECT_URI` exacto de staging (y luego
   el de producción, cuando se autorice).
5. Guardar client ID/secret en el gestor de secretos y cargarlos en Dokploy.
6. No pegar credenciales en el repositorio, tickets, chat ni logs.

## Pruebas

- Migración: columnas/índice/tabla, `password_hash` nullable, `oauth_flows`.
- Config: deshabilitado, incompleto, dominio inválido, redirect de otro origen,
  HTTP en producción.
- Flujo: state inválido/vencido/reutilizado; PKCE; `returnTo` inválido.
- Token/identidad: token inválido, email no verificado, dominio incorrecto,
  `hd` distinto.
- Usuarios: inexistente, inactivo, `sub` vinculado a otro usuario, vínculo en
  primer ingreso, concurrencia (índice único).
- Sesión: callback setea cookie HttpOnly y `/auth/me` responde; logout revoca.
- Login local: SUPERADMIN con contraseña OK; no-SUPERADMIN y usuario sin
  contraseña → `401`; controles de Origin y rate limit se mantienen.
- Usuarios API/UI: alta sin contraseña, sin filtrar `password_hash`; alta con
  contraseña sigue funcionando.
- Frontend: botón visible/oculto según `providers`; `/login/local` funciona y no
  está enlazado desde `/login`; error OAuth se muestra sin detalle.
- Integración real con Google: manual en staging con una cuenta institucional de
  prueba, ya que requiere credenciales.
- Suites de autorización: crean sesiones directamente en la base de test
  (`sessionCookie`) en lugar de usar `/auth/login`, que queda reservado a
  SUPERADMIN. Las pruebas de autenticación local siguen cubiertas en `auth.spec`.

## Rollout y rollback

1. Implementar y probar localmente (tests + lint + build).
2. Publicar en `master` tras confirmar rama.
3. Cargar las cuatro variables en el entorno cifrado de Dokploy (staging).
4. Redeploy controlado; verificar TLS, BasicAuth (`401` sin credenciales) y
   `/auth/providers` con `google=true`.
5. Probar login real con una cuenta pre-alta del dominio; verificar cookies,
   `/auth/me`, roles y logout.
6. Rollback: quitar las variables de Google del entorno de Dokploy y redeploy.
   La integración queda deshabilitada; el SUPERADMIN conserva break-glass.
   No borrar `google_sub` ni `oauth_flows` durante un rollback.

Antes de desplegar debe existir al menos un SUPERADMIN activo con contraseña
local bajo custodia. El modo break-glass no crea cuentas ni recupera contraseñas.

## Fuera de alcance (YAGNI)

Auto-registro, múltiples proveedores, MFA, recuperación por correo,
sincronización de grupos de Google, foto de perfil, cambio de dominio en
caliente, borrado automático de cuentas y migración masiva de usuarios.

## Riesgos y notas

- El rate limit es en memoria (una instancia). Documentado como pendiente para
  producción horizontal.
- El modo “Internal” de Google Cloud es la defensa principal de organización; la
  verificación de dominio en servidor es la defensa de la aplicación.
- La UI de alta de usuarios sigue detrás de `PROVISIONING_ENABLED` (solo dev).
  La pre-alta en producción se hace por API/administración hasta que se defina
  la entrega institucional de credenciales.
- BasicAuth no se retira al habilitar Google OAuth.
