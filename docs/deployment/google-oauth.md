# Ingreso con Google — operación

El ingreso con Google (OAuth 2.0 / OIDC) es el mecanismo principal para las
cuentas institucionales. Google sólo autentica: la cuenta debe estar dada de
alta previamente por la administración; no hay auto-registro.

## Prerrequisitos

- Proyecto de Google Cloud/Workspace de FACE con pantalla de consentimiento
  **Internal**.
- Credenciales OAuth **Web application**.
- Redirect URI exacto:
  `https://vvirtual.face-unt.ar/api/v1/auth/google/callback`.

## Variables (solo Dokploy/gestor de secretos)

`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ALLOWED_DOMAIN`,
`GOOGLE_REDIRECT_URI` (opcional).

Si falta una de las tres obligatorias, la API no arranca (fail closed). Sin
ninguna, Google queda deshabilitado y el login local de SUPERADMIN sigue
disponible.

Nunca pegar el client ID/secret en Git, chat, tickets ni logs. En Dokploy se
cargan como variables del entorno del compose; el archivo `infra/dokploy/.env`
se regenera en cada deploy y no es la fuente durable.

## Alta de una persona

1. Crear la cuenta con `POST /api/v1/users` **sin** `password` y asignar
   área/rol.
2. La persona ingresa en `/login` con su cuenta del dominio permitido.
3. El primer ingreso vincula `google_sub`. Si el correo ya estaba vinculado a
   otra identidad, se rechaza y se audita.

## Verificación

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://vvirtual.face-unt.ar/            # 401
curl -sS -o /dev/null -w '%{ssl_verify_result}\n' https://vvirtual.face-unt.ar/    # 0
curl --user staging https://vvirtual.face-unt.ar/api/v1/auth/providers             # {"google":true}
```

El usuario `staging` es el perímetro BasicAuth; su contraseña no se documenta
aquí. Sin esas credenciales, incluso `/api/v1/auth/google/*` responde 401.

## Rollback

Quitar las variables `GOOGLE_*` del entorno de Dokploy y redeploy. Google queda
deshabilitado; no borrar `google_sub` ni `oauth_flows`. El SUPERADMIN conserva
el login local de contingencia en `/login/local`.

## Seguridad

- BasicAuth sigue activo delante de todo el sitio, incluido OAuth.
- Errores al usuario siempre genéricos; la auditoría guarda sólo códigos de
  motivo, nunca correo, `sub` ni token.
- El login local (`/login/local`) es sólo para SUPERADMIN y no se enlaza desde
  `/login` cuando Google está habilitado.
- Antes de una producción abierta, agregar binding del flujo a una cookie de
  navegador además del `state` en base (ver limitación de login CSRF en el
  diseño). En staging se acepta por el perímetro BasicAuth y el cliente Internal.
