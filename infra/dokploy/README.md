# Preparación Dokploy — no desplegar sin puertas de staging

Este directorio documenta la futura instalación, **no** crea proyectos, dominios, bases ni servicios. Dokploy existente ya aloja Chatwoot; el panel se desplegará **separadamente**, con PostgreSQL exclusivo (sin reutilizar el PostgreSQL de Chatwoot ni FACE). El dominio público de la aplicación y el custodio de secretos son decisiones institucionales pendientes.

Construcción desde raíz de este repositorio: Dockerfile API `infra/docker/api.Dockerfile` (puerto 3000); web `infra/docker/web.Dockerfile` (puerto 80, proxy `/api/` a host interno `api:3000`). [Compose de ejemplo](compose.example.yml) declara **solo** web/API y toma variables externas: no crea ni configura bases. En Dokploy ajustar el build context al raíz del repositorio si el Compose se carga desde otra ruta. Para usar nombres internos diferentes hay que ajustar nginx y comprobar la resolución al recrear contenedores; no referenciar IPs cambiantes. La web debe exponerse mediante HTTPS/TLS en Dokploy. La API puede quedar solo privada tras el proxy. Definir `DATABASE_URL` (PostgreSQL exclusivo), `APP_ORIGIN=https://<dominio_aprobado>`, `NODE_ENV=production`, `EXPOSE_DOCS=false` por gestor de secretos; no incluir sus valores en repo/imagen.

Antes de arrancar API: backup de BD si ya existe, revisión y ejecución **manual** de `migration:run` con la misma imagen y env, verificación `/ready`; no ejecutar migraciones automáticamente en `CMD`. El bootstrap del primer SUPERADMIN requiere operador en sesión privada, entrada por stdin y auditoría. Ensayar rollback y restauración de backup en entorno de prueba antes de habilitar usuarios.

**Bloqueos para producción:** aprobar dominio/HTTPS, responsable de primera cuenta y provisión institucional con gate de alta API, política de backup+retención+restauración, tasa compartida de intentos (actual in-memory sólo sirve una instancia), y resolver vulnerabilidades de dependencias detectadas en `npm audit`. La fase 4 añade una integración **local no activada**: no conectar Chatwoot real ni usar datos reales sin cuenta/API token/webhook secret autorizados, host HTTPS y egress restringidos y política de retención de recibos. No agregar secretos a este Compose de ejemplo; no desplegar en **producción** hasta cerrar todos los bloqueos.

## Staging exclusivo (aún no creado)

El [manifiesto de staging](staging.compose.yml) es **distinto** del ejemplo anterior:
PostgreSQL 16 con volumen propio, API y web, solo red `private` interna, sin
puertos publicados ni variables Chatwoot. El proxy Traefik queda **apagado**
(`VV_STAGING_PUBLIC=false` predeterminado). Verificar con `npm run staging:check`;
el verificador usa exclusivamente credenciales ficticias locales y no imprime el
Compose renderizado. No guardar credenciales en este repositorio.

**No cambiar a `true` tal como está:** Traefik no llega a una web que solo está
en la red Docker `private` interna. [Isolated Deployments](../../docs/deployment/staging.md)
añade otra red propia **a los tres servicios** y conecta allí Traefik:
no expone por sí solo API ni PostgreSQL, pero la vista previa debe confirmar
que **solo web** tiene router, y que la red no se comparte con Chatwoot.
Puede requerirse seleccionar la red de Traefik en el label de web para
evitar que el proxy elija `private`. No activar el router antes de comprobar
el Compose efectivo y la conectividad del proxy.
Dokploy documenta que los dominios gratuitos `sslip.io` son HTTP; el router
propuesto con ACME es una hipótesis aún sin verificar. Si el certificado no
valida frente a una CA confiable, **no activar la exposición**, no usar
`curl -k` y no enviar usuario/contraseña. El HTTP de este manifiesto solo
redirige a HTTPS, nunca sirve contenido. Confirmar que BasicAuth cubre web
y `/api/*` antes de acceder. El hash de BasicAuth se introduce por el gestor
de secretos: Compose puede escaparlo con `$$` al mostrar la configuración;
verificar el label efectivo sin imprimir la clave.

Migraciones y bootstrap **manuales** tras configurar base exclusiva; nunca
revertir migraciones con datos ni crear usuarios reales para probar staging.
Respaldar y ensayar restauración en otra base privada antes de abrir acceso.
Las variables requeridas (solo en Dokploy) son `VV_STAGING_DB_NAME`,
`VV_STAGING_DB_USER`, `VV_STAGING_DB_PASSWORD`, `VV_STAGING_ORIGIN`,
`VV_STAGING_HOST`, `VV_STAGING_BASIC_AUTH_USER`,
`VV_STAGING_BASIC_AUTH_HASH` y `VV_STAGING_PUBLIC`. Elegir contraseñas
aleatorias, únicas y sin caracteres reservados de URL para la contraseña
PostgreSQL hasta implementar percent-encoding de `DATABASE_URL`.
No reutilizar secretos ni redes de Chatwoot/FACE.
