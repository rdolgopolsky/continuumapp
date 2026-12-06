import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fingerprintSources } from './environment';
import { buildRegistryProfiles } from './profiles';
import { buildTestRegistry } from './registry';

const rootDir = resolve(process.env.CONTINUUM_ROOT_DIR ?? process.cwd());
const dataDir = resolve(
  process.env.CONTINUUM_TEST_CENTER_DATA_DIR ?? join(rootDir, '.cache/test-center')
);
const uiDir = resolve(join(rootDir, 'dist/test-center/ui'));
const port = Number(process.env.CONTINUUM_TEST_CENTER_PORT ?? '32149');

async function main(): Promise<void> {
  if (process.argv.includes('--fingerprint')) {
    const fingerprint = await fingerprintSources(rootDir);
    console.log(fingerprint);
    if (fingerprint === 'unavailable') process.exitCode = 1;
    return;
  }
  if (process.argv.includes('--registry')) {
    const registry = buildTestRegistry(rootDir);
    const profiles = buildRegistryProfiles(rootDir, registry);
    console.log(JSON.stringify({ totalFiles: registry.totalFiles, totalTests: registry.totalTests, issues: registry.issues,
      categories: registry.categories.map(({ id, totalTests }) => ({ id, totalTests })),
      profiles: profiles.map(({ id, itemIds }) => ({ id, itemCount: itemIds.length })),
    }, null, 2));
    if (registry.issues.some(({ code }) => code !== 'uncategorized' && code !== 'dynamic-group')) process.exitCode = 1;
    return;
  }
  const { startTestCenterServer } = await import('./index');
  const launcherFile = process.env.CONTINUUM_TEST_CENTER_LAUNCHER_FILE;
  const launcherToken = launcherFile ? randomBytes(32).toString('hex') : undefined;
  const handle = await startTestCenterServer({ rootDir, dataDir, uiDir, port, launcherToken });
  if (launcherFile && launcherToken) {
    const pending = launcherFile + '.' + process.pid + '.tmp';
    try {
      writeFileSync(pending, launcherToken, { flag: 'wx', mode: 0o600 });
      renameSync(pending, launcherFile);
    } catch (error) {
      rmSync(pending, { force: true });
      await handle.close();
      throw error;
    }
    process.once('exit', () => {
      try {
        if (readFileSync(launcherFile, 'utf8') === launcherToken) rmSync(launcherFile, { force: true });
      } catch {
      }
    });
  }
  try {
    if (process.env.CONTINUUM_TEST_CENTER_LINK) {
      writeFileSync(process.env.CONTINUUM_TEST_CENTER_LINK, handle.url, { flag: 'wx' });
    } else {
      console.log(handle.url);
    }
  } catch (error) {
    await handle.close();
    throw error;
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void handle.close().finally(() => process.exit(0));
    });
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
