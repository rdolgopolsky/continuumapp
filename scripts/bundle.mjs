import { build } from 'esbuild';

await build({
  entryPoints: { main: 'src/main/main.ts', preload: 'src/preload.ts', web:'src/main/web.ts' },
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  bundle: true,
  external: ['electron', 'playwright', 'node-pty'],
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
});

