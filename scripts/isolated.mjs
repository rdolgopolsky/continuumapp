import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';

const output = resolve('continuum-test-data', 'seed.cjs');
await build({ entryPoints: ['tests/isolated-workspace.ts'], platform: 'node', format: 'cjs', bundle: true, outfile: output });
const { default: seed } = await import(pathToFileURL(output).href);
const { profile, files } = seed.isolatedWorkspace();
console.log('Профіль', profile, '\nМатеріали', files);
const child = spawn(electron, ['.', '--user-data-dir=' + profile], {
  env: { ...process.env, CONTINUUM_DATA_DIR: profile }, stdio: 'inherit',
});
child.on('exit', code => { process.exitCode = code ?? 1; });
