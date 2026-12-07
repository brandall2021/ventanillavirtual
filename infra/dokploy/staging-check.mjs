import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const compose = fileURLToPath(new URL('./staging.compose.yml', import.meta.url));
const source = readFileSync(compose, 'utf8');
assert.doesNotMatch(source, /CHATWOOT_/i);

const env = {
  ...process.env,
  VV_STAGING_PUBLIC: 'false',
  VV_STAGING_DB_NAME: 'vv_staging_example',
  VV_STAGING_DB_USER: 'vv_example',
  VV_STAGING_DB_PASSWORD: 'dummy-local-only',
  VV_STAGING_ORIGIN: 'https://vv-staging-200-58-102-223.sslip.io',
  VV_STAGING_HOST: 'vv-staging-200-58-102-223.sslip.io',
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
  assert.deepEqual(Object.keys(service.networks), ['private']);
}
assert.equal(config.networks.private.internal, true);
assert.equal(config.services.db.labels, undefined);
assert.equal(config.services.api.labels, undefined);
assert.equal(config.services.web.labels['traefik.enable'], 'false');
assert.equal(config.services.web.labels['traefik.http.routers.vv-staging-secure.entrypoints'], 'websecure');
assert.equal(config.services.web.labels['traefik.http.routers.vv-staging-secure.tls.certresolver'], 'letsencrypt');
assert.equal(config.services.web.labels['traefik.http.routers.vv-staging-secure.middlewares'], 'vv-staging-auth');
// Compose escapa '$' como '$$' al serializar config para que pueda reutilizarse.
const authLabel = config.services.web.labels['traefik.http.middlewares.vv-staging-auth.basicauth.users'];
assert.match(authLabel.replaceAll('$$', '$'), /^example:\$2y\$/);
assert.equal(config.services.web.labels['traefik.http.middlewares.vv-staging-https-only.redirectscheme.scheme'], 'https');
assert.equal(config.services.api.environment.EXPOSE_DOCS, 'false');
assert.equal(config.services.api.environment.NODE_ENV, 'production');
assert.equal(config.services.api.environment.APP_ORIGIN, env.VV_STAGING_ORIGIN);
console.log('Manifiesto de staging privado validado (sin revelar secretos).');
