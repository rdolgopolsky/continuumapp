import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(currentDir, '../..');
const outDir = resolve(rootDir, 'dist/test-center');
const buildId = randomUUID();

mkdirSync(outDir, { recursive: true });

await esbuild({
  entryPoints: {
    entry: resolve(currentDir, 'server/entry.ts'),
    'benchmark-worker': resolve(currentDir, 'server/benchmark-worker.ts'),
  },
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  bundle: true,
  define: { CONTINUUM_TEST_CENTER_BUILD_ID: JSON.stringify(buildId) },
  external: ['electron', 'playwright', '@playwright/test', 'vitest', 'vite', 'rolldown/parseAst'],
  outdir: outDir,
  outExtension: { '.js': '.cjs' },
});

await viteBuild({
  configFile: resolve(currentDir, 'vite.config.ts'),
});
writeFileSync(resolve(outDir, 'build-id.txt'), buildId + '\n', 'utf8');
