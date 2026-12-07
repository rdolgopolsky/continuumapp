import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(currentDir, '../..');

export default defineConfig({
  root: currentDir,
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 32170,
    strictPort: false,
    fs: {
      allow: [repoRoot],
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 32171,
    strictPort: false,
  },
  build: {
    outDir: resolve(repoRoot, 'dist/ui-prototype'),
    emptyOutDir: true,
  },
  worker: {
    format: 'es',
  },
});
