# Ventanilla Virtual FACE-UNT

Panel administrativo independiente de Chatwoot para el piloto del Departamento Alumnos.

**Estado:** fases 0 y 1 desarrolladas localmente; fase 2A (usuarios y áreas) desarrollada en rama local. **No hay push, despliegue ni integración autenticada con Chatwoot.** Solicitudes, equipos y categorías siguen pendientes; no usar con personas reales.

La especificación principal es [Especificación Técnica Ventanilla Virtual FACE-UNT v1.0](https://github.com/brandall2021/opencod/blob/main/Especificacion_Tecnica_Ventanilla_Virtual_FACE_UNT.pdf). Consultar [descubrimiento](docs/architecture/discovery.md) y [diseño de la base técnica](docs/superpowers/specs/2026-12-05-base-tecnica-design.md) antes de desarrollar.

El código de la aplicación, los secretos y la base de datos **no** se comparten con Chatwoot. No usar datos reales de estudiantes para desarrollo.

## Requisitos y ejecución local

Node 20, npm 11, PostgreSQL 16 **exclusivo** y navegador moderno. [Instalación local](docs/deployment/local.md): `npm ci`, `npm run build -w apps/api`, `npm run migration:run -w apps/api`, luego `npm start -w apps/api` y `npm start -w apps/web`. Entorno y secretos en `.env.example` (solo nombres y valores no operativos). Para el primer usuario con rol SUPERADMIN, consultar [bootstrap manual](docs/operations/admin.md). No usar credenciales de muestra ni la base de preinscripciones/Chatwoot.

```sh
# Contra una base de pruebas vv_test propia, NO contra producción:
export VV_TEST_DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test
npm test
npm run lint
npm run build
```

Los tests de integración exigen la base aislada `127.0.0.1/vv_test`. Arquitectura: [`docs/architecture/er.md`](docs/architecture/er.md), [autorización](docs/architecture/authorization.md); [rutas API](docs/api/README.md); [rollback](docs/deployment/rollback.md); [plan previo a Dokploy](infra/dokploy/README.md). Diseño de [fase 2A](docs/superpowers/specs/2026-12-05-usuarios-areas-design.md): perfiles, roles fijos, membresías, áreas y auditoría. **No recomendar producción** sin resolver provisión institucional de credenciales y responsables, rate limit compartido para múltiples instancias, evaluación de dependencias con vulnerabilidades moderadas, dominio/HTTPS y backup/restore. Fase 2B (equipos/categorías) y fases 3–7 siguen pendientes.
