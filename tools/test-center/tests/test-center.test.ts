import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { RunRecord, TestCaseItem } from '../shared/types';
import { buildBuiltInProfiles } from '../server/profiles';
import { buildTestRegistry } from '../server/registry';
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
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test('виявляє реальні тести Continuum у всіх 22 категоріях і формує профілі', () => {
    const registry = buildTestRegistry(ROOT_DIR);
    expect(registry.categories).toHaveLength(22);
    expect(registry.totalTests).toBeGreaterThan(50);

    const gitCat = registry.categories.find((c) => c.id === 'git');
    expect(gitCat?.empty).toBe(true);
    expect(gitCat?.emptyReason).toBeTruthy();

    const benchCat = registry.categories.find((c) => c.id === 'practical-benchmarks');
    expect(benchCat?.files.some((f) => f.id === 'benchmark:block-puzzle')).toBe(true);

    const profiles = buildBuiltInProfiles(registry);
    expect(profiles).toHaveLength(8);
    expect(profiles.find((p) => p.id === 'quick-check')?.itemIds.length).toBeGreaterThan(0);
  });

  test('захищає локальний API, блокує довільні команди, traversal і повтор ключа', async () => {
    const dataDir = createTempDataDir();
    const srv = await startTestCenterServer({
      rootDir: ROOT_DIR,
      dataDir,
      uiDir: resolve(ROOT_DIR, 'dist/test-center/ui'),
      port: 0,
      extraItems: FIXTURE_ITEMS,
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
    expect(cookie).toMatch(/^test_center_session=[a-f0-9]{64}$/u);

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

    const singleStart = await api<RunRecord>('/api/runs/start', {
      itemIds: ['fixture:pass'],
      profileName: 'Single Fixture',
    });
    const singleDone = await waitForRunCompletion(api, singleStart.id);
    expect(singleDone.status).toBe('passed');
    expect(singleDone.summary.passed).toBe(1);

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
