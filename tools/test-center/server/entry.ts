import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startTestCenterServer } from './index';

const rootDir = resolve(process.env.CONTINUUM_ROOT_DIR ?? process.cwd());
const dataDir = resolve(
  process.env.CONTINUUM_TEST_CENTER_DATA_DIR ?? join(rootDir, '.cache/test-center')
);
const uiDir = resolve(join(rootDir, 'dist/test-center/ui'));
const port = Number(process.env.CONTINUUM_TEST_CENTER_PORT ?? '32149');

void startTestCenterServer({ rootDir, dataDir, uiDir, port })
  .then((handle) => {
    if (process.env.CONTINUUM_TEST_CENTER_LINK) {
      writeFileSync(process.env.CONTINUUM_TEST_CENTER_LINK, handle.url, { flag: 'wx' });
    } else {
      console.log(handle.url);
    }
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        void handle.close().finally(() => process.exit(0));
      });
    }
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  });
