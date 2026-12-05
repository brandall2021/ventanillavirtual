import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts'],
    // Las pruebas de integración comparten vv_test y hacen fixtures/migraciones.
    fileParallelism: false,
  },
});
