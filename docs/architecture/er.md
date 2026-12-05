# Modelo ER inicial — fase 1

```text
users (id UUID PK, email UNIQUE, password_hash, active, created_at)
 ├──< user_roles >── roles (id UUID PK, code UNIQUE)
 │                    └──< role_permissions >── permissions (id UUID PK, code UNIQUE)
 ├──< user_departments >── departments (id UUID PK, code UNIQUE, name, active)
 ├──< sessions (id UUID PK, token_hash UNIQUE, expires_at, revoked_at)
 └──< audit_logs (id UUID PK, actor_user_id NULL, action, metadata, created_at)
```

Cada `created_at` y `expires_at` es `timestamptz` UTC. La sesión almacena **solo SHA-256 del token aleatorio**; nunca contraseña ni token opaco en claro. El bootstrap escribe `BOOTSTRAP_SUPERADMIN` con actor. La membresía en área se verifica en BD en cada request; roles y permisos son independientes de la visibilidad de la interfaz.

No existen todavía tablas de solicitudes, equipos, FAQ ni conversaciones: se incorporarán en sus fases. Chatwoot permanece en una base separada; esta aplicación no accede a su base ni replica mensajes.
