# Arranque local — fase 1

Requiere Node 20, npm 11, Docker con PostgreSQL 16 y una base **exclusiva**. No usar la base de FACE ni la de Chatwoot. Nunca registrar información real de estudiantes en esta instancia.

```sh
docker run --name vv-local-pg -e POSTGRES_USER=vv_local -e POSTGRES_PASSWORD=clave_local_temporal -e POSTGRES_DB=vv_local -p 127.0.0.1:5545:5432 -d postgres:16-alpine
npm ci
export NODE_ENV=development
export DATABASE_URL=postgresql://vv_local:clave_local_temporal@127.0.0.1:5545/vv_local
export APP_ORIGIN=http://localhost:4200
npm run build -w apps/api
npm run migration:run -w apps/api
```

La migración es **manual** y debe completarse antes del servidor. La semilla `NODE_ENV=development DATABASE_URL=... npx tsx database/seeds/dev-seed.ts` crea roles y un área ficticia, nunca usuarios; se niega a ejecutar fuera de localhost/development. Para crear el primer administrador de esta base, seguir [operación administrativa](../operations/admin.md) y luego:

```sh
npm start -w apps/api
# En otra terminal:
npm start -w apps/web -- --host localhost
```

Verificar `http://127.0.0.1:3000/health` (liveness), `/ready` (migración y DB), `http://localhost:4200/login`; desde el navegador `/api/v1` pasa por proxy Angular en desarrollo. `EXPOSE_DOCS=true` habilita `/api/docs` **solo fuera de producción**. Nunca habilitar el servidor de desarrollo Angular en Internet.

El cookie de sesión tiene `Secure` únicamente cuando `NODE_ENV=production`, por lo que desarrollo usa HTTP en loopback. En producción se requiere HTTPS real; `APP_ORIGIN` es el origen del navegador, no el dominio interno de la API.
