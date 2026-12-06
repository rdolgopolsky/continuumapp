import { execFile, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface RunPaths {
  runDir: string;
  tmpDir: string;
  dataDir: string;
  artifactsDir: string;
  logsDir: string;
  reportsDir: string;
  logFile: string;
}

export function createRunPaths(baseDataDir: string, runId: string): RunPaths {
  const runDir = resolve(baseDataDir, 'runs', runId);
  const tmpDir = join(runDir, 'tmp');
  const dataDir = join(runDir, 'data');
  const artifactsDir = join(runDir, 'artifacts');
  const logsDir = join(runDir, 'logs');
  const reportsDir = join(runDir, 'reports');
  for (const dir of [runDir, tmpDir, dataDir, artifactsDir, logsDir, reportsDir]) {
    mkdirSync(dir, { recursive: true });
  }
  return {
    runDir,
    tmpDir,
    dataDir,
    artifactsDir,
    logsDir,
    reportsDir,
    logFile: join(logsDir, 'run.log'),
  };
}

export function buildIsolatedEnv(
  rootDir: string,
  paths: RunPaths,
  options: {
    enableLiveTests: boolean;
    enableEmbedServer: boolean;
    enableWindowsBrowserTests: boolean;
    selectedModel: string;
    resourceMode?: 'fixed' | 'auto';
  }
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CONTINUUM_DATA_DIR: paths.dataDir,
    CONTINUUM_MODEL: options.selectedModel,
    CONTINUUM_RESOURCE_MODE: options.resourceMode ?? (process.env.CONTINUUM_RESOURCE_MODE === 'fixed' ? 'fixed' : 'auto'),
    TEMP: paths.tmpDir,
    TMP: paths.tmpDir,
  };
  const playwrightCache = resolve(rootDir, '.cache/playwright');
  if (existsSync(playwrightCache) && !env.PLAYWRIGHT_BROWSERS_PATH) {
    env.PLAYWRIGHT_BROWSERS_PATH = playwrightCache;
  }
  if (options.enableLiveTests) {
    env.CONTINUUM_LIVE_TESTS = '1';
  } else {
    delete env.CONTINUUM_LIVE_TESTS;
  }
  if (options.enableEmbedServer) {
    env.CONTINUUM_EMBED_SERVER = '1';
  } else {
    delete env.CONTINUUM_EMBED_SERVER;
  }
  if (options.enableWindowsBrowserTests) {
    env.CONTINUUM_WINDOWS_BROWSER_TESTS = '1';
  } else {
    delete env.CONTINUUM_WINDOWS_BROWSER_TESTS;
  }
  return env;
}

export async function terminateChildTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 5000,
      });
      return;
    } catch {
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
  }
  setTimeout(() => {
    try {
      if (!child.killed) child.kill('SIGKILL');
    } catch {
    }
  }, 1500);
}

export function cleanupRunTemp(paths: RunPaths): void {
  for (const dir of [paths.tmpDir, paths.dataDir]) {
    try {
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    } catch {
    }
  }
}
