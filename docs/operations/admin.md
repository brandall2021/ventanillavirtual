# Administrador — operaciones actuales

Antes de crear el primer SUPERADMIN: instalar en **base exclusiva**, aplicar la migración y confirmar que no hay otro superadmin. Crear la contraseña fuera de Git (mínimo 16 caracteres) y **no** pasarla como argumento ni variable de entorno. La cuenta puede crearse **una sola vez**; el comando guarda hash Argon2id y auditoría, sin registrar correo ni contraseña en stdout.

En terminal de confianza:

```sh
read -r -p 'Correo institucional: ' VV_EMAIL
read -r -s -p 'Contraseña (mínimo 16): ' VV_PASSWORD
printf '\n'
printf '%s\n%s\n' "$VV_EMAIL" "$VV_PASSWORD" | npm run bootstrap:admin -w apps/api
unset VV_EMAIL VV_PASSWORD
```

`DATABASE_URL` y `APP_ORIGIN` deben configurarse por el gestor de secretos/entorno y `npm run build -w apps/api`/`npm run migration:run -w apps/api` deben haberse ejecutado. El comando recibe dos líneas **por stdin sin eco**, nunca por argv, y falla si existe un SUPERADMIN. El `read` y la salida por pipe no deben ejecutarse desde CI que capture el input; usar shell local privado. No usar `set -x` ni grabar la terminal. Definir custodio y recuperación institucional antes de producción.

Login: `/login`, sesión en `/`, botón «Cerrar sesión» revoca el token. Durante esta fase no hay CRUD de usuarios, roles, áreas ni restablecimiento de contraseña; no insinuar que el panel los gestiona. [Matriz de permisos](../architecture/authorization.md).
