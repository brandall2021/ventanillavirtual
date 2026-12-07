# Staging aislado — preflight y puertas de publicación

Estado: **sin recursos de staging creados y sin ruta pública habilitada**. Este
documento no autoriza producción, datos reales, credenciales institucionales
ni conexión a Chatwoot. Versión de aplicación prevista: `ad38619` (más los
commits de infraestructura publicados con autorización de rama).

## Evidencia de preflight de solo lectura

- `dokploy.face-unt.ar` y
  `vv-staging-200-58-102-223.sslip.io` resolvieron a `200.58.102.223`.
  La interfaz de Dokploy respondió HTTPS 200 con CA válida (`curl`
  `ssl_verify_result=0`). El hostname propuesto de staging **no** tiene aún
  certificado válido: `curl` estricto rechazó el certificado autofirmado
  (`ssl_verify_result=18`). No se usó `-k` ni se enviaron credenciales.
- Dokploy devolvió ocho proyectos y 22 contenedores en consultas de
  inventario de solo lectura; no había un proyecto o contenedor de staging
  de Ventanilla Virtual. Hay un proyecto existente del mismo sistema que
  aloja Chatwoot: **no modificarlo ni usar sus recursos**.
- El repositorio `brandall2021/ventanillavirtual` es privado, rama por
  defecto `master`; `origin/master` estaba en `ad38619`. El acceso local a
  GitHub **no demuestra** que un proyecto nuevo de Dokploy tenga acceso de
  lectura a este repositorio; se verificará antes de crear el Compose.
- [Dokploy Domains para Compose][compose-domains] permite etiquetas Traefik
  manuales o dominio administrado por UI; **no combinar ambos**. Su vista
  «Preview Compose» sólo se puede comprobar tras crear el recurso.
  [Isolated Deployments][isolated] agrega una red propia **a todos los
  servicios** y conecta Traefik a ella. No significa que solo `web` esté en
  esa red: verificar la configuración efectiva y que **solo `web` tenga
  `traefik.enable` y routers**; `api` y `db` jamás tienen `ports` ni routers.
  La red debe ser distinta de la de Chatwoot. Si Traefik elige la red
  `private` interna para llegar a `web`, fijar explícitamente la red
  correcta en su label antes de activar la ruta, según el nombre real
  observado en el preview.
- Dokploy advierte que sus dominios gratuitos `sslip.io` integrados
  [solo ofrecen HTTP][dokploy-domains]. `sslip.io` [admite emisión ACME][sslip]
  para un host individual, pero **no se verificó** que este Traefik tenga
  resolver `letsencrypt`, HTTP-01 funcional y permita emitir para el host
  propuesto. El certificado válido sólo puede comprobarse tras habilitar
  la ruta con BasicAuth ya instalado; si no se obtiene, apagar la ruta
  inmediatamente sin enviar ninguna credencial.

[compose-domains]: https://docs.dokploy.com/docs/core/docker-compose/domains
[isolated]: https://docs.dokploy.com/docs/core/docker-compose/utilities#isolated-deployments
[dokploy-domains]: https://docs.dokploy.com/docs/core/domains
[sslip]: https://sslip.io/

## Puertas antes de crear recursos remotos

1. Designar un **custodio** que pueda recuperar las credenciales de la BD y
   de BasicAuth, y aprobar dónde quedarán almacenadas dentro de Dokploy. No
   enviarlas por chat, Git, argumentos CLI ni logs; no leer secretos de
   servicios existentes. Confirmar la rama fuente/destino para **este**
   push antes de subir el manifiesto; los permisos de lectura Git de un
   proyecto nuevo se verifican allí sin reutilizar un token de Chatwoot.
2. Crear un proyecto/entorno y Compose **nuevos**, sin dominio automático,
   con `VV_STAGING_PUBLIC=false`. Variables exclusivas generadas al
   provisionar: `VV_STAGING_DB_NAME`, `VV_STAGING_DB_USER`,
   `VV_STAGING_DB_PASSWORD` (URL-safe), `VV_STAGING_HOST`,
   `VV_STAGING_ORIGIN`, `VV_STAGING_BASIC_AUTH_USER` y
   `VV_STAGING_BASIC_AUTH_HASH`; no configurar `CHATWOOT_*`. La contraseña
   *en claro* de BasicAuth queda únicamente bajo custodia del responsable.
   No registrar hashes o valores en este documento.
3. Revisar «Preview Compose» y el despliegue **sin router**: tres servicios
   propios, volumen de Postgres exclusivo, ninguna publicación de puerto,
   red propia y ningún router para `api`/`db`; ninguna conexión al stack de
   Chatwoot. Si Dokploy modifica estos supuestos, detenerse y revisar
   manifiesto y pruebas **antes** de dar acceso. Confirmar que la imagen API
   construida contiene seis migraciones y no las aplica al arrancar.
4. Ejecutar migraciones manualmente sobre la BD staging recién creada;
   comprobar seis migraciones, salud interna `/health` y `/ready`.
   Respaldar y **ensayar restauración** en otra base privada aislada,
   sin revertir migraciones ni tocar `vv_test`, FACE o Chatwoot. Acordar
   ubicación, retención y custodia del respaldo antes de abrir acceso.
5. Sólo entonces activar en una operación la ruta HTTPS/ACME y BasicAuth.
   Verificar certificado CA con `curl` **sin `-k`**; si falla, desactivar
   inmediatamente y no probar credenciales. Con TLS válido, comprobar
   `401` sin BasicAuth en `/` **y** `/api/health`, redirección HTTP→HTTPS
   sin contenido, y salud autenticada `/api/health` y `/api/ready`. No
   aceptar exposición directa de API/Postgres. El origen de API debe
   coincidir con `https://vv-staging-200-58-102-223.sslip.io`.
6. Probar rutas anónimas/ACL con datos ficticios. Un primer SUPERADMIN
   requiere autorización separada y bootstrap por stdin privado; **no
   crear cuentas reales ni pasar claves por chat**. Registrar sólo ID de
   despliegue propio, resultados de pruebas y responsable; no números de
   estudiantes, secretos ni tokens.

Si no se acredita acceso Git, custodia, aislamiento, restauración,
certificado CA válido o barrera para web y `/api/*`, **mantener staging sin
exposición**. Para sustituir `sslip.io` por un dominio institucional hay que
pedir su autorización explícita. Rollback de exposición: deshabilitar el
router propio; rollback de código: volver al commit conocido sin borrar el
volumen ni revertir migraciones con datos. El staging no elimina las puertas
de producción documentadas en `infra/dokploy/README.md`.
