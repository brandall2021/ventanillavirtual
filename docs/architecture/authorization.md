# Autorización — fases 1 a 5 (fase 5 solo local)

`SessionGuard` valida una sesión activa en PostgreSQL. `AccessGuard` deniega si
falta permiso o contexto; no se confía en la UI. `@RequirePermission` define la
acción y `@RequireDepartmentScope('id')` exige membresía activa para cada recurso
con área. Los identificadores de área del URL no conceden acceso por sí mismos.

| Rol | users:read/write | departments:read/write | teams:read/write | categories:read/write | roles:write | Alcance |
| --- | --- | --- | --- | --- | --- | --- |
| SUPERADMIN | sí | sí | sí | sí | sí | Global |
| ADMIN_FACE | sí | sí | sí | sí | no | Global |
| RESPONSABLE_AREA | no | leer | leer | no | no | Sólo membresía de área activa |
| OPERADOR | no | no | no | no | no | Solicitudes de áreas activas propias; sólo trabaja las asignadas |

La tabla `role_permissions` refleja la matriz para documentación/semilla local;
el guard aplica la matriz de código como fuente única de permisos durante fases 1 a 3.
Los registros `user_roles` y `user_departments` se consultan en cada solicitud;
los códigos de rol desconocidos no confieren permisos. La semilla de desarrollo
solo crea roles, permisos y un área ficticia en PostgreSQL local. **No crea
cuentas ni contraseñas**, y no corre automáticamente en el servidor.

`GET /api/v1/departments/:id` devuelve únicamente `id` y `name` si el usuario
tiene permiso, alcance y el área está activa. Listar, crear y actualizar áreas
son acciones globales solo para SUPERADMIN/ADMIN_FACE; la membresía de
RESPONSABLE_AREA no autoriza esas acciones. El listado y la modificación de
usuarios son también globales y solo para administradores: ADMIN_FACE no
puede crear ni alterar un SUPERADMIN ni cambiar roles. `PUT /users/:id/role`
requiere SUPERADMIN. No existe endpoint genérico para editar permisos o roles.
El último SUPERADMIN activo no puede desactivarse ni perder ese rol.
La interfaz oculta enlaces ajenos, pero cada endpoint vuelve a consultar
sesión, rol y alcance en el servidor.

El permiso `teams:read` por sí solo no da acceso global: el servicio de equipos
exige el ID del área en el listado de un RESPONSABLE_AREA y vuelve a comprobar
`ScopeService.allowed(actor,'teams:read',departmentId)` en lista, detalle y
lectura de integrantes; sólo equipos y áreas activos están visibles para ese
rol. Sólo SUPERADMIN/ADMIN_FACE crean/editan equipos, reemplazan integrantes y
administran categorías globalmente. Un integrante debe ser usuario activo y
miembro del área. Las categorías no son FAQ ni una derivación automática; su
área/prioridad son sugerencias para fases futuras.

## Solicitudes administrativas locales

| Rol | requests:read | requests:create | requests:manage | requests:work | Alcance efectivo |
| --- | --- | --- | --- | --- | --- |
| SUPERADMIN | sí | sí | sí | sí | Global |
| ADMIN_FACE | sí | sí | sí | sí | Global |
| RESPONSABLE_AREA | sí | sí | sí | no | Sólo área actual propia activa |
| OPERADOR | sí | sí | no | sí | Lee/crea en área propia activa; actúa sólo si está asignado a la solicitud |

`AccessGuard` controla permiso global, pero no el alcance real: el servicio comprueba
`ScopeService.allowed(actor,permission,departmentId)` en alta, detalle e
historial. La bandeja incorpora membresía y área activa directamente en SQL.
Un responsable anterior deja de acceder a una solicitud derivada a otro
sector; los filtros no autorizan consultar otras áreas. OPERADOR no se
autoasigna, deriva, cambia prioridad, cierra ni reabre. El destino de
derivación debe ser otra área activa y el operador asignado debe estar
activo, tener rol OPERADOR y pertenecer al área. Cada mutación vuelve a
comprobar área actual, asignación y versión, con `OriginGuard` para el POST.
El historial contiene contenido restringido; audit_logs.metadata y logs
técnicos no registran notas, motivos, contacto ni descripción.

Esta matriz, los estados y las reglas de cierre son **supuestos locales**:
FACE debe ratificarlos junto a privacidad y retención antes del piloto.

## Referencias Chatwoot

`GET /requests/:id/conversations` requiere sesión, `requests:read` y permiso sobre el área **actual** de la solicitud. `POST` requiere `requests:manage`, Origin permitido y una versión vigente, que se revalida bajo lock después de consultar la API remota. Admin global o responsable de área activa pueden vincular; operador puede leer en área propia, pero no vincular. Al derivar, el área anterior pierde acceso incluso a los enlaces; la UI limpia las referencias si la lectura pierde autorización. Nunca se decide autorización a partir del estado externo ni del permiso coarse sin área.

Solo el endpoint de recepción `/api/v1/integrations/chatwoot/webhook` es público sin cookie/Origin: exige secreto configurado, HMAC del **body crudo**, timestamp fresco y cuenta permitida antes de procesar. Su recibo durable no crea permisos, solicitudes, historial ni cambios de estado local; los mensajes y contactos del payload se descartan.

## Indicadores y exportación — fase 5 local

| Rol | dashboard:read | dashboard:export | Alcance efectivo |
| --- | --- | --- | --- |
| SUPERADMIN / ADMIN_FACE | sí | sí | Global |
| RESPONSABLE_AREA | sí | sí | Sólo solicitudes en sus áreas **actuales y activas** |
| OPERADOR | no | no | 403 incluso con sesión |

`AccessGuard` controla la capacidad; el servicio vuelve a leer roles y
membresías **dentro de la misma instantánea REPEATABLE READ** que todos los
conteos. La consulta limita áreas de responsables mediante `EXISTS
user_departments` y `departments.active=true`; un filtro `departmentId`
ajeno da 403 incluso sin registros. `/dashboard/options` sólo enumera áreas
permitidas y operadores activos de ellas. El CSV repite alcance/filtros y
registra `DATA_EXPORTED` con metadatos de IDs/período en la transacción
antes de devolver datos. Nunca exporta contactos, títulos, notas ni
clasificaciones personales de desempeño. Los permisos y las fórmulas
siguen sujetos a aprobación institucional.
