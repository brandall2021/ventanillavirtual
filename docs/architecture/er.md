# Modelo ER — fases 1 a 5 (fase 5 solo local)

```text
users (id UUID PK, email UNIQUE, first_name NULL, last_name NULL,
       username NULL, password_hash, active, created_at)
 ├──< user_roles >── roles (id UUID PK, code UNIQUE)
 │                    └──< role_permissions >── permissions (id UUID PK, code UNIQUE)
  ├──< user_departments >── departments (id UUID PK, code UNIQUE, name,
  │                                   description NULL, display_order DEFAULT 0, active)
  ├──< user_teams >── teams (id UUID PK, department_id FK departments,
  │                        name, chatwoot_team_id NULL, active, created_at, updated_at)
  ├──< sessions (id UUID PK, token_hash UNIQUE, expires_at, revoked_at)
  └──< audit_logs (id UUID PK, actor_user_id NULL, action, metadata, created_at)
 categories (id UUID PK, code UNIQUE sin distinción de mayúsculas, name,
             description NULL, suggested_department_id FK departments NULL,
             default_priority, active, created_at, updated_at)
 request_counters (year integer PK, last_value bigint NOT NULL)
  requests (id UUID PK, number UNIQUE, title, description, contact_name NULL,
           contact_email NULL, channel NULL, category_id FK categories NULL,
           department_id FK departments NOT NULL, assigned_user_id FK users NULL,
           priority, status, resolution NULL, closure_reason NULL,
           closed_by FK users NULL, created_by FK users NOT NULL,
           created_at, updated_at, closed_at NULL, version >= 1)
    └──< request_history (id UUID PK, request_id FK requests, actor_user_id FK users,
                        action, from_status, to_status, from_department_id,
                        to_department_id, from_assignee_id, to_assignee_id,
                         detail NULL, created_at)
    └──< request_conversations (id UUID PK, request_id FK requests,
                                account_id + display_id FK chatwoot_conversations,
                                created_by FK users, created_at,
                                UNIQUE(request_id,account_id,display_id))
  chatwoot_conversations (account_id bigint + display_id bigint PK,
                          external_status NULL, inbox_id NULL, last_external_at NULL, updated_at)
  chatwoot_deliveries (id UUID PK, account_id bigint, delivery_key char(64),
                      event, display_id bigint, received_at, processed_at NULL,
                      UNIQUE(account_id,delivery_key))
```

Cada `created_at` y `expires_at` es `timestamptz` UTC. La sesión almacena **solo SHA-256 del token aleatorio**; nunca contraseña ni token opaco en claro. El bootstrap escribe `BOOTSTRAP_SUPERADMIN` con actor. La membresía en área se verifica en BD en cada request; roles y permisos son independientes de la visibilidad de la interfaz.

`OrganizationMigration2026120500002` añade columnas sin alterar la migración
inicial; los nombres/apellidos de cuentas existentes (incluido bootstrap)
quedan NULL hasta editar el perfil. `username` es único sin distinguir
mayúsculas cuando está presente. `display_order` es no negativo.
El rol por cuenta es único en esta fase (no se permiten múltiples roles aunque
la tabla de asociación soporte esa posibilidad). Las bajas son lógicas;
desactivar un usuario revoca sus sesiones. Las altas/cambios de área, perfil,
membresías y rol insertan auditoría en la misma transacción, solo con IDs.

`TeamsCategoriesMigration2026120500003` incorpora equipos ligados a un área, membresías de equipo y categorías con prioridad sugerida `BAJA`, `NORMAL`, `ALTA` o `URGENTE` (por defecto `NORMAL`). Un nombre de equipo es único sin distinguir mayúsculas dentro de su área; el código de categoría es único globalmente y no se modifica. Al quitar la membresía de área de un usuario, se quitan en la misma transacción sus membresías de equipos de esa área. `chatwoot_team_id` permanece NULL y no se edita todavía: equipo local no equivale a equipo/agent de Chatwoot. No se sembraron categorías ni equipos institucionales. Desactivar mantiene el registro para historial.

`RequestsHistoryMigration2026120700004` agrega solicitud, historial y contador anual; la numeración se reserva con upsert transaccional por año civil de `America/Argentina/Tucuman`, nunca con `MAX(number)+1`. Cada escritura de solicitud incrementa `version`, agrega un evento de negocio y un audit con `requestId` únicamente en la misma transacción; `detail` del historial puede contener motivos/notas y requiere autorización de área. `created_at`, `updated_at` y `closed_at` son `timestamptz` (instantes UTC, mostrados en Tucumán). No se guarda DNI ni teléfono. Cierres anteriores permanecen en historial al reabrir, aunque se vacíen los campos de cierre actuales.

`ChatwootLinksMigration2026120700005` incorpora vínculos 0..N por solicitud y N..M global entre solicitudes y conversaciones; `display_id` solo es identificador visible dentro de `account_id`, no PK interno de Chatwoot. Caché y recibos solo tienen metadatos mínimos; `delivery_key` es HMAC del ID de entrega o del cuerpo firmado, nunca payload crudo. Un webhook no crea solicitudes, no añade `request_history` ni cambia `requests.status`. No hay baja de vínculos en esta fase. La retención de recibos requiere decisión institucional. Chatwoot permanece en una base separada; esta aplicación no accede a su base ni replica mensajes, adjuntos o contactos. No existen todavía tablas de FAQ.

Fase 5 no agrega tablas ni migraciones: el dashboard lee `requests` y
`request_history` en un snapshot `REPEATABLE READ` y calcula agregados
por área **actual**, cohorte de creación y eventos fechados. El CSV usa
esos mismos agregados y persiste `DATA_EXPORTED` en `audit_logs`
antes de enviarlo. Ni `chatwoot_conversations` ni mensajes externos se
usan como fuente de primera respuesta; ésta y los plazos SLA se indican
como no disponibles hasta definir fuentes verificables y reglas FACE.
