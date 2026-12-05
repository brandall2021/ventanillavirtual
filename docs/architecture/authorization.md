# Autorización inicial

`SessionGuard` valida una sesión activa en PostgreSQL. `AccessGuard` deniega si
falta permiso o contexto; no se confía en la UI. `@RequirePermission` define la
acción y `@RequireDepartmentScope('id')` exige membresía activa para cada recurso
con área. Los identificadores de área del URL no conceden acceso por sí mismos.

| Rol | users:read/write | departments:read/write | roles:write | Alcance |
| --- | --- | --- | --- | --- |
| SUPERADMIN | sí | sí | sí | Global |
| ADMIN_FACE | sí | sí | no | Global |
| RESPONSABLE_AREA | no | leer | no | Sólo membresía de área activa |
| OPERADOR | no | no | no | Requiere permisos explícitos en fases futuras |

La tabla `role_permissions` refleja la matriz para documentación/semilla local;
el guard aplica la matriz de código como fuente única de permisos durante fase 1.
Los registros `user_roles` y `user_departments` se consultan en cada solicitud;
los códigos de rol desconocidos no confieren permisos. La semilla de desarrollo
solo crea roles, permisos y un área ficticia en PostgreSQL local. **No crea
cuentas ni contraseñas**, y no corre automáticamente en el servidor.

El único recurso de área hoy es `GET /api/v1/departments/:id`, que devuelve
únicamente `id` y `name` si el usuario tiene permiso, alcance y el área está
activa. Fases posteriores definirán acciones de escritura y su auditoría.
