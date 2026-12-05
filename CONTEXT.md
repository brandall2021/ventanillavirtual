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
