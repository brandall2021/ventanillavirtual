# Rollback — fases 1 y 2

No ejecutar contra producción sin autorización, ventana de mantenimiento y copia verificada. Retirar primero la versión nueva (mantener imagen/tag anterior) y comprobar compatibilidad con el esquema. **No** poner `migration:revert` en el comando de arranque o en un reinicio automático: revertir la migración 2B elimina equipos, membresías de equipo y categorías; repetirlo revierte la 2A (columnas de perfil/áreas) y la inicial elimina todas las tablas de esta aplicación.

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

`migration:revert` revierte solo la última migración aplicada. No repetirlo hasta la inicial salvo para un ejercicio explícito en base vacía. Un rollback 2B con integrantes/categorías reales o 2A con perfiles/membresías reales podría destruir datos: **no hacerlo** sin procedimiento institucional aprobado. Para restaurar una copia en una base de ensayo vacía, usar `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" /tmp/opencode/vv-ops-verify-pre-rollback.dump` y verificar esquema/conteos. En incidentes reales preferir volver a la imagen anterior sin revertir esquema cuando sea compatible, o restaurar un backup probado en entorno aislado según política institucional.

El backup y la restauración institucional (retención, cifrado, custodio, fecha y prueba de restauración) requieren aprobación antes de desplegar.
