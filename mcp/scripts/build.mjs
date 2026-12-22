// Bundles src/index.ts into dist/index.js. The SDK and zod stay external and
// resolve from mcp/node_modules at run time, relative to dist/index.js, so the
// server starts from any working directory. @devdigest/shared is inlined
// through the tsconfig path alias. Types are checked separately (npm run typecheck).
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
  absWorkingDir: root,
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  tsconfig: 'tsconfig.json',
  external: ['@modelcontextprotocol/sdk', '@modelcontextprotocol/sdk/*', 'zod', 'zod/*'],
  sourcemap: true,
  logLevel: 'info',
});
