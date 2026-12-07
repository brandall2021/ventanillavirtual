# Operador — fases 3 a 6 locales

El operador puede ingresar, consultar **Mi sesión** y cerrar sesión; en
`/solicitudes` ve la bandeja de sus áreas activas, incluidas solicitudes
sin asignar. Puede crear una solicitud manual en una de ellas y consultar
detalle e historial únicamente mientras pertenezca al área responsable
actual. En solicitudes **asignadas a él** puede agregar notas, cambiar
el estado de trabajo y resolver con resultado. No puede autoasignarse,
reasignar, cambiar prioridad, derivar, cerrar ni reabrir. La bandeja no
muestra datos de contacto, descripción ni notas; el detalle e historial
son restringidos. Si una solicitud se deriva fuera de su área, pierde
acceso a ella. Un conflicto 409 de versión requiere recargar y revisar
el estado antes de volver a actuar.

En fase 4 local el detalle puede mostrar referencias mínimas a conversaciones externas (cuenta, número visible y último estado conocido), **no** mensajes ni contactos de Chatwoot. El operador puede verlas solo mientras conserve acceso al área actual, pero no puede añadir vínculos ni enviar respuestas desde este panel. Una falla de la API externa no impide consultar solicitudes locales; el último estado externo no autoriza cerrar solicitudes. Estos permisos y estados son supuestos de desarrollo local sin validación institucional; la atención de chats continúa en Chatwoot sin modificarlo.

Si el acceso falla, verificar que el usuario esté activo y que un administrador institucional haya asignado rol y membresía en la base del panel. No compartir cookies, contraseñas ni datos de estudiantes por soporte; cerrar sesión en dispositivos compartidos.

En fase 5 los indicadores y su CSV sólo se ofrecen a administradores
y responsables de área: OPERADOR no tiene enlace ni permiso de lectura
o exportación (403 en la API). Esta limitación no afecta la bandeja
operativa ni el acceso restringido a solicitudes asignadas.

En fase 6, `/conocimiento` permite consultar con sesión únicamente preguntas FAQ internas **publicadas, aprobadas y vigentes**. Buscar por pregunta o categoría y volver a consultar si se necesita información actual: una respuesta vencida deja de aparecer. Una FAQ no decide ni resuelve un trámite ni sustituye una respuesta humana; tampoco publica textos en Chatwoot. OPERADOR no puede acceder a `/administracion/faq` ni crear, aprobar o publicar respuestas (403 en API). Estas respuestas de desarrollo local no están aprobadas institucionalmente; no usarlas para orientar estudiantes reales.
