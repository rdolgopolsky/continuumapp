import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(currentDir, '../..');
const outDir = resolve(rootDir, 'dist/test-center');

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
  external: ['electron', 'playwright', '@playwright/test', 'vitest', 'vite'],
  outdir: outDir,
  outExtension: { '.js': '.cjs' },
});

await viteBuild({
  configFile: resolve(currentDir, 'vite.config.ts'),
});
