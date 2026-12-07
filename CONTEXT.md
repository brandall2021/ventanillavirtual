# Ventanilla Virtual FACE-UNT

Sistema institucional para organizar la atención y las solicitudes de la comunidad FACE-UNT. La identidad institucional y la identidad del agente en Chatwoot no son la misma entidad.

## Language

**Usuario interno**:
Persona habilitada para administrar o atender trámites en la Ventanilla Virtual, con una cuenta institucional propia.
_Avoid_: Agente Chatwoot, alumno

**Área**:
Unidad de gestión institucional que tiene personas asignadas y puede ser responsable de una solicitud.
_Avoid_: Equipo

**Equipo**:
Grupo operativo asociado a un área para distribuir trabajo. Puede tener una correspondencia opcional con un equipo de Chatwoot.
_Avoid_: Área

**Integrante de equipo**:
Usuario interno asignado a un equipo de atención dentro de un área a la que pertenece; puede integrar varios equipos.
_Avoid_: Agente Chatwoot

**Categoría de solicitud**:
Clasificación de un trámite utilizada para organizar su recepción y enrutamiento; puede sugerir un área y una prioridad, sin asignar responsables por sí sola.
_Avoid_: Área, equipo, categoría FAQ

**Membresía de área**:
Asignación de un usuario interno a un área que delimita su ámbito de actuación.
_Avoid_: Rol

**Rol**:
Responsabilidad institucional de un usuario interno que determina las acciones permitidas; no reemplaza la membresía de área.
_Avoid_: Membresía

**Solicitud administrativa**:
Registro de un trámite o consulta que la Ventanilla Virtual gestiona hasta su cierre, con número propio y un área responsable actual. Puede existir sin conversación en Chatwoot y una conversación puede estar vinculada a varias solicitudes.
_Avoid_: Conversación de Chatwoot, mensaje

**Área responsable**:
Área que tiene a cargo la solicitud en este momento. Al derivarla cambia el área responsable sin borrar las áreas anteriores del historial.
_Avoid_: Área sugerida de categoría, equipo

**Operador asignado**:
Usuario interno encargado de atender una solicitud en el área responsable. Una solicitud puede permanecer sin operador asignado.
_Avoid_: Integrante de equipo, agente Chatwoot

**Historial de solicitud**:
Secuencia inmutable de acontecimientos del trámite, como alta, asignación, cambio de estado, nota y derivación, con actor y fecha. El historial no sustituye el estado actual.
_Avoid_: Registro de mensajes de Chatwoot, auditoría técnica

**Derivación**:
Transferencia explícita de una solicitud de su área responsable a otra, con motivo y traza de origen, destino, actor y fecha.
_Avoid_: Área sugerida de categoría

**Conversación externa**:
Conversación atendida en Chatwoot, identificada dentro de su cuenta mediante el número visible de conversación. No es una solicitud administrativa ni una copia de sus mensajes.
_Avoid_: Solicitud administrativa, historial de solicitud

**Vínculo de conversación**:
Asociación explícita entre una solicitud administrativa y una conversación externa. Una solicitud puede no tener vínculos y una conversación puede vincularse a varias solicitudes.
_Avoid_: Creación automática de solicitud, asignación de operador

**Evento de integración**:
Aviso técnico de Chatwoot recibido y verificado para actualizar información externa mínima, no para decidir el estado de una solicitud administrativa.
_Avoid_: Historial de solicitud, decisión institucional

**Indicador de gestión**:
Medida calculada a partir de solicitudes administrativas y su historial, con período, población y exclusiones explícitas. No expresa por sí sola la calidad de atención de una persona.
_Avoid_: SLA, primera respuesta sin evento registrado, cantidad de conversaciones Chatwoot

**Cohorte de período**:
Conjunto de solicitudes o acontecimientos incluidos porque su fecha correspondiente cae dentro del período consultado; la pertenencia al área se evalúa según el área responsable actual.
_Avoid_: Estado histórico del área, corte de situación reconstruido

**Categoría FAQ**:
Agrupación temática de preguntas frecuentes para consultar respuestas institucionales. No clasifica solicitudes ni sugiere áreas responsables.
_Avoid_: Categoría de solicitud, área

**Pregunta frecuente**:
Enunciado estable de una consulta recurrente, asociado a una categoría FAQ. Puede tener distintas versiones de respuesta.
_Avoid_: Solicitud administrativa, mensaje de Chatwoot

**Versión de respuesta**:
Redacción concreta de la respuesta a una pregunta frecuente, atribuida a su autor y evaluada para aprobación sin reemplazar versiones previas.
_Avoid_: Edición de respuesta ya publicada, respuesta generada por IA

**Publicación FAQ**:
Decisión explícita de hacer visible internamente una versión de respuesta aprobada y vigente para una pregunta frecuente.
_Avoid_: Aprobación, envío por Chatwoot, publicación externa
