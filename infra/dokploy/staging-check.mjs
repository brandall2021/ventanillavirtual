import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const compose = fileURLToPath(new URL('./staging.compose.yml', import.meta.url));
const source = readFileSync(compose, 'utf8');

const env = {
  ...process.env,
  VV_STAGING_PUBLIC: 'false',
  VV_STAGING_DB_NAME: 'vv_staging_example',
  VV_STAGING_DB_USER: 'vv_example',
  VV_STAGING_DB_PASSWORD: 'dummy-local-only',
  VV_STAGING_ORIGIN: 'https://vvirtual.face-unt.ar',
  VV_STAGING_HOST: 'vvirtual.face-unt.ar',
  VV_STAGING_BASIC_AUTH_USER: 'example',
  VV_STAGING_BASIC_AUTH_HASH: '$2y$12$dummy-local-hash-not-a-real-password',
};
const json = execFileSync('docker', ['compose', '-f', compose, 'config', '--format', 'json'], {
  env, cwd: resolve(compose, '../../..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
});
const config = JSON.parse(json);
assert.deepEqual(Object.keys(config.services).sort(), ['api', 'db', 'web']);
assert.match(config.services.db.image, /^postgres:16/);
assert.ok(config.services.db.volumes.some((volume) => volume.target === '/var/lib/postgresql/data' && volume.type === 'volume'));
assert.match(config.services.api.build.dockerfile, /infra\/docker\/api\.Dockerfile$/);
assert.match(config.services.web.build.dockerfile, /infra\/docker\/web\.Dockerfile$/);
for (const service of Object.values(config.services)) {
  assert.equal(service.ports, undefined);
}
assert.deepEqual(Object.keys(config.services.db.networks), ['private']);
assert.deepEqual(Object.keys(config.services.api.networks).sort(), ['egress', 'private']);
assert.deepEqual(config.services.api.networks.private.aliases, ['vv-staging-api']);
for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_ALLOWED_DOMAIN', 'GOOGLE_REDIRECT_URI']) {
  assert.ok(key in config.services.api.environment, `falta ${key} en api.environment`);
}
for (const key of ['CHATWOOT_API_BASE_URL', 'CHATWOOT_ALLOWED_HOST', 'CHATWOOT_ACCOUNT_ID', 'CHATWOOT_API_TOKEN', 'CHATWOOT_WEBHOOK_SECRET']) {
  assert.ok(key in config.services.api.environment, `falta ${key} en api.environment`);
}
assert.deepEqual(Object.keys(config.services.web.networks).sort(), ['dokploy-network', 'private']);
assert.equal(config.networks.private.internal, true);
assert.equal(config.networks.egress.internal, undefined);
assert.equal(config.networks['dokploy-network'].external, true);
assert.equal(config.services.web.labels['traefik.docker.network'], 'dokploy-network');

// nginx debe usar el alias único, conservar /api/v1 y quitar /api solo para salud.
const nginx = readFileSync(fileURLToPath(new URL('../docker/web.nginx.conf', import.meta.url)), 'utf8');
assert.match(nginx, /location \/api\/v1\/ \{\s*proxy_pass http:\/\/vv-staging-api:3000;/);
assert.match(nginx, /location \/api\/ \{\s*proxy_pass http:\/\/vv-staging-api:3000\/;/);
assert.doesNotMatch(nginx, /proxy_pass http:\/\/api:3000/);
assert.equal(config.services.db.labels, undefined);
assert.equal(config.services.api.labels, undefined);
assert.equal(config.services.web.labels['traefik.enable'], 'false');
assert.equal(config.services.web.labels['traefik.http.routers.vv-staging-secure.entrypoints'], 'websecure');
assert.equal(config.services.web.labels['traefik.http.routers.vv-staging-secure.tls.certresolver'], 'letsencrypt');
assert.equal(config.services.web.labels['traefik.http.routers.vv-staging-secure.middlewares'], undefined);
assert.equal(config.services.web.labels['traefik.http.middlewares.vv-staging-auth.basicauth.users'], undefined);
assert.equal(config.services.web.labels['traefik.http.middlewares.vv-staging-https-only.redirectscheme.scheme'], 'https');
assert.equal(config.services.api.environment.EXPOSE_DOCS, 'false');
assert.equal(config.services.api.environment.NODE_ENV, 'production');
assert.equal(config.services.api.environment.APP_ORIGIN, env.VV_STAGING_ORIGIN);
console.log('Manifiesto de staging privado validado (sin revelar secretos).');
