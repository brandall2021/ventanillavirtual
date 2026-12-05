# Base técnica — diseño de la fase 1

Fuente: [PDF de Ventanilla Virtual FACE-UNT v1.0](https://github.com/brandall2021/opencod/blob/main/Especificacion_Tecnica_Ventanilla_Virtual_FACE_UNT.pdf), secciones 0–3, 5–12. Alcance de este documento: **fase 1 únicamente**. Fases 2–7 requieren sus propios diseños y pruebas de aceptación; no se simulan.

## Estructura

- Monorepo npm con `apps/api` (NestJS/TypeScript), `apps/web` (Angular standalone + Material), `database/migrations`, `database/seeds`, `docs/`, `infra/`; TypeScript estricto y scripts reproducibles.
- PostgreSQL separado: migraciones explícitas (sin `synchronize` automático), UUID generados en backend o BD, `timestamptz` UTC. Tablas iniciales: `users`, `roles`, `permissions`, `user_roles`, `role_permissions`, `departments`, `user_departments`, `sessions`, `audit_logs`; solo los campos necesarios para login y alcance por área. Creación de equipos/solicitudes/FAQ en sus fases; modelo ER incremental.
- `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`; `/health` liveness y `/ready` readiness con DB. Swagger bajo `/api/docs` solo si se habilita por configuración y protegido en producción. DTOs y errores normalizados.

## Identidad y autorización

- Login local de usuarios activos por email y contraseña con Argon2id, sin contraseña predeterminada ni cuenta administrativa en semillas de producción. Bootstrap de primer SUPERADMIN mediante comando manual con variables/entrada segura fuera de Git y con auditoría.
- Una sesión revocable en BD por login, identificador opaco aleatorio enviado como cookie `HttpOnly`, `Secure` en HTTPS, `SameSite=Lax`, con vencimiento absoluto. Guard autentica por sesión en cada request; logout revoca sesión y limpia cookie. `POST` protegido contra CSRF comprobando `Origin` permitido y usando `SameSite` + restricciones CORS. Límite de intentos de login por identidad/IP sin almacenar correo o IP en claro en logs; política concreta y mecanismo compartido se documentan antes de producción. En fase 1, un límite local es solo de desarrollo: en producción deberá ser compartido (p. ej. Redis) o aplicación de una sola instancia.
- Roles iniciales `SUPERADMIN`, `ADMIN_FACE`, `RESPONSABLE_AREA`, `OPERADOR`; permisos granulares centrales para acciones, separados de UI. Solo SUPERADMIN administra roles; ADMIN_FACE administra usuarios/áreas. `RESPONSABLE_AREA` y `OPERADOR` se restringen por membresía de área; por defecto, denegar. Cada endpoint requiere permiso y, cuando aplique, alcance por área. Un usuario inactivo o sesión revocada no accede. Registrar login/logout y cambios de acceso sin secretos ni datos personales sensibles.
- LDAP/SSO, MFA y recuperación por correo quedan como extensión posterior; no aparentar que funcionan en fase 1. La UI nunca sustituye comprobaciones del backend.

## Frontend

Pantalla de ingreso real, shell Angular Material con navegación accesible y «Mi sesión»/cerrar sesión; ruta protegida y estado de carga/error/vacío. HTTP usa cookies con credenciales, sin guardar token en localStorage. Elementos para áreas/solicitudes futuros permanecen **sin rutas falsas ni números ficticios**. Zona `America/Argentina/Tucuman` al presentar tiempos; BD guarda UTC. Marca visual sobria, sin logos de terceros no autorizados.

## Operación y pruebas

`.env.example` con nombres y placeholders no operativos; validar configuración antes de arrancar. CORS restrictivo, HTTPS en producción, límites de payload, logging estructurado con `request_id` sin cookies/secretos. Dockerfiles separados y ejemplo Dokploy **sin despliegue ni recursos nuevos**; migración es un paso manual/controlado previo a publicar versión, jamás destructiva en cada reinicio. Docs de instalación, rollback, OpenAPI, modelo ER inicial y manual breve de login/gestión de sesión.

Pruebas unitarias e integración con PostgreSQL aislado: login válido/inválido e inactivo, rate limit, logout revocado, acceso no autenticado 401, rol insuficiente 403, alcance cruzado de área 403, auditoría sin secretos y migración limpia. Angular prueba ingreso, cierre de sesión y guard; lint/build/test completos. Aceptación fase 1: AC-01 y núcleo de AC-02; AC-03 (CRUD), AC-04–AC-12 pertenecen a fases posteriores, AC-13/14 a instalación/operaciones y piloto.

## No suposiciones silenciosas

Los nombres de categorías, dominios, cuenta Chatwoot y responsables son pendientes institucionales en `docs/architecture/discovery.md`. La política de sesión/rate limit y su dependencia de infraestructura se valida antes de producción. La fase 1 no obtiene secretos de producción ni lee datos reales.
