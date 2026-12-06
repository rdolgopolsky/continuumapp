import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { RunPreflight, RunRecord, TestCaseItem } from '../shared/types';
import { buildBuiltInProfiles } from '../server/profiles';
import { terminateChildTree } from '../server/isolation';
import { buildTestRegistry, flattenRegistryTests } from '../server/registry';
import { TestCenterStore } from '../server/storage';
import { startTestCenterServer, type TestCenterServerHandle } from '../server/index';

const ROOT_DIR = resolve(__dirname, '../../..');
const FIXTURE_SAMPLE = 'tools/test-center/fixtures/sample.test.ts';
const FIXTURE_SLOW = 'tools/test-center/fixtures/slow.test.ts';

const FIXTURE_ITEMS: TestCaseItem[] = [
  {
    id: 'fixture:pass',
    fileId: 'fixture:sample',
    categoryId: 'unit-tests',
    title: 'fixture passing test',
    kind: 'vitest',
    filePath: FIXTURE_SAMPLE,
    testName: 'fixture passing test',
    dependencies: [],
    envFlags: [],
    estimatedTimeoutMs: 30_000,
    heavyOllama: false,
  },
  {
    id: 'fixture:fail',
    fileId: 'fixture:sample',
    categoryId: 'unit-tests',
    title: 'fixture failing test',
    kind: 'vitest',
    filePath: FIXTURE_SAMPLE,
    testName: 'fixture failing test',
    dependencies: [],
    envFlags: [],
    estimatedTimeoutMs: 30_000,
    heavyOllama: false,
  },
  {
    id: 'fixture:skip',
    fileId: 'fixture:sample',
    categoryId: 'unit-tests',
    title: 'fixture skipped test',
    kind: 'vitest',
    filePath: FIXTURE_SAMPLE,
    testName: 'fixture skipped test',
    dependencies: [],
    envFlags: [],
    estimatedTimeoutMs: 30_000,
    heavyOllama: false,
  },
  {
    id: 'fixture:slow',
    fileId: 'fixture:slow',
    categoryId: 'unit-tests',
    title: 'fixture slow test',
    kind: 'vitest',
    filePath: FIXTURE_SLOW,
    testName: 'fixture slow test',
    dependencies: [],
    envFlags: [],
    estimatedTimeoutMs: 30_000,
    heavyOllama: false,
  },
  {
    id: 'fixture:ollama-dep',
    fileId: 'fixture:sample',
    categoryId: 'agent-execution',
    title: 'fixture ollama blocked test',
    kind: 'vitest',
    filePath: FIXTURE_SAMPLE,
    testName: 'fixture passing test',
    dependencies: ['ollama'],
    envFlags: ['CONTINUUM_LIVE_TESTS'],
    estimatedTimeoutMs: 30_000,
    heavyOllama: true,
  },
];

async function waitForRunCompletion(
  fetchApi: <T>(path: string, body?: unknown) => Promise<T>,
  runId: string,
  timeoutMs = 30_000
): Promise<RunRecord> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const run = await fetchApi<RunRecord>('/api/runs/get', { runId });
    if (run.status !== 'running' && run.status !== 'queued') {
      return run;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Таймаут очікування завершення запуску ${runId}`);
}

describe('Continuum Test Center', () => {
  const tempDirs: string[] = [];
  const servers: TestCenterServerHandle[] = [];

  const createTempDataDir = () => {
    const base = resolve(ROOT_DIR, '.cache/test-center-vitest');
    mkdirSync(base, { recursive: true });
    const dir = mkdtempSync(join(base, 'tc-'));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop();
      if (srv) await srv.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
      }
    }
  });

  test('виявляє реальні тести Continuum і формує профілі', () => {
    const registry = buildTestRegistry(ROOT_DIR);
    expect(registry.totalTests).toBeGreaterThan(50);

    for (const id of ['git', 'execution-continuity', 'context-budget', 'memory']) {
      expect(registry.categories.find((category) => category.id === id)?.totalTests).toBeGreaterThan(0);
    }

    const benchCat = registry.categories.find((c) => c.id === 'practical-benchmarks');
    expect(benchCat?.files.some((f) => f.id === 'benchmark:block-puzzle')).toBe(true);

    const profiles = buildBuiltInProfiles(registry);
    expect(profiles).toHaveLength(8);
    expect(profiles.find((p) => p.id === 'quick-check')?.itemIds.length).toBeGreaterThan(0);
  });

  test.skipIf(process.platform !== 'win32')('ярлик обходить порт зі старим runner і відкриває актуальну збірку в окремому профілі', async () => {
    const dataDir = createTempDataDir();
    const oldRunner = createServer((_request, response) => {
      response.setHeader('X-Continuum-Test-Center-Build', 'previous-runner');
      response.end('<title>Continuum Test Center</title>');
    });
    oldRunner.listen(0, '127.0.0.1');
    await once(oldRunner, 'listening');
    const address = oldRunner.address();
    if (!address || typeof address === 'string') throw new Error('Фікстура не отримала локальний порт.');
    const launcher = spawn('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolve(ROOT_DIR, 'tools/test-center/start-test-center.ps1'),
      '-Port', String(address.port), '-NoBrowser',
    ], {
      cwd: ROOT_DIR, env: { ...process.env, CONTINUUM_TEST_CENTER_DATA_DIR: dataDir }, windowsHide: true,
    });
    let output = '';
    launcher.stdout.on('data', chunk => { output = (output + String(chunk)).slice(-4096); });
    try {
      const matchUrl = () => /http:\/\/127\.0\.0\.1:\d+\/#([a-f0-9]{64})/u.exec(output)?.[0];
      await expect.poll(() => Boolean(matchUrl()), { timeout: 25_000 }).toBe(true);
      const target = new URL(matchUrl()!);
      const port = Number(target.port);
      expect(port).toBeGreaterThan(address.port);
      expect(port).toBeLessThanOrEqual(address.port + 15);
      expect(existsSync(join(dataDir, 'ports', target.port, 'history.sqlite'))).toBe(true);
      const response = await fetch(target.origin);
      expect(response.headers.get('X-Continuum-Test-Center-Build')).toBe(readFileSync(resolve(ROOT_DIR, 'dist/test-center/build-id.txt'), 'utf8').trim());
      expect((await fetch('http://127.0.0.1:' + address.port)).headers.get('X-Continuum-Test-Center-Build')).toBe('previous-runner');
    } finally {
      await terminateChildTree(launcher);
      oldRunner.closeAllConnections();
      await new Promise<void>(resolveClose => oldRunner.close(() => resolveClose()));
    }
  }, 35_000);

  test('захищає локальний API, блокує довільні команди, traversal і повтор ключа', async () => {
    const launcherToken = 'local-launcher-fixture';
    const dataDir = createTempDataDir();
    const srv = await startTestCenterServer({
      rootDir: ROOT_DIR,
      dataDir,
      uiDir: resolve(ROOT_DIR, 'dist/test-center/ui'),
      port: 0,
      extraItems: FIXTURE_ITEMS,
      launcherToken,
    });
    servers.push(srv);

    const unauthRes = await fetch(`${srv.origin}/api/registry`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
      },
      body: '{}',
    });
    expect(unauthRes.status).toBe(401);

    const launchKey = new URL(srv.url).hash.slice(1);
    const badOriginRes = await fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: {
        Origin: 'http://evil.example',
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
      },
      body: JSON.stringify(launchKey),
    });
    expect(badOriginRes.status).toBe(403);

    const noHeaderRes = await fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(launchKey),
    });
    expect(noHeaderRes.status).toBe(403);

    const sessionRes = await fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
      },
      body: JSON.stringify(launchKey),
    });
    expect(sessionRes.status).toBe(200);
    const setCookie = sessionRes.headers.get('set-cookie') ?? '';
    const cookie = setCookie.split(';')[0];
    expect(cookie).toMatch(new RegExp('^test_center_session_' + srv.port + '=[a-f0-9]{64}$', 'u'));

    const reuseRes = await fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
      },
      body: JSON.stringify(launchKey),
    });
    expect(reuseRes.status).toBe(403);

    const launcherEndpoint = `${srv.origin}/api/launcher/open`;
    const launcherHeader = { 'x-test-center-launcher': launcherToken };
    const browserIssue = await fetch(launcherEndpoint, { method: 'POST', headers: { ...launcherHeader, Origin: srv.origin } });
    expect(browserIssue.status).toBe(403);
    expect((await fetch(launcherEndpoint, { method: 'POST' })).status).toBe(403);
    const newLaunch = await fetch(launcherEndpoint, { method: 'POST', headers: launcherHeader });
    expect(newLaunch.status).toBe(200);
    const { key: freshKey } = await newLaunch.json() as { key: string };
    expect(freshKey).not.toBe(launchKey);
    const redeem = () => fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: { Origin: srv.origin, 'Content-Type': 'application/json', 'x-test-center-request': '1' },
      body: JSON.stringify(freshKey),
    });
    expect((await redeem()).status).toBe(200);
    expect((await redeem()).status).toBe(403);

    const execRes = await fetch(`${srv.origin}/api/exec`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
        Cookie: cookie,
      },
      body: JSON.stringify({ cmd: 'whoami' }),
    });
    expect(execRes.status).toBe(404);

    const traversalRes = await fetch(`${srv.origin}/api/artifacts/run-1/%2e%2e/history.sqlite`, {
      method: 'GET',
      headers: { Cookie: cookie },
    });
    expect(traversalRes.status).toBe(404);

    const invalidStartRes = await fetch(`${srv.origin}/api/runs/start`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
        Cookie: cookie,
      },
      body: JSON.stringify({ itemIds: ['unknown:arbitrary-cmd'] }),
    });
    expect(invalidStartRes.status).toBe(400);
  });

  test('виконує окремий тест, набір (pass/fail/skip/blocked), генерує звіти, зберігає історію й порівнює запуски', async () => {
    const dataDir = createTempDataDir();
    const continuumSqlite = resolve(ROOT_DIR, 'continuum-local/continuum.sqlite');
    const beforeContinuumMtime = existsSync(continuumSqlite) ? statSync(continuumSqlite).mtimeMs : null;

    const srv = await startTestCenterServer({
      rootDir: ROOT_DIR,
      dataDir,
      uiDir: resolve(ROOT_DIR, 'dist/test-center/ui'),
      port: 0,
      extraItems: FIXTURE_ITEMS,
    });
    servers.push(srv);

    const launchKey = new URL(srv.url).hash.slice(1);
    const sessionRes = await fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
      },
      body: JSON.stringify(launchKey),
    });
    const cookie = (sessionRes.headers.get('set-cookie') ?? '').split(';')[0];

    const api = async <T>(path: string, body: unknown = {}): Promise<T> => {
      const res = await fetch(`${srv.origin}${path}`, {
        method: 'POST',
        headers: {
          Origin: srv.origin,
          'Content-Type': 'application/json',
          'x-test-center-request': '1',
          Cookie: cookie,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }
      return (await res.json()) as T;
    };

    const preflight = await api<RunPreflight>('/api/runs/preflight', {
      itemIds: ['fixture:pass', 'fixture:pass', 'fixture:ollama-dep'],
      settingsOverride: { enableLiveTests: false },
    });
    expect(preflight.available).toBe(1);
    expect(preflight.blocked).toEqual([{ reason: 'Live-тести Ollama вимкнено в налаштуваннях Test Center.', count: 1 }]);
    expect((await api<RunRecord[]>('/api/runs')).length).toBe(0);

    const singleStart = await api<RunRecord>('/api/runs/start', {
      itemIds: ['fixture:pass', 'fixture:pass'],
      profileName: 'Single Fixture',
    });
    const singleDone = await waitForRunCompletion(api, singleStart.id);
    expect(singleDone.status).toBe('passed');
    expect(singleDone.summary.passed).toBe(1);
    expect(singleDone.items).toHaveLength(1);
    expect(singleDone.environment.completedCodeFingerprint).toBe(singleDone.environment.codeFingerprint);
    const uiResponse = await fetch(srv.origin);
    expect(uiResponse.headers.get('X-Continuum-Test-Center-Build')).toBe(singleDone.environment.testCenterBuildId);
    expect(JSON.parse(readFileSync(singleDone.reportJsonPath!, 'utf8')).environment.testCenterBuildId).toBe(singleDone.environment.testCenterBuildId);

    const registryCase = [...flattenRegistryTests(buildTestRegistry(ROOT_DIR)).values()].find((item) =>
      item.filePath === 'tools/test-center/tests/registry.test.ts' && item.testName.startsWith('читає AST'));
    expect(registryCase).toBeDefined();
    const selectedStart = await api<RunRecord>('/api/runs/start', { itemIds: [registryCase!.id] });
    const selectedDone = await waitForRunCompletion(api, selectedStart.id);
    expect(selectedDone.items.map(({ registryItemId, status }) => [registryItemId, status])).toEqual([[registryCase!.id, 'passed']]);

    const suiteStart = await api<RunRecord>('/api/runs/start', {
      itemIds: ['fixture:pass', 'fixture:fail', 'fixture:skip', 'fixture:ollama-dep'],
      profileName: 'Mixed Suite',
      settingsOverride: { enableLiveTests: false, selectedModel: 'qwen3.5:9b' },
    });
    const suiteDone = await waitForRunCompletion(api, suiteStart.id);
    expect(suiteDone.status).toBe('failed');
    expect(suiteDone.summary.passed).toBe(1);
    expect(suiteDone.summary.failed).toBe(1);
    expect(suiteDone.summary.skipped).toBe(1);
    expect(suiteDone.summary.blocked).toBe(1);

    const failedItem = suiteDone.items.find((i) => i.registryItemId === 'fixture:fail');
    expect(failedItem?.error?.message).toBeTruthy();

    expect(suiteDone.reportMdPath).toBeTruthy();
    expect(suiteDone.reportJsonPath).toBeTruthy();
    const mdContent = readFileSync(suiteDone.reportMdPath!, 'utf8');
    expect(mdContent).toContain(suiteDone.id);
    expect(mdContent).toContain('Невдалі тести');
    expect(mdContent).not.toContain('super_secret_token_value_12345');
    expect(mdContent).not.toContain('\u001b');
    expect(readFileSync(suiteDone.reportJsonPath!, 'utf8')).not.toContain('\\u001b');

    const diff = await api<{
      configMismatch: boolean;
      configWarnings: string[];
      newFailures: Array<{ registryItemId: string }>;
    }>('/api/runs/compare', {
      baseRunId: singleDone.id,
      targetRunId: suiteDone.id,
    });
    expect(diff.configMismatch).toBe(true);
    expect(diff.newFailures.some((f) => f.registryItemId === 'fixture:fail')).toBe(true);

    const retryStart = await api<RunRecord>('/api/runs/retry-failed', {
      runId: suiteDone.id,
    });
    const retryDone = await waitForRunCompletion(api, retryStart.id);
    expect(retryDone.profileId).toBe('retry-failed');
    expect(retryDone.items).toHaveLength(1);
    expect(retryDone.items[0].registryItemId).toBe('fixture:fail');

    const afterContinuumMtime = existsSync(continuumSqlite) ? statSync(continuumSqlite).mtimeMs : null;
    expect(afterContinuumMtime).toBe(beforeContinuumMtime);
  }, 45_000);

  test('підтримує скасування, таймаут і відновлення перерваного запуску після перезапуску', async () => {
    const dataDir = createTempDataDir();
    const srv = await startTestCenterServer({
      rootDir: ROOT_DIR,
      dataDir,
      uiDir: resolve(ROOT_DIR, 'dist/test-center/ui'),
      port: 0,
      extraItems: FIXTURE_ITEMS,
    });
    servers.push(srv);

    const launchKey = new URL(srv.url).hash.slice(1);
    const sessionRes = await fetch(`${srv.origin}/api/session`, {
      method: 'POST',
      headers: {
        Origin: srv.origin,
        'Content-Type': 'application/json',
        'x-test-center-request': '1',
      },
      body: JSON.stringify(launchKey),
    });
    const cookie = (sessionRes.headers.get('set-cookie') ?? '').split(';')[0];

    const api = async <T>(path: string, body: unknown = {}): Promise<T> => {
      const res = await fetch(`${srv.origin}${path}`, {
        method: 'POST',
        headers: {
          Origin: srv.origin,
          'Content-Type': 'application/json',
          'x-test-center-request': '1',
          Cookie: cookie,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }
      return (await res.json()) as T;
    };

    const timeoutStart = await api<RunRecord>('/api/runs/start', {
      itemIds: ['fixture:slow'],
      profileName: 'Timeout Test',
      settingsOverride: { defaultTimeoutMs: 1200 },
    });
    const timeoutDone = await waitForRunCompletion(api, timeoutStart.id, 15_000);
    expect(timeoutDone.status).toBe('timeout');
    expect(timeoutDone.items[0].status).toBe('timeout');

    const cancelStart = await api<RunRecord>('/api/runs/start', {
      itemIds: ['fixture:slow'],
      profileName: 'Cancel Test',
    });
    await new Promise((r) => setTimeout(r, 800));
    const cancelRes = await api<{ cancelled: boolean }>('/api/runs/cancel', {
      runId: cancelStart.id,
    });
    expect(cancelRes.cancelled).toBe(true);
    const cancelDone = await waitForRunCompletion(api, cancelStart.id, 15_000);
    expect(cancelDone.status).toBe('cancelled');
    expect(cancelDone.items[0].status).toBe('cancelled');

    await srv.close();
    servers.pop();

    const store = new TestCenterStore(join(dataDir, 'history.sqlite'));
    const interrupted: RunRecord = {
      ...cancelDone,
      id: 'run-interrupted-crash',
      status: 'running',
      finishedAt: null,
      items: cancelDone.items.map((item) => ({
        ...item,
        id: 'run-interrupted-crash::1::0',
        runId: 'run-interrupted-crash',
        status: 'running',
      })),
    };
    store.saveRun(interrupted);
    store.close();

    const restarted = await startTestCenterServer({
      rootDir: ROOT_DIR,
      dataDir,
      uiDir: resolve(ROOT_DIR, 'dist/test-center/ui'),
      port: 0,
      extraItems: FIXTURE_ITEMS,
    });
    servers.push(restarted);
    const recovered = restarted.store.getRun('run-interrupted-crash');
    expect(recovered?.status).toBe('cancelled');
    expect(recovered?.items[0].status).toBe('cancelled');
    expect(recovered?.items[0].reason).toContain('перезапуск');
  }, 45_000);
});
