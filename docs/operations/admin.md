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
perfil solo tras autorización. No hay restablecimiento de contraseña.
[Matriz de permisos](../architecture/authorization.md).

En desarrollo local, SUPERADMIN y ADMIN_FACE también gestionan equipos
desde `/administracion/equipos` y categorías desde
`/administracion/categorias`. Cada equipo pertenece a un área estable;
un integrante activo debe pertenecer a ella. Al quitarle esa área al
usuario, se retira su membresía de los equipos afectados. La
desactivación conserva el equipo/categoría en el historial. El área y
la prioridad de la categoría son sólo sugerencias, no asignaciones
automáticas. No cargar IDs de Chatwoot ni seed de categorías reales: se
necesita validación institucional antes de usarlas en producción.

## Solicitudes locales — fase 3

Desde `/solicitudes`, SUPERADMIN y ADMIN_FACE pueden ver la bandeja global,
crear una solicitud en un área activa, abrir detalle e historial, asignar o
reasignar a un OPERADOR activo miembro del área, cambiar prioridad, registrar
notas, resolver, cerrar, reabrir y derivar a otra área activa. El responsable
dispone de esas acciones sólo para solicitudes de su área activa. Al derivar,
la solicitud pasa a `DERIVADA`, pierde operador asignado y la antigua área
deja de poder ver el detalle. La UI solicita confirmación para cerrar,
reabrir y derivar; una versión obsoleta produce 409 y requiere recargar,
no reintentar automáticamente con la versión nueva.

El número se asigna **en el servidor** al crear, con formato
`VV-AAAA-000001` y año civil de Tucumán; no se modifica ni se reutiliza.
Contacto opcional sin DNI/teléfono y descripción se ven sólo en detalle
autorizado; notas, motivos y resultado sólo en el historial restringido.
Auditoría técnica registra IDs y acción, no textos. Fechas se guardan en
UTC y se presentan en la hora de Tucumán. No cargar datos reales ni
interpretar el flujo como validación institucional: estados, cierre,
reapertura, contacto y retención deben ratificarse antes del piloto.
No existe sincronización de estado con Chatwoot, adjuntos ni cierre automático.

## Referencias Chatwoot — fase 4, únicamente desarrollo local

El detalle de solicitud puede mostrar referencias a conversaciones externas, identificadas por **cuenta y número visible**; la lista es local y no incluye mensajes, contactos, URLs externas ni tokens. Solo admin global o responsable del área **actual** puede añadir una referencia. La API valida el número en Chatwoot antes de guardar; no interpretar el estado externo como estado de la solicitud. Si la API externa no responde, se muestra 503 y la solicitud local sigue accesible; verificar la conectividad y reintentar, sin copiar mensajes ni vincular manualmente URLs. Si la solicitud fue derivada o cambió de versión durante la verificación, el vínculo no se guarda.

Para una futura instalación, `CHATWOOT_API_BASE_URL` será un origen HTTPS institucional aprobado, `CHATWOOT_ACCOUNT_ID` la cuenta autorizada, `CHATWOOT_API_TOKEN` un token Application API de usuario autorizado, y `CHATWOOT_WEBHOOK_SECRET` otro secreto distinto. Todos van **solo en el gestor de secretos del API**, nunca en navegador/Git/logs. `CHATWOOT_ALLOWED_HOST` debe coincidir con el host HTTPS en producción; URL inválida deshabilita la integración al consultarla. Sin los cuatro valores la integración no emite solicitudes externas y no recibe webhooks; los vínculos ya guardados se siguen consultando localmente. Restringir egress/DNS al destino validado, sin redirects. **No crear tokens, configurar inboxes, registrar el webhook ni probar con datos institucionales en esta etapa**. Antes de habilitar la ruta pública: autorización institucional, HTTPS/dominio, custodia/rotación de secretos, políticas de retención de recibos, revisión de PII, rate limiting/proxy, vulnerabilidades y respaldo/restauración probados. Véanse [contrato público v4.20.1](../research/chatwoot-v4.20.1-contract.md) y [diseño](../superpowers/specs/2026-12-07-chatwoot-integration-design.md).

## Indicadores — fase 5, únicamente desarrollo local

En `/indicadores`, SUPERADMIN y ADMIN_FACE ven las áreas globales;
RESPONSABLE_AREA ve sólo sus áreas activas. Los filtros incluyen fechas
civiles de Tucumán (hasta inclusive en UI), área, categoría, canal y
operador. La interfaz convierte esas fechas a un intervalo UTC `[from,to)`
con fin excluido, máximo 366 días; por defecto cubre los últimos 30 días.
`Recibidas`/distribuciones cuentan altas del período; `Resueltas` y
`Reaperturas` son **eventos** del período, no necesariamente altas de
ese mismo período ni estados finales. Se muestran además solicitudes
distintas, duración de creación a resolución y tasa de reapertura con
denominador de cierres anteriores al límite `to`. Pendientes/en proceso,
sin asignar/asignadas y casos abiertos más antiguos son la situación
**actual** y no cambian al ajustar sólo fechas. Las cifras se atribuyen
al área responsable actual.

El botón CSV exporta exclusivamente agregados con los filtros del
reporte visible; descarga local, sin filas ni contacto/nota/título, y
registra `DATA_EXPORTED` con IDs y período. Un error de auditoría impide
entregarlo. Verificar autor/área y período antes de compartir el CSV; el
permiso de exportación **no** reemplaza una política institucional de
retención/circulación. Primera respuesta humana y casos fuera de plazo
se muestran **no disponibles**: no se registran respuestas humanas
verificables ni hay SLA/calendario ratificado; jamás presentar cero como
si fuera medición. [Definiciones y límites del API](../api/README.md#indicadores-de-gestión--fase-5-exclusivamente-local).

## FAQ interna — fase 6, solamente ensayos locales

En `/administracion/faq`, SUPERADMIN y ADMIN_FACE pueden crear categorías FAQ (distintas de las categorías de solicitud), preguntas y versiones de respuesta en **texto plano**. No se crean preguntas ni aprobadores reales por semilla. Las categorías y preguntas inactivas se retiran de la consulta operativa sin borrar el historial. La pregunta, categoría y palabras clave dejan de ser editables cuando una respuesta ya fue aprobada; para corregir el contenido de una respuesta se crea otra versión.

Para probar el ciclo con **dos cuentas ficticias activas**: una redacta la versión; otra cuenta administradora distinta la aprueba, con vigencia UTC opcional; luego se elige explícitamente la versión para publicar. Aprobar **no** publica y una versión nueva no sustituye la vigente automáticamente. Antes de publicar revisar la pregunta, el texto, la categoría, los extremos de vigencia y confirmar la operación. La fecha final es excluyente: una respuesta vencida desaparece de `/conocimiento` inmediatamente en la siguiente lectura aunque el estado administrativo siga `PUBLICADA`. Se puede despublicar sin borrar el historial ni los campos de autor/aprobador. Un 409 requiere recargar y revisar el estado; nunca reintentar a ciegas con otra versión.

La publicación de esta fase sólo existe para usuarios internos autenticados; no hay sincronización con Chatwoot, acceso público, IA ni fuentes documentales. Los nombres de cuentas y la aprobación en ensayos locales **no** son autorización institucional. Antes de usar el módulo con datos reales FACE debe designar responsables/aprobadores, aprobar contenidos y canales, definir vigencia y retención, y resolver los bloqueos de infraestructura/seguridad. [Contrato FAQ](../api/README.md#faq--fase-6-exclusivamente-local).
