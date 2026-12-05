# API — fases 1 y 2

Rutas implementadas (JSON y errores NestJS):

| Método | Ruta | Autorización |
|---|---|---|
| GET | `/health` | Liveness, pública |
| GET | `/ready` | Readiness DB + esquema, pública |
| POST | `/api/v1/auth/login` | Origen permitido, credenciales |
| GET | `/api/v1/auth/me` | Cookie de sesión |
| POST | `/api/v1/auth/logout` | Cookie + origen permitido |
| GET | `/api/v1/departments/:id` | Sesión + `departments:read` + alcance de área |
| GET | `/api/v1/departments?page=&limit=&q=&active=` | SUPERADMIN/ADMIN_FACE; listado global paginado |
| POST | `/api/v1/departments` | SUPERADMIN/ADMIN_FACE; origen permitido |
| PATCH | `/api/v1/departments/:id` | SUPERADMIN/ADMIN_FACE; origen permitido |
| GET | `/api/v1/users?page=&limit=&q=` | SUPERADMIN/ADMIN_FACE; listado global paginado |
| GET | `/api/v1/users/:id` | SUPERADMIN/ADMIN_FACE |
| POST | `/api/v1/users` | SUPERADMIN/ADMIN_FACE; origen permitido |
| PATCH | `/api/v1/users/:id` | SUPERADMIN/ADMIN_FACE; origen permitido |
| PUT | `/api/v1/users/:id/role` | Solo SUPERADMIN; origen permitido |
| GET | `/api/v1/teams?page=&limit=&q=&departmentId=&active=` | Admin global; RESPONSABLE_AREA sólo área propia activa (`departmentId` obligatorio) |
| GET | `/api/v1/teams/:id` | Admin global o responsable del área activa |
| POST | `/api/v1/teams` | SUPERADMIN/ADMIN_FACE; origen permitido |
| PATCH | `/api/v1/teams/:id` | SUPERADMIN/ADMIN_FACE; origen permitido |
| GET | `/api/v1/teams/:id/members` | Admin global o responsable del área activa; incluye integrantes inactivos identificados |
| PUT | `/api/v1/teams/:id/members` | SUPERADMIN/ADMIN_FACE; origen permitido; `{userIds: UUID[]}` reemplaza los integrantes activos |
| GET | `/api/v1/categories?page=&limit=&q=&active=` | SUPERADMIN/ADMIN_FACE; catálogo global |
| GET | `/api/v1/categories/:id` | SUPERADMIN/ADMIN_FACE |
| POST | `/api/v1/categories` | SUPERADMIN/ADMIN_FACE; origen permitido |
| PATCH | `/api/v1/categories/:id` | SUPERADMIN/ADMIN_FACE; origen permitido |

La respuesta de login establece cookie HttpOnly `vv_session`, Path `/api/v1`, SameSite=Lax (Secure en producción). No existe JWT ni tokens en localStorage. `X-Request-ID` permite correlacionar solicitudes sin registrar IP/cookies/cuerpo en logs. El servicio define un máximo de 100 KiB por body HTTP. Para desarrollo, configurar `EXPOSE_DOCS=true` y consultar `/api/docs`; en producción se rechaza esa opción.

`/auth/me` incluye códigos de rol vigentes; los listados requieren sesión
administradora y devuelven `{items,total,page,limit}` (`limit` máximo 50).
Las rutas de usuario no devuelven `password_hash`; crear exige
`email,firstName,lastName,password` y acepta `departmentIds` y `role` según
privilegios. PATCH modifica perfil, activo y membresías; PUT role recibe un
rol fijo. Código de área es estable tras crear. POST/PATCH/PUT comprueban
Origin; 400 indica validación, 401 sesión inválida, 403 permiso insuficiente,
404 recurso ausente y 409 conflicto o invariante (p. ej., último SUPERADMIN).
Roles y áreas se autorizan en servidor aun si se ingresa manualmente la URL.

Los endpoints nuevos de equipos y categorías usan listados `{items,total,page,limit}`, `limit` máximo 50; el código de categoría no se puede editar, y `suggestedDepartmentId:null` quita la sugerencia. `chatwootTeamId` se devuelve nulo y no se acepta como entrada. La semilla no crea equipos/categorías institucionales. Las operaciones de escritura insertan auditoría de IDs en la misma transacción. No existen endpoints para solicitudes/Chatwoot todavía. OpenAPI generada en desarrollo describe únicamente los controladores existentes; la autorización real está en guards del servidor y debe verificarse independientemente del documento OpenAPI.
