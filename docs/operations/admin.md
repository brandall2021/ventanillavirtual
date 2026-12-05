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

Login: `/login`, sesión en `/`, botón «Cerrar sesión» revoca el token.
En desarrollo local, SUPERADMIN y ADMIN_FACE pueden gestionar perfiles y
áreas desde `/administracion/usuarios` y `/administracion/areas`.
ADMIN_FACE solo crea cuentas OPERADOR, no cambia roles ni edita cuentas
SUPERADMIN. Solo SUPERADMIN puede cambiar un rol. Una cuenta inactiva pierde
sesiones; no se puede quitar el último SUPERADMIN activo. Cada operación
registra auditoría con IDs, sin datos personales ni contraseñas en metadata.

**La creación de cuentas desde el formulario está oculta en builds de
producción** hasta que exista un mecanismo institucional de provisión y
cambio obligatorio de contraseña. La API de alta también requiere una
decisión institucional/controles adicionales antes de habilitar despliegue;
el bloqueo visual no reemplaza la autorización del servidor. No entregar
claves por canales inseguros ni crear usuarios institucionales con seeds.
Bootstrap y cuentas legacy pueden tener nombre/apellido NULL; completar
perfil solo tras autorización. No hay restablecimiento de contraseña ni
gestión de solicitudes (fase 3). [Matriz de permisos](../architecture/authorization.md).

En desarrollo local, SUPERADMIN y ADMIN_FACE también gestionan equipos
desde `/administracion/equipos` y categorías desde
`/administracion/categorias`. Cada equipo pertenece a un área estable;
un integrante activo debe pertenecer a ella. Al quitarle esa área al
usuario, se retira su membresía de los equipos afectados. La
desactivación conserva el equipo/categoría en el historial. El área y
la prioridad de la categoría son sólo sugerencias, no asignaciones
automáticas. No cargar IDs de Chatwoot ni seed de categorías reales: se
necesita validación institucional antes de usarlas en producción.
