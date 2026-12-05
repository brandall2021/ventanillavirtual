# Rollback — base técnica

No ejecutar contra producción sin autorización, ventana de mantenimiento y copia verificada. Retirar primero la versión nueva (mantener imagen/tag anterior) y comprobar compatibilidad con el esquema. **No** poner `migration:revert` en el comando de arranque o en un reinicio automático: la migración inicial elimina todas las tablas de esta aplicación.

Ejercicio **solo en `vv_test` local**:

```sh
export NODE_ENV=development
export DATABASE_URL=postgresql://vv_test:vv_test_local_only@127.0.0.1:5544/vv_test
export APP_ORIGIN=http://localhost:4200
npm run build -w apps/api
pg_dump "$DATABASE_URL" --format=custom --file=/tmp/vv-test-pre-rollback.dump
npm run migration:revert -w apps/api
npm run migration:run -w apps/api
```

Ese ejercicio elimina las filas; hacerlo **solo** después de verificar que la base es de pruebas y no contiene datos reales. Para recuperar datos de esa copia en la misma base de pruebas vacía, usar `pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" /tmp/vv-test-pre-rollback.dump`; verificar tablas y conteos. La ruta preferida para incidentes reales es volver a la imagen anterior sin revertir esquema cuando sea compatible, o restaurar backup completo probado en entorno aislado según política institucional.

El backup y la restauración institucional (retención, cifrado, custodio, fecha y prueba de restauración) requieren aprobación antes de desplegar.
