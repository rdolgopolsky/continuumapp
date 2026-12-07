import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type {
  EnvironmentBlocker,
  EnvironmentSnapshot,
  OllamaModelCapability,
  PortCheck,
  TestRegistrySnapshot,
} from '../shared/types';
import { flattenRegistryTests } from './registry';

const execFileAsync = promisify(execFile);
declare const CONTINUUM_TEST_CENTER_BUILD_ID: string;
export const testCenterBuildId = typeof CONTINUUM_TEST_CENTER_BUILD_ID === 'string'
  ? CONTINUUM_TEST_CENTER_BUILD_ID : 'source';

async function safeExec(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs = 5000
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const result = await execFileAsync(command, args, {
      cwd,
      timeout: timeoutMs,
      windowsHide: true,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
    return {
      ok: true,
      stdout: result.stdout.trim(),
      stderr: result.stderr.trim(),
    };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string };
    return {
      ok: false,
      stdout: (err.stdout ?? '').trim(),
      stderr: (err.stderr ?? '').trim(),
    };
  }
}

export async function fingerprintSources(rootDir: string): Promise<string> {
  const result = await safeExec('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
    'src', 'shared', 'tests', 'tools/test-center', 'tools/ui-prototype', 'scripts', 'skills', 'package.json', 'package-lock.json', 'tsconfig.json',
    'playwright.config.*', 'vitest.config.*', 'vite.config.*', 'index.html'], rootDir);
  if (!result.ok) return 'unavailable';
  const hash = createHash('sha256');
  for (const file of [...new Set(result.stdout.split('\0').filter(Boolean))].sort()) {
    hash.update(JSON.stringify(file) + '\0');
    const path = join(rootDir, file);
    try {
      const stat = lstatSync(path);
      if (stat.isFile()) hash.update(createHash('sha256').update(readFileSync(path)).digest());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return 'unavailable';
    }
    hash.update('\0');
  }
  return 'sha256:' + hash.digest('hex');
}

export async function readModelCapabilities(model: string): Promise<string[] | null> {
  const info = await readModelInfo(model);
  return info ? info.capabilities : null;
}

export async function readModelInfo(
  model: string,
): Promise<{ capabilities: string[]; contextLength: number | null; digest: string | null } | null> {
  const [showData, tags] = await Promise.all([
    fetchJson<{
      capabilities?: string[];
      model_info?: Record<string, unknown>;
    }>('http://127.0.0.1:11434/api/show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    }, 2500),
    readOllamaTags(11434),
  ]);
  if (!showData) return null;
  let contextLength: number | null = null;
  if (showData.model_info) {
    for (const [k, v] of Object.entries(showData.model_info)) {
      if (k.endsWith('.context_length') && typeof v === 'number') {
        contextLength = v;
        break;
      }
    }
  }
  const tagged = tags?.find(m => m.name === model || m.name === model + ':latest');
  return {
    capabilities: Array.isArray(showData.capabilities) ? showData.capabilities : [],
    contextLength,
    digest: typeof tagged?.digest === 'string' ? tagged.digest : null,
  };
}

export async function readOllamaTags(port: 11434 | 11735) {
  const data = await fetchJson<{ models?: Array<{ name?: string; size?: number; digest?: string }> }>(
    'http://127.0.0.1:' + port + '/api/tags'
  );
  return Array.isArray(data?.models) ? data.models : null;
}

export function hasOllamaModel(names: string[], model: string) {
  return names.some(name => name === model || name === model + ':latest');
}

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 2000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, redirect: 'error', signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkPortInUse(port: number): Promise<boolean> {
  return new Promise((resolvePort) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const done = (inUse: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolvePort(inUse);
    };
    socket.setTimeout(350);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

export function findPlaywrightChromium(rootDir: string): { available: boolean; path: string | null } {
  const localCache = resolve(rootDir, '.cache/playwright');
  const userCache = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'ms-playwright')
    : null;
  const configured = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const cache = configured === '0' ? resolve(rootDir, 'node_modules/playwright-core/.local-browsers')
    : configured ? resolve(rootDir, configured) : existsSync(localCache) ? localCache : userCache;
  if (!cache || !existsSync(cache)) return { available: false, path: null };
  try {
    const manifest = JSON.parse(readFileSync(resolve(rootDir, 'node_modules/playwright-core/browsers.json'), 'utf8')) as {
      browsers: Array<{ name: string; revision: string }>;
    };
    const expected = manifest.browsers.filter(spec => spec.name === 'chromium' || spec.name === 'chromium-headless-shell');
    const available = expected.length === 2 && expected.every(spec => {
      const folder = join(cache, spec.name.replace(/-/gu, '_') + '-' + spec.revision);
      const binary = spec.name === 'chromium' ? 'chrome.exe' : 'chrome-headless-shell.exe';
      return existsSync(folder) && readdirSync(folder, { withFileTypes: true }).some(item =>
        item.isDirectory() && existsSync(join(folder, item.name, binary)));
    });
    return { available, path: available ? cache : null };
  } catch {
    return { available: false, path: null };
  }
}

function detectContinuumDbLock(rootDir: string): boolean {
  const wal = resolve(rootDir, 'continuum-local/continuum.sqlite-wal');
  const shm = resolve(rootDir, 'continuum-local/continuum.sqlite-shm');
  return existsSync(wal) || existsSync(shm);
}

export async function inspectEnvironment(
  rootDir: string,
  selectedModel: string,
  registry?: TestRegistrySnapshot
): Promise<EnvironmentSnapshot> {
  const configuredPort = Number(process.env.CONTINUUM_TEST_CENTER_PORT);
  const testCenterPort = Number.isInteger(configuredPort) && configuredPort >= 1 && configuredPort <= 65535 ? configuredPort : 32149;
  const [
    npmRes,
    gitBranchRes,
    gitHeadRes,
    gitStatusRes,
    ollamaVersionData,
    ollamaTagsData,
    embedVersionData,
    ports,
    codeFingerprint,
  ] = await Promise.all([
    process.platform === 'win32'
      ? safeExec('cmd.exe', ['/c', 'npm.cmd', '--version'], rootDir)
      : safeExec('npm', ['--version'], rootDir),
    safeExec('git', ['rev-parse', '--abbrev-ref', 'HEAD'], rootDir),
    safeExec('git', ['rev-parse', '--short', 'HEAD'], rootDir),
    safeExec('git', ['status', '--porcelain'], rootDir),
    fetchJson<{ version?: string }>('http://127.0.0.1:11434/api/version'),
    fetchJson<{ models?: Array<{ name?: string; size?: number; digest?: string }> }>('http://127.0.0.1:11434/api/tags'),
    fetchJson<{ version?: string }>('http://127.0.0.1:11735/api/version'),
    Promise.all<PortCheck>([
      checkPortInUse(11434).then((inUse) => ({ port: 11434, label: 'Ollama API', inUse })),
      checkPortInUse(11735).then((inUse) => ({ port: 11735, label: 'Embeddings Server', inUse })),
      checkPortInUse(32147).then((inUse) => ({ port: 32147, label: 'Continuum Web', inUse })),
      checkPortInUse(testCenterPort).then((inUse) => ({ port: testCenterPort, label: 'Test Center', inUse })),
    ]),
    fingerprintSources(rootDir),
  ]);

  const ollamaOnline = Boolean(ollamaVersionData?.version);
  const ollamaModels = (ollamaTagsData?.models ?? [])
    .map((m) => m.name)
    .filter((name): name is string => typeof name === 'string' && name.length > 0);

  let selectedModelInfo: OllamaModelCapability | null = null;
  if (ollamaOnline && selectedModel) {
    const showData = await fetchJson<{
      capabilities?: string[];
      details?: { family?: string; parameter_size?: string; quantization_level?: string };
      model_info?: Record<string, unknown>;
    }>(
      'http://127.0.0.1:11434/api/show',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: selectedModel }),
      },
      2500
    );
    const tagged = ollamaTagsData?.models?.find((m) => m.name === selectedModel);
    if (showData) {
      let contextLength: number | null = null;
      if (showData.model_info) {
        for (const [k, v] of Object.entries(showData.model_info)) {
          if (k.endsWith('.context_length') && typeof v === 'number') {
            contextLength = v;
            break;
          }
        }
      }
      selectedModelInfo = {
        name: selectedModel,
        sizeBytes: typeof tagged?.size === 'number' ? tagged.size : null,
        digest: typeof tagged?.digest === 'string' ? tagged.digest : null,
        family: showData.details?.family ?? null,
        parameterSize: showData.details?.parameter_size ?? null,
        quantization: showData.details?.quantization_level ?? null,
        capabilities: Array.isArray(showData.capabilities) ? showData.capabilities : [],
        contextLength,
      };
    }
  }

  const electronBin = resolve(rootDir, 'node_modules/electron/dist/electron.exe');
  const electronAvailable = existsSync(electronBin);
  const chromium = findPlaywrightChromium(rootDir);
  const nodeModulesPresent = existsSync(resolve(rootDir, 'node_modules'));
  const distBuilt =
    existsSync(resolve(rootDir, 'dist/main.cjs')) &&
    existsSync(resolve(rootDir, 'dist/renderer/index.html'));

  const gitChangedFiles = gitStatusRes.stdout
    ? gitStatusRes.stdout.split(/\r?\n/u).filter((line) => line.trim().length > 0)
    : [];
  const gitBranch = gitBranchRes.ok ? gitBranchRes.stdout : null;
  const gitHead = gitHeadRes.ok ? gitHeadRes.stdout : null;
  const gitDirty = gitChangedFiles.length > 0;

  const blockers: EnvironmentBlocker[] = [];
  const allTests = registry ? Array.from(flattenRegistryTests(registry).values()) : [];

  if (!nodeModulesPresent) {
    blockers.push({
      code: 'missing-node-modules',
      severity: 'error',
      dependency: 'runtime',
      message: 'Каталог node_modules відсутній. Потрібне встановлення залежностей.',
      affectedCount: allTests.length,
    });
  }

  if (!ollamaOnline) {
    const affected = allTests.filter((t) => t.dependencies.includes('ollama')).length;
    blockers.push({
      code: 'ollama-offline',
      severity: 'warning',
      dependency: 'ollama',
      message: 'Локальна Ollama (127.0.0.1:11434) недоступна. Live-тести та бенчмарки буде заблоковано.',
      affectedCount: affected,
    });
  } else if (selectedModel && !hasOllamaModel(ollamaModels, selectedModel)) {
    const affected = allTests.filter((t) => t.dependencies.includes('ollama')).length;
    blockers.push({
      code: 'model-missing',
      severity: 'warning',
      dependency: 'ollama',
      message: `Обрана модель ${selectedModel} не знайдена серед встановлених моделей Ollama.`,
      affectedCount: affected,
    });
  }

  if (!chromium.available) {
    const affected = allTests.filter((t) => t.dependencies.includes('chromium')).length;
    blockers.push({
      code: 'chromium-missing',
      severity: 'warning',
      dependency: 'chromium',
      message: 'Локальний браузер Playwright Chromium (.cache/playwright) не знайдено.',
      affectedCount: affected,
    });
  }

  if (!electronAvailable) {
    const affected = allTests.filter((t) => t.dependencies.includes('electron')).length;
    blockers.push({
      code: 'electron-missing',
      severity: 'warning',
      dependency: 'electron',
      message: 'Локальний бінарник Electron відсутній у node_modules.',
      affectedCount: affected,
    });
  }

  const continuumDbLocked = detectContinuumDbLock(rootDir);
  if (continuumDbLocked) {
    blockers.push({
      code: 'continuum-db-active',
      severity: 'warning',
      dependency: 'runtime',
      message: 'Виявлено активні WAL/SHM файли робочого профілю continuum-local (тести виконуватимуться в окремому ізольованому каталозі).',
      affectedCount: 0,
    });
  }

  return {
    checkedAt: Date.now(),
    nodeVersion: process.version,
    npmVersion: npmRes.ok ? npmRes.stdout : null,
    nodeModulesPresent,
    distBuilt,
    ollamaOnline,
    ollamaVersion: ollamaVersionData?.version ?? null,
    ollamaModels,
    selectedModel,
    selectedModelInfo,
    embedServerOnline: Boolean(embedVersionData?.version),
    electronAvailable,
    electronPath: electronAvailable ? electronBin : null,
    chromiumAvailable: chromium.available,
    chromiumPath: chromium.path,
    gitBranch,
    gitHead,
    gitDirty,
    gitChangedFiles,
    codeFingerprint,
    ports,
    continuumDbLocked,
    blockers,
  };
}
