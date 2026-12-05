# Descubrimiento — Ventanilla Virtual FACE-UNT

Fecha: 2026-12-05. Fuente principal: [especificación técnica v1.0, 15 páginas](https://github.com/brandall2021/opencod/blob/main/Especificacion_Tecnica_Ventanilla_Virtual_FACE_UNT.pdf). Esta inspección fue **solo lectura**; no se tocaron servicios de producción.

## Entorno observado

- No existía `/home/brandall/desarrollo/ventanillavirtual` ni `ventanilla-virtual-face` antes de este trabajo. El repositorio público `brandall2021/opencod` contiene el PDF; `brandall2021/ventanillavirtual` devuelve «Repository not found» de forma anónima (esto no prueba que no exista un repositorio privado). No crear ni sobrescribir remotos sin instrucciones explícitas.
- Herramientas locales: Node `v20.20.2`, npm `11.16.0`, Docker `29.9.2`, Git `2.43.0`. Hay un PostgreSQL 16 local `face-test-pg` en `localhost:5433`, **pertenece al proyecto de preinscripción y no se debe reutilizar**. Se necesita base de pruebas propia/aislada.
- Dokploy FACE-UNT (`dokploy.face-unt.ar`): consulta de metadatos de contenedores, sin leer secretos ni modificar recursos. Proyecto Dokploy **`ventanillavirtual`** (`SYtai4qW6o8bfONJCaXTW`) ya tiene aplicación **Chatwoot** (`8rXwILNMrnk8ufz0LaAb3`) con contenedores `chatwoot`, `chatwoot-worker`, `postgres` y `redis` en ejecución; imagen observada `chatwoot/chatwoot:v4.20.1-ce`. La regla de Traefik observada expone un nombre temporal `ventanillavirtual-chatwoot-8911ce-200-58-102-223.sslip.io`, **no equivale a dominio institucional aprobado**. El contenedor Chatwoot utiliza `dokploy-network` y su red privada propia. No hay despliegue de la aplicación administrativa identificado en la lista de 22 contenedores.
- No se han verificado `CHATWOOT_ACCOUNT_ID`, inboxes, equipos, agentes, token API, secreto webhook, URL institucional, permisos reales ni endpoint/versiones de la API: **no inventarlos**. Tampoco se ha inspeccionado ninguna base o conversación real.

## Arquitectura y camino elegido

Crear repositorio independiente `ventanillavirtual/`: `apps/api` (NestJS/TypeScript, API `/api/v1`), `apps/web` (Angular/Material), `database` (migraciones y semillas ficticias), `docs` e `infra` (guías/artefactos de Dokploy sin valores de producción). PostgreSQL exclusivo de Ventanilla Virtual; UUID propios y referencias externas de Chatwoot separadas. El operador responderá en Chatwoot; el panel gestionará solicitudes, responsables, indicadores y FAQ, **sin bandeja de chat ni réplica de mensajes**.

Opciones consideradas:
1. **Aplicación independiente + API y webhooks (elegida):** cumple separación institucional, se puede operar localmente sin Chatwoot; la integración se habilita al conocer credenciales y contrato reales.
2. Personalizar Chatwoot o consultar su base: descartado por el contrato de la especificación, el acoplamiento y el riesgo operacional.
3. Construir primero toda la integración y después los permisos: descartado; no hay parámetros confirmados y expondría datos sin autorización centralizada.

Fases verticales propuestas, conforme al PDF: 1) base técnica/login/RBAC/layout/CI; 2) usuarios y organización; 3) solicitudes/historial; 4) integración Chatwoot; 5) indicadores; 6) FAQ; 7) piloto institucional. Cada fase debe incluir persistencia, migración, pruebas de autorización y documentación; **no se declarará completa por pantallas estáticas**. Fase 0 no requiere cambios de producción. La autorización del usuario para «avanzar sin pedir confirmación» permite continuar el desarrollo local, **no** autoriza push, deploy, acceso a datos reales ni cambios destructivos.

## Riesgos y decisiones institucionales pendientes

- Antes de integración real: dominio Chatwoot definitivo, `CHATWOOT_BASE_URL`, `CHATWOOT_ACCOUNT_ID`, `CHATWOOT_API_TOKEN` con permisos mínimos, secreto/verificación de webhooks, inboxes, agentes y equipos; confirmar API del servidor instalado.
- Antes de producción: dominio del panel, responsable de SUPERADMIN, administradores, listado final de áreas/categorías, reglas de cierre y reapertura, minimización de DNI/datos de contacto, retención, calendario y SLA, recuperación de cuenta por correo, backups y prueba de restauración, aceptación del Departamento Alumnos.
- No crear superusuario con contraseña de muestra en producción; se preparará un bootstrap manual mediante entorno seguro. La semilla de desarrollo será inequívocamente ficticia y deshabilitada en producción.
- MinIO/adjuntos, n8n e IA/RAG quedan fuera de fase 1. No hay SLA sin definición institucional. La lista de categorías del PDF es **propuesta**, no validación institucional.

## Criterios de salida y verificación

- Fase 0: informe, arquitectura inicial, riesgos y plan por fases disponibles aquí; entorno externo inspeccionado solo en lectura. La especificación pide «plan aprobado», pero el usuario pidió explícitamente avanzar sin confirmaciones intermedias: se registra esta excepción sin presentarla como aprobación institucional.
- Fase 1: migración reproducible en PostgreSQL aislado, login/logout real, permisos en backend, layout Angular funcional, pruebas de autorización/acceso denegado, build/lint/tests y documentación de instalación/operación. Sin credenciales institucionales ni despliegue todavía.
