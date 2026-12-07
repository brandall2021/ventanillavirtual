# Staging aislado de Ventanilla Virtual — diseño

**Estado:** propuesta de despliegue de prueba, aprobada en principio por el usuario; no representa autorización para producción ni para compartir datos reales. Código de aplicación publicado en `origin/master` (`ad38619`). El despliegue no existe aún.

## Decisión y límites

- Crear un **proyecto/stack nuevo** en Dokploy FACE, separado del stack Chatwoot existente, con una sola instancia API NestJS, una web Angular/nginx y PostgreSQL 16 **exclusivo** con volumen persistente. No reutilizar bases, usuarios, redes ni secretos de Chatwoot/FACE. No conectar la integración Chatwoot: variables `CHATWOOT_*` vacías. Ningún seed de personas, consultas ni FAQ institucionales.
- Alternativa descartada: conectar una BD o servicio existente. Reduce configuración pero rompe aislamiento, propiedad de datos y rollback; tampoco se usará la base local de pruebas `vv_test`.
- Solo la web recibe un dominio externo temporal, por ejemplo `vv-staging-200-58-102-223.sslip.io` (verificar DNS/IP antes de usar). `APP_ORIGIN` debe ser exactamente el origen `https://...`. La API se consume por `/api/` en nginx y **no tiene dominio público propio**. PostgreSQL no publica puertos. Preferir **Isolated Deployments** de Dokploy y confirmar en la vista previa que solo web tiene router Traefik; comprobar que no hay rutas ni redes hacia Chatwoot.

## Acceso y secretos

- Toda petición externa, incluidos `/api/*` y archivos estáticos, requiere **HTTPS válido y una barrera de acceso adicional** en el proxy (BasicAuth de Traefik o restricción por IP verificada). No publicar primero y proteger después: se crea el stack sin dominio público, se configura y prueba la barrera en ruta de prueba, y solo entonces se habilita el dominio. Si Dokploy no permite demostrar que la protección cubre API y web, detener la exposición. La cookie de sesión sigue siendo HttpOnly/Secure y la autorización de la API se verifica independientemente.
- Credenciales PostgreSQL y barrera de acceso generadas de forma aleatoria, almacenadas en el gestor de secretos de Dokploy **para este stack**, nunca Git, imagen, logs, chat o salida de comandos. Se necesita acordar custodio/recuperación antes de entregar acceso. No inventar cuenta institucional: para probar login, una persona autorizada ejecuta bootstrap por stdin privado en la base staging y conserva su clave; sin esa intervención se puede verificar salud pero no flujos autenticados.
- Provisión de usuarios por API sin gate institucional, rate limit en memoria y tres vulnerabilidades moderadas transitivas impiden producción. En staging se acepta una sola instancia, acceso restringido y datos ficticios como contención temporal; no son correcciones de seguridad para producción.

## Instalación y verificaciones

1. Verificar que los Dockerfiles construyen desde la raíz del repo privado y que el stack *no ejecuta migraciones automáticamente* en cada arranque. No editar ni redeployar servicios Chatwoot. Inspeccionar el Compose final antes de aplicar dominio/TLS; no colocar claves en Compose versionado.
2. Crear BD exclusiva vacía con volumen persistente, healthcheck y política de respaldo de staging; aplicar **manualmente** las seis migraciones en esa BD, verificar que finalizan antes de iniciar API. Ensayar restauración en otra BD aislada antes de dar acceso. No usar `migration:revert` en una BD con datos; ninguna migración en producción/FACE/Chatwoot.
3. Construir/desplegar API+web a partir del commit exacto `ad38619`; activar el dominio HTTPS temporal solo tras comprobar certificado y control de acceso. Verificar `health`, `ready`, frontend, GET/POST no autenticados (401/403 según ruta), ACL tras bootstrap autorizado, persistencia entre reinicios, ausencia de acceso directo API/PG y que Chatwoot no recibe solicitudes.
4. Guardar ID del despliegue y resultado de smoke en runbook. Si falla TLS, la barrera, migración, respaldo o el aislamiento, mantener web **sin exposición** y reportar el bloqueo; no omitir pruebas ni sustituir staging por producción.

## Puertas pendientes

- Para preparar recursos remotos: confirmar el acceso efectivo a Dokploy, permisos para crear stack y credenciales de Git privado; no leer/copiar secretos de otros proyectos. Aprobar un custodio de secretos y el método de acceso restringido si se requiere intervención humana. La elección previa de staging y dominio temporal no autoriza habilitar cuentas reales.
- Para producción: provisión institucional con gate backend y cambio obligatorio de claves, rate limiting distribuido y proxy confiable, dependencias, dominio/TLS/backups/retención ratificados, reglas FACE de contacto/estados/FAQ y secretos/egress Chatwoot aprobados. Staging **no** convierte esas puertas en aprobadas.
