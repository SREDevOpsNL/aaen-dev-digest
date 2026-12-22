import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: [
      // Contracts are single-sourced in the server's vendored shared (see tsconfig paths).
      { find: '@devdigest/shared', replacement: path.resolve(__dirname, '../server/src/vendor/shared') },
      // The shared files import `zod`; resolve it from this package so the
      // tests do not depend on server/ being installed.
      { find: /^zod$/, replacement: path.resolve(__dirname, 'node_modules/zod') },
    ],
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
