# Ventanilla Virtual FACE-UNT

Panel administrativo independiente de Chatwoot para el piloto del Departamento Alumnos.

**Estado:** fases 0–4 publicadas en el repositorio privado, **sin despliegue**. La fase 4 no está configurada contra una cuenta real. La fase 5 (indicadores y CSV agregado) existe solo en desarrollo local; fases 6–7 pendientes. No usar con personas reales.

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

Los tests de integración exigen la base aislada `127.0.0.1/vv_test`. Arquitectura: [`docs/architecture/er.md`](docs/architecture/er.md), [autorización](docs/architecture/authorization.md); [rutas API](docs/api/README.md); [rollback](docs/deployment/rollback.md); [plan previo a Dokploy](infra/dokploy/README.md). Diseños de [fase 2A](docs/superpowers/specs/2026-12-05-usuarios-areas-design.md), [fase 2B](docs/superpowers/specs/2026-12-05-equipos-categorias-design.md), [fase 3](docs/superpowers/specs/2026-12-07-solicitudes-historial-design.md), [fase 4](docs/superpowers/specs/2026-12-07-chatwoot-integration-design.md) y [fase 5](docs/superpowers/specs/2026-12-07-indicadores-gestion-design.md). Fase 3: alta manual, bandeja, acciones versionadas e historial, sin adjuntos, SLA ni consulta pública. Fase 4: referencias verificadas y recibos webhook mínimos; nunca copia mensajes ni cambia estados locales automáticamente. [Contrato Chatwoot v4.20.1](docs/research/chatwoot-v4.20.1-contract.md). Fase 5 **solo local**: `/indicadores` calcula cohortes y situación actual desde datos persistidos y permite CSV agregado auditado; primera respuesta y casos fuera de plazo se muestran «no disponible» hasta tener evidencia/SLA. Número `VV-AAAA-000001` atómico por año civil de Tucumán; fechas UTC mostradas en hora local. Estados, contacto, autorizaciones de cierre/reapertura, retención y fórmulas de indicadores son supuestos locales pendientes de ratificación institucional. **No recomendar producción** sin resolver provisión institucional de credenciales y responsables (incluido gate de alta en API), rate limit compartido para múltiples instancias, dependencias vulnerables, dominio/HTTPS, backup/restore y reglas de privacidad/cierre; tampoco activar Chatwoot sin cuenta/credenciales autorizadas, egress y política de recibos. Fases 6–7 siguen pendientes.
