# Rollback — fases 1 a 3

No ejecutar contra producción sin autorización, ventana de mantenimiento y copia verificada. Retirar primero la versión nueva (mantener imagen/tag anterior) y comprobar compatibilidad con el esquema. **No** poner `migration:revert` en el comando de arranque o en un reinicio automático: revertir la migración 3 elimina solicitudes, historial y contadores; repetirlo revierte la 2B (equipos, integrantes y categorías), luego la 2A (perfil/áreas) y finalmente la inicial (todas las tablas propias).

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

Antes de revertir, comprobar explícitamente que **todas** las tablas de `vv_ops_verify` estén vacías (incluidas `requests`, `request_history` y `request_counters`) y que es una base dedicada de ensayo. `migration:revert` revierte solo la última migración aplicada. No repetirlo hasta la inicial salvo para un ejercicio explícito en base vacía. Un rollback 3 **destruiría solicitudes e historial reales** y reiniciaría los contadores de números: está prohibido en una base con datos. Un rollback 2B con integrantes/categorías o 2A con perfiles/membresías reales también destruye datos: **no hacerlo** sin procedimiento institucional aprobado. Para restaurar una copia en una base de ensayo vacía, usar `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" /tmp/opencode/vv-ops-verify-pre-rollback.dump` y verificar esquema/conteos. En incidentes reales preferir volver a la imagen anterior sin revertir esquema cuando sea compatible, o restaurar un backup probado en entorno aislado según política institucional.

El backup y la restauración institucional (retención, cifrado, custodio, fecha y prueba de restauración) requieren aprobación antes de desplegar.
