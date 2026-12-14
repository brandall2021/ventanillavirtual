# API — fases 1 a 6 (fase 6 solo local)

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
| GET | `/api/v1/requests?page=&limit=&number=&status=&departmentId=&categoryId=&assignedUserId=&channel=&priority=&from=&to=&unassigned=` | Sesión + `requests:read`; alcance por área actual en SQL |
| GET | `/api/v1/requests/options` | Sesión + `requests:read`; áreas propias activas, categorías activas y operadores elegibles |
| GET | `/api/v1/requests/:id` | Sesión + `requests:read` + área actual |
| GET | `/api/v1/requests/:id/history` | Sesión + `requests:read` + área actual; contenido restringido |
| POST | `/api/v1/requests` | Sesión + `requests:create` + área activa permitida + Origin |
| POST | `/api/v1/requests/:id/assign` | Sesión + `requests:manage` + área actual + Origin |
| POST | `/api/v1/requests/:id/derive` | Sesión + `requests:manage` + área actual + Origin |
| POST | `/api/v1/requests/:id/status` | Sesión + área actual + permiso/operador asignado según estado + Origin |
| POST | `/api/v1/requests/:id/priority` | Sesión + `requests:manage` + área actual + Origin |
| POST | `/api/v1/requests/:id/notes` | Sesión + área actual + permiso/operador asignado + Origin |
| GET | `/api/v1/requests/:id/conversations` | Sesión + `requests:read` + área actual; no consulta Chatwoot |
| POST | `/api/v1/requests/:id/conversations` | Sesión + `requests:manage` + área actual + Origin; verifica cuenta/conversación externamente |
| POST | `/api/v1/integrations/chatwoot/webhook` | Sin sesión/Origin; body crudo firmado con secreto de cuenta; 202 idempotente |
| GET | `/api/v1/dashboard?from=&to=&departmentId=&categoryId=&channel=&assignedUserId=` | `dashboard:read`: admin global o responsable de área activa propia |
| GET | `/api/v1/dashboard/options` | `dashboard:read`: filtros del alcance autorizado |
| GET | `/api/v1/dashboard/export?from=&to=&departmentId=&categoryId=&channel=&assignedUserId=` | `dashboard:export`: mismo alcance, CSV agregado y auditoría previa |
| GET | `/api/v1/faq/categories?page=&limit=&q=` | `faq:manage`: categorías FAQ administrativas |
| POST / PATCH | `/api/v1/faq/categories[/:id]` | `faq:manage` + Origin; alta / edición y desactivación |
| GET | `/api/v1/faq/questions?page=&limit=&q=` | `faq:manage`: preguntas de cualquier estado |
| GET | `/api/v1/faq/questions/:id` | `faq:manage`: detalle y todas las versiones |
| POST / PATCH | `/api/v1/faq/questions[/:id]` | `faq:manage` + Origin; alta / edición de borrador y activación |
| POST | `/api/v1/faq/questions/:id/answers` | `faq:manage` + Origin; nueva versión de respuesta |
| POST | `/api/v1/faq/answers/:id/approve` | `faq:approve` + Origin; aprueba una sola vez una versión de otro autor |
| POST | `/api/v1/faq/questions/:id/publish` | `faq:publish` + Origin; elige versión aprobada vigente |
| POST | `/api/v1/faq/questions/:id/unpublish` | `faq:manage` + Origin; retira la publicación |
| GET | `/api/v1/faq/published?page=&limit=&q=` | `faq:read`: lectura interna con sesión, solo respuestas publicadas y vigentes |
| GET | `/api/v1/auth/providers` | sin sesión: indica si el ingreso con Google está configurado |
| GET | `/api/v1/auth/google/start?returnTo=` | inicia el flujo OAuth (302 a Google) |
| GET | `/api/v1/auth/google/callback` | retorno de Google; crea sesión (302 al `returnTo` seguro) |

La respuesta de login establece cookie HttpOnly `vv_session`, Path `/api/v1`, SameSite=Lax (Secure en producción). No existe JWT ni tokens en localStorage. `X-Request-ID` permite correlacionar solicitudes sin registrar IP/cookies/cuerpo en logs. El servicio define un máximo de 100 KiB por body HTTP. Para desarrollo, configurar `EXPOSE_DOCS=true` y consultar `/api/docs`; en producción se rechaza esa opción.

`/auth/me` incluye códigos de rol vigentes; los listados requieren sesión
administradora y devuelven `{items,total,page,limit}` (`limit` máximo 50).
Las rutas de usuario no devuelven `password_hash`; crear exige
`email,firstName,lastName` y un `password` **opcional** (sin contraseña la
cuenta sólo puede ingresar con Google), y acepta `departmentIds` y `role` según
privilegios. `POST /auth/login` local es **sólo break-glass**: exige rol
`SUPERADMIN` activo y contraseña local; cualquier otro caso devuelve 401
genérico. PATCH modifica perfil, activo y membresías; PUT role recibe un
rol fijo. Código de área es estable tras crear. POST/PATCH/PUT comprueban
Origin; 400 indica validación, 401 sesión inválida, 403 permiso insuficiente,
404 recurso ausente y 409 conflicto o invariante (p. ej., último SUPERADMIN).
Roles y áreas se autorizan en servidor aun si se ingresa manualmente la URL.

Los endpoints de equipos y categorías usan listados `{items,total,page,limit}`, `limit` máximo 50; el código de categoría no se puede editar, y `suggestedDepartmentId:null` quita la sugerencia. `chatwootTeamId` se devuelve nulo y no se acepta como entrada. La semilla no crea equipos/categorías institucionales. Las operaciones de escritura insertan auditoría de IDs en la misma transacción. OpenAPI generada en desarrollo describe únicamente los controladores existentes; la autorización real está en guards del servidor y debe verificarse independientemente del documento OpenAPI.

## Solicitudes (fase 3, desarrollo local)

`POST /requests` acepta `title` (1–160), `description` (1–4000), `departmentId` UUID y opcionales `categoryId`, `priority` (`BAJA|NORMAL|ALTA|URGENTE`), `channel` (`PRESENCIAL|TELEFONO|EMAIL|WEB`), `contactName` y `contactEmail`. No acepta número, DNI, teléfono ni IDs de Chatwoot. El servidor reserva `VV-AAAA-000001` transaccionalmente según el año civil de Tucumán; estado inicial `RECIBIDA` y `version=1`. La respuesta de alta y el detalle incluyen contacto/descripcion y deben tratarse como restringidos. El listado devuelve `{items,total,page,limit}` con proyección **sin** contacto, descripción ni notas, orden reciente y `limit` 1..50. `number` busca prefijo literal escapado; no se acepta `q`. `from`/`to` requieren instantes ISO UTC con `Z` y definen rango inclusivo.

Las acciones llevan `version` entero positivo y responden con detalle y versión incrementada: `assign {assignedUserId:UUID|null,version}`, `derive {departmentId:UUID,reason,version}`, `status {status,version,reason?,resolution?}`, `priority {priority,version}`, `notes {text,version}`. Una versión obsoleta o transición incompatible da 409; motivos y resultado obligatorios según transición. `history` devuelve `{items:[{id,requestId,actorUserId,action,fromStatus,toStatus,fromDepartmentId,toDepartmentId,fromAssigneeId,toAssigneeId,detail,createdAt}]}` en orden cronológico. Sólo usuarios con acceso al área **actual** pueden verlo; contiene notas/resultados/motivos y no debe mostrarse en listados ni logs. Cada cambio crea un evento y audit técnico de IDs en la misma transacción. Instantes almacenados en UTC, visualización en `America/Argentina/Tucuman`. Estados y permisos de cierre/reapertura son supuestos locales a ratificar antes de producción.

## Vínculos Chatwoot — fase 4 local, sin cuenta real configurada

`POST /requests/:id/conversations` acepta `{accountId:entero_positivo,displayId:entero_positivo,version:entero_positivo}`. `displayId` es el número **visible en una cuenta**, no el PK interno. Requiere sesión, Origin y permiso `requests:manage` sobre el área actual; verifica GET por Application API usando token **solo servidor** antes de iniciar la transacción y revalida área y versión bajo lock antes de insertar vínculo y audit técnico `{requestId,conversationLinkId}`. No cambia `requests.version/status` ni agrega `request_history`. 409 para cuenta/conversación no verificable, duplicado o versión obsoleta; 503 si falta configuración o la API externa no responde, sin perder el detalle local. No hay búsqueda externa ni desvinculación.

`GET /requests/:id/conversations` requiere lectura del área actual; obtiene referencias **solo de BD propia**, sin llamada remota. Responde `{items:[{id,requestId,accountId,displayId,externalStatus,inboxId,lastExternalAt,createdAt,availability}]}`; sin mensajes, contacto, agente, token ni URL arbitraria. `availability=available` significa configuración válida, **no prueba conectividad en tiempo real**; `not_configured` indica configuración ausente. Un error de vinculación muestra 503 y permite reintentar. La caché refleja la última proyección conocida, no estado vigente garantizado.

`POST /integrations/chatwoot/webhook` acepta **solo** `application/json` crudo hasta 64 KiB, sin cookie ni Origin; firma `X-Chatwoot-Signature: sha256=<64 hex>` con HMAC-SHA256 de `X-Chatwoot-Timestamp + '.' + body` y ventana ±300 s. `X-Chatwoot-Delivery` es opcional (si falta, se deriva clave del body autenticado). Devuelve 202 también para duplicados de la **misma** clave; 401 por firma/replay, 400 por payload/cuenta/evento inválido, 413 por body excesivo, 503 sin configuración o ante fallo de BD para permitir reintento. Inserta recibo mínimo y actualiza caché si hay vínculo en una transacción; **nunca** crea solicitudes ni cambia su estado, ni registra mensajes o payload crudo. Delivery IDs distintos no garantizan deduplicación semántica.

## Indicadores de gestión — fase 5, exclusivamente local

`GET /dashboard` devuelve `{generatedAt,period:{from,to},timeZone,received,resolved,distinctResolvedRequests,pendingNow,inProgressNow,unassignedNow,operatorLoad,reopened,reopenedRequests,reopenRate,resolutionHours,firstResponseHours,overdue,trend,byChannel,byCategory,byDepartment,oldestOpen}`. `from` y `to` son instantes ISO **UTC** estrictos con `Z`; intervalo `[from,to)` (fin excluido), máximo 366 días, por defecto últimos 30 días hasta el instante de consulta. La UI interpreta fechas elegidas como días civiles de Tucumán y envía el comienzo UTC de `desde` y del día posterior a `hasta`. Un filtro UUID/canal/fecha inválido o parámetro desconocido responde 400; área no autorizada 403 aunque no tenga solicitudes. No exponer contacto, descripción, título ni notas.

`received` cuenta altas en el período; `resolved` cuenta eventos `STATUS_CHANGED→RESUELTA` en el período, aunque una solicitud se haya resuelto más de una vez; `distinctResolvedRequests` distingue solicitudes únicas. `resolutionHours` mide de creación a **cada** resolución y entrega `mean`, `median` y `sampleSize`, con media/mediana `null` sin muestra. `reopened` cuenta eventos `REOPENED` en el período; `reopenedRequests` cuenta solicitudes distintas y `reopenRate` divide por solicitudes distintas con algún evento `CLOSED` anterior a `to` (`null` si no hay denominador). Estos eventos se atribuyen al área **actual**, no al área al momento del evento. Tendencia diaria se agrupa en Tucumán e incluye días sin altas; distribuciones por canal/categoría/área corresponden a la cohorte de altas, con atributos actuales y nulos etiquetados.

`pendingNow` = estados actuales `RECIBIDA|PENDIENTE`; `inProgressNow` = `EN_PROCESO`; `unassignedNow` = abiertas sin operador; `operatorLoad.assignedNow` = abiertas asignadas, **total sin desglose personal**. `oldestOpen` entrega hasta 10 números/estados/áreas/fechas de solicitudes abiertas del área visible. Estas cifras son **situación actual**, no foto del final del período: `from/to` no las limita, aunque los filtros de dimensiones sí. `firstResponseHours` y `overdue` siempre devuelven `{available:false,reason}`: faltan un evento real de primera respuesta humana y SLA/calendario institucional respectivamente; no sustituir ausencia por cero.

`GET /dashboard/options` devuelve `{departments,categories,operators,channels}` para el alcance visible; no concede permiso para administrar categorías. `GET /dashboard/export` aplica los **mismos filtros y ACL**; responde CSV UTF-8 de métricas/dimensiones agregadas, `Content-Disposition: attachment`, `Cache-Control: private,no-store`, sin filas de solicitudes ni datos personales; protege celdas contra fórmulas. Registra `DATA_EXPORTED` con IDs/filtros seguros y fechas **antes de enviar**; si no se confirma la auditoría no entrega CSV (error genérico). Los tres endpoints exigen sesión; SUPERADMIN/ADMIN_FACE tienen alcance global, RESPONSABLE_AREA sólo áreas activas propias y OPERADOR recibe 403. Los cálculos comparten snapshot PostgreSQL `REPEATABLE READ` por request. Fórmulas y uso institucional requieren ratificación FACE antes de producción.

## FAQ — fase 6, exclusivamente local

La categoría FAQ es distinta de `categories` (categorías de solicitudes). La gestión en `/faq/categories` y `/faq/questions` requiere SUPERADMIN o ADMIN_FACE; solo estos roles pueden crear respuestas, aprobar y publicar. Los listados administrativos admiten `page` desde 1, `limit` 1–50 y `q` de hasta 100 caracteres, con respuesta `{items,total,page,limit}`. Crear categoría acepta `{name,description?,displayOrder?}`; PATCH acepta `name`, `description` (incluido `null`), `displayOrder` o `active`. Crear pregunta acepta `{categoryId,question,keywords?}`; PATCH permite `categoryId`, `question`, `keywords` o `active`, pero enunciado/categoría/palabras clave se inmovilizan tras cualquier aprobación. No se envían categorías/preguntas predeterminadas ni contenido institucional.

`POST /faq/questions/:id/answers {body}` crea una versión inmutable sin aprobación. `POST /faq/answers/:id/approve {validFrom?,validUntil?}` exige una segunda cuenta administradora activa, distinta del autor, y acepta instantes ISO UTC con `Z` y extremos abiertos; aprobar **no** publica. `POST /faq/questions/:id/publish {answerId}` requiere versión de la misma pregunta aprobada y vigente, categoría/pregunta activas; `POST /faq/questions/:id/unpublish` retira la publicación, sin borrar versiones anteriores. El canal de publicación está fijado a `INTERNO`; no existe publicación externa ni API anónima.

`GET /faq/published` requiere sesión (cualquier rol interno) y devuelve solo `{items:[{id,category,question,answer}],total,page,limit}`; `q` busca pregunta/categoría. El servidor filtra en SQL pregunta y categoría activas, estado `PUBLICADA`, versión aprobada y vigencia `validFrom <= ahora < validUntil`; una versión vencida deja de aparecer **sin esperar un job**. `Cache-Control: private, no-store`; el listado nunca incluye borradores, autores/aprobadores, PII ni HTML. La interfaz trata la respuesta como texto plano. Todas las escrituras exigen Origin y guardan auditoría de IDs/versión en la misma transacción; 400 entrada inválida, 401 sin sesión, 403 sin rol o autoaprobación, 404 inexistente, 409 conflicto de estado/vigencia. Esta aprobación entre cuentas de ensayo **no** equivale a aprobación institucional FACE ni habilita uso real.
