# Rollback — fases 1 a 6 (fase 6 solo local)

No ejecutar contra producción sin autorización, ventana de mantenimiento y copia verificada. Retirar primero la versión nueva (mantener imagen/tag anterior) y comprobar compatibilidad con el esquema. **No** poner `migration:revert` en el comando de arranque o en un reinicio automático: revertir la migración FAQ 6 elimina categorías, preguntas, versiones, aprobaciones y publicaciones; si se repite revierte la 4 (vínculos, caché y recibos de Chatwoot), luego la 3 (solicitudes, historial y contadores), la 2B (equipos, integrantes y categorías de solicitud), la 2A (perfil/áreas) y la inicial (todas las tablas propias). La fase 5 no creó migración.

Ejercicio **solo en una base local vacía, dedicada (`vv_ops_verify`)**, nunca en `vv_test` con fixtures ni en bases de FACE/Chatwoot:

```sh
export NODE_ENV=development
export DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_ops_verify
export APP_ORIGIN=http://localhost:4200
npm run build -w apps/api
pg_dump "$DATABASE_URL" --format=custom --file=/tmp/opencode/vv-ops-verify-pre-rollback.dump
npm run migration:revert -w apps/api
npm run migration:run -w apps/api
```

Antes de revertir, comprobar explícitamente que **todas** las tablas de `vv_ops_verify` estén vacías (incluidas `faq_categories`, `faq_questions`, `faq_answers`, `requests`, `request_history`, `request_counters`, `request_conversations`, `chatwoot_conversations` y `chatwoot_deliveries`) y que es una base dedicada de ensayo. `migration:revert` revierte solo la última migración aplicada. No repetirlo hasta la inicial salvo para un ejercicio explícito en base vacía. La migración FAQ contiene una FK circular de pregunta a versión publicada: su `down()` elimina primero esa FK, luego las tablas FAQ; con datos la operación sería destructiva y **no debe hacerse**. Un rollback 4 **destruiría enlaces y recibos reales** (pierde idempotencia de entregas ya procesadas), por lo que está prohibido con datos; al reinstalar sin esos recibos podría procesar duplicados. Un rollback 3 destruye solicitudes e historial reales y reinicia contadores de números. Un rollback 2B con integrantes/categorías o 2A con perfiles/membresías reales también destruye datos: **no hacerlo** sin procedimiento institucional aprobado. Para restaurar una copia en una base de ensayo vacía, usar `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" /tmp/opencode/vv-ops-verify-pre-rollback.dump` y verificar esquema/conteos. En incidentes reales preferir volver a la imagen anterior sin revertir esquema cuando sea compatible, o restaurar un backup probado en entorno aislado según política institucional.

El backup y la restauración institucional (retención, cifrado, custodio, fecha y prueba de restauración) requieren aprobación antes de desplegar.
