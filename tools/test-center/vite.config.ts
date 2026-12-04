import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: resolve(currentDir, 'ui'),
  base: './',
  plugins: [react()],
  build: {
    outDir: resolve(currentDir, '../../dist/test-center/ui'),
    emptyOutDir: true,
  },
});
