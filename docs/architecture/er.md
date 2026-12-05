# Modelo ER — fases 1 y 2A

```text
users (id UUID PK, email UNIQUE, first_name NULL, last_name NULL,
       username NULL, password_hash, active, created_at)
 ├──< user_roles >── roles (id UUID PK, code UNIQUE)
 │                    └──< role_permissions >── permissions (id UUID PK, code UNIQUE)
 ├──< user_departments >── departments (id UUID PK, code UNIQUE, name,
 │                                   description NULL, display_order DEFAULT 0, active)
 ├──< sessions (id UUID PK, token_hash UNIQUE, expires_at, revoked_at)
 └──< audit_logs (id UUID PK, actor_user_id NULL, action, metadata, created_at)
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

No existen todavía tablas de solicitudes, equipos, FAQ ni conversaciones: se incorporarán en sus fases. Chatwoot permanece en una base separada; esta aplicación no accede a su base ni replica mensajes.
