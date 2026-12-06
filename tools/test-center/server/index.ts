import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import {
  cancelRunSchema,
  compareRunsSchema,
  deleteBenchmarkSchema,
  deleteProfileSchema,
  getRunSchema,
  listRunsSchema,
  openDirSchema,
  reportQuerySchema,
  retryFailedSchema,
  saveBenchmarkSchema,
  saveProfileSchema,
  settingsSchema,
  startRunSchema,
} from '../shared/schemas';
import type { ProfileDefinition, ReportPayload, SseEvent, TestCaseItem } from '../shared/types';
import { resolveArtifactFile, resolveSafeRunDir } from './artifacts';
import { safeEqual, SessionManager } from './auth';
import { deleteBenchmark, listBenchmarks, saveBenchmark } from './benchmarks';
import { inspectEnvironment, testCenterBuildId } from './environment';
import { buildRegistryProfiles } from './profiles';
import { buildTestRegistry, flattenRegistryTests, resolveRegistryItem } from './registry';
import { generateRunReports } from './reports';
import { TestRunner } from './runner';
import { TestCenterStore } from './storage';

const STATIC_MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  woff2: 'font/woff2',
};

function replyJson(response: ServerResponse, status: number, data?: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(data === undefined ? '' : JSON.stringify(data));
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalSize = 0;
  for await (const part of request) {
    const chunk = Buffer.from(part as Uint8Array);
    totalSize += chunk.length;
    if (totalSize > 4 * 1024 * 1024) {
      throw new Error('Тіло запиту перевищує допустимий розмір.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as unknown) : null;
}

export interface TestCenterServerOptions {
  rootDir: string;
  dataDir: string;
  uiDir: string;
  port?: number;
  extraItems?: TestCaseItem[];
  launcherToken?: string;
}

export interface TestCenterServerHandle {
  origin: string;
  url: string;
  port: number;
  store: TestCenterStore;
  runner: TestRunner;
  close: () => Promise<void>;
}

export async function startTestCenterServer(
  options: TestCenterServerOptions
): Promise<TestCenterServerHandle> {
  const rootDir = resolve(options.rootDir);
  const dataDir = resolve(options.dataDir);
  const uiDir = resolve(options.uiDir);
  const port = options.port ?? 32149;

  const store = new TestCenterStore(join(dataDir, 'history.sqlite'));

  let auth: SessionManager;
  const sseClients = new Set<ServerResponse>();
  let origin = '';

  const broadcast = (event: SseEvent) => {
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of sseClients) {
      if (client.writableLength < 1024 * 1024) {
        client.write(payload);
      } else {
        client.destroy();
      }
    }
  };

  const runner = new TestRunner({
    rootDir,
    dataDir,
    store,
    emit: broadcast,
    extraItems: options.extraItems,
  });

  const server = createServer((request, response) => {
    void handleRequest(request, response).catch((error) => {
      if (response.headersSent) {
        response.destroy();
      } else {
        replyJson(response, 400, {
          error: error instanceof Error ? error.message : 'Помилка обробки запиту.',
        });
      }
    });
  });

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    );

    if (request.socket.remoteAddress !== '127.0.0.1') {
      return replyJson(response, 403, { error: 'Дозволено лише локальний loopback-доступ.' });
    }
    if (!origin || request.headers.host !== new URL(origin).host) {
      return replyJson(response, 403, { error: 'Недійсний заголовок Host.' });
    }

    const url = new URL(request.url ?? '/', origin);
    if (url.origin !== origin) {
      return replyJson(response, 403, { error: 'Недійсний Origin.' });
    }
    const pathname = url.pathname;
    if (pathname === '/') response.setHeader('X-Continuum-Test-Center-Build', testCenterBuildId);

    if (pathname === '/api/launcher/open') {
      const token = request.headers['x-test-center-launcher'];
      if (request.method !== 'POST' || request.headers.origin || request.headers['sec-fetch-site'] ||
        !options.launcherToken || typeof token !== 'string' || !safeEqual(token, options.launcherToken)) {
        return replyJson(response, 403);
      }
      return replyJson(response, 200, { key: auth.issueLaunchKey() });
    }

    if (request.method === 'GET' && (pathname === '/' || /^\/assets\/[\w.-]+$/u.test(pathname))) {
      const fileRel = pathname === '/' ? 'index.html' : pathname.slice(1);
      const ext = fileRel.split('.').at(-1) ?? '';
      const mime = STATIC_MIME[ext];
      if (!mime) return replyJson(response, 404);
      const abs = join(uiDir, fileRel);
      if (!existsSync(abs)) return replyJson(response, 404, { error: 'UI Test Center не зібрано.' });
      response.writeHead(200, { 'Content-Type': mime }).end(readFileSync(abs));
      return;
    }

    if (!pathname.startsWith('/api/')) {
      return replyJson(response, 404);
    }

    const authorized = auth.isAuthorized(request);

    if (request.method === 'GET' && pathname.startsWith('/api/artifacts/')) {
      if (!authorized) return replyJson(response, 401, { error: 'Потрібна локальна авторизація.' });
      const parts = pathname.slice('/api/artifacts/'.length).split('/');
      const runId = parts.shift() ?? '';
      const relPath = parts.join('/');
      const resolved = resolveArtifactFile(dataDir, runId, relPath);
      if (!resolved) return replyJson(response, 404);
      response.writeHead(200, { 'Content-Type': resolved.contentType }).end(resolved.content);
      return;
    }

    if (request.method === 'GET' && pathname === '/api/events') {
      if (!authorized || request.headers['sec-fetch-site'] !== 'same-origin' || sseClients.size >= 8) {
        return replyJson(response, 403);
      }
      request.socket.setNoDelay(true);
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      response.write(': connected\n\n');
      sseClients.add(response);
      const pulse = setInterval(() => {
        if (!auth.isAuthorized(request)) {
          response.end();
        } else {
          response.write(': pulse\n\n');
        }
      }, 20_000);
      response.on('close', () => {
        clearInterval(pulse);
        sseClients.delete(response);
      });
      return;
    }

    if (
      request.method !== 'POST' ||
      request.headers.origin !== origin ||
      request.headers['x-test-center-request'] !== '1' ||
      request.headers['content-type'] !== 'application/json'
    ) {
      return replyJson(response, 403, { error: 'Порушено вимоги локального захисту API.' });
    }

    if (pathname === '/api/session') {
      if (authorized) return replyJson(response, 200, { ok: true });
      const payload = await readJsonBody(request);
      if (typeof payload !== 'string' || !auth.exchangeKey(payload, response)) {
        return replyJson(response, 403, { error: 'Недійсний або використаний ключ запуску.' });
      }
      return replyJson(response, 200, { ok: true });
    }

    if (!authorized) {
      return replyJson(response, 401, { error: 'Потрібна локальна авторизація через ключ запуску.' });
    }

    const body = await readJsonBody(request);
    const result = await dispatchApi(pathname, body);
    if (result === undefined) {
      return replyJson(response, 404, { error: 'Невідомий метод API.' });
    }
    return replyJson(response, 200, result);
  }

  async function dispatchApi(pathname: string, body: unknown): Promise<unknown | undefined> {
    if (pathname === '/api/registry' || pathname === '/api/registry/refresh') {
      const registry = buildTestRegistry(rootDir);
      const profiles = buildRegistryProfiles(rootDir, registry, store.listCustomProfiles());
      return pathname === '/api/registry' ? registry : { registry, profiles };
    }

    if (pathname === '/api/environment') {
      const settings = store.getSettings();
      const registry = buildTestRegistry(rootDir);
      const env = await inspectEnvironment(rootDir, settings.selectedModel, registry);
      return env;
    }

    if (pathname === '/api/settings') {
      return store.getSettings();
    }

    if (pathname === '/api/settings/save') {
      const parsed = settingsSchema.parse(body);
      return store.saveSettings(parsed);
    }

    if (pathname === '/api/profiles') {
      const registry = buildTestRegistry(rootDir);
      return buildRegistryProfiles(rootDir, registry, store.listCustomProfiles());
    }

    if (pathname === '/api/profiles/save') {
      const parsed = saveProfileSchema.parse(body);
      const registry = flattenRegistryTests(buildTestRegistry(rootDir));
      const items = parsed.itemIds.map((itemId) => {
        const item = resolveRegistryItem(registry, itemId);
        if (!item) throw new Error('Тест відсутній у реєстрі: ' + itemId);
        return item;
      });
      const now = Date.now();
      const id =
        parsed.id ??
        `custom-${parsed.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/gu, '-')
          .replace(/^-|-$/gu, '')
          .slice(0, 32) || 'profile'}-${now.toString(36)}`;
      const profile: ProfileDefinition = {
        id,
        name: parsed.name,
        description: parsed.description,
        builtIn: false,
        itemIds: [...new Set(items.map(({ id }) => id))],
        dependencies: [...new Set(items.flatMap(({ dependencies }) => dependencies))],
        createdAt: now,
        updatedAt: now,
      };
      return store.saveCustomProfile(profile);
    }

    if (pathname === '/api/profiles/delete') {
      const parsed = deleteProfileSchema.parse(body);
      return { deleted: store.deleteCustomProfile(parsed.id) };
    }

    if (pathname === '/api/benchmarks') {
      return listBenchmarks(rootDir);
    }

    if (pathname === '/api/benchmarks/save') {
      const parsed = saveBenchmarkSchema.parse(body);
      return saveBenchmark(rootDir, parsed);
    }

    if (pathname === '/api/benchmarks/delete') {
      const parsed = deleteBenchmarkSchema.parse(body);
      return { deleted: deleteBenchmark(rootDir, parsed.id) };
    }

    if (pathname === '/api/runs') {
      const parsed = body ? listRunsSchema.parse(body) : {};
      return store.listRuns(parsed.limit ?? 50);
    }

    if (pathname === '/api/runs/get') {
      const parsed = getRunSchema.parse(body);
      const run = store.getRun(parsed.runId);
      if (!run) throw new Error('Запуск не знайдено.');
      return run;
    }

    if (pathname === '/api/runs/preflight') {
      const parsed = startRunSchema.parse(body);
      return runner.preflight(parsed.itemIds, parsed.settingsOverride);
    }

    if (pathname === '/api/runs/start') {
      const parsed = startRunSchema.parse(body);
      return runner.startRun(parsed);
    }

    if (pathname === '/api/runs/cancel') {
      const parsed = cancelRunSchema.parse(body);
      return { cancelled: await runner.cancelRun(parsed.runId) };
    }

    if (pathname === '/api/runs/retry-failed') {
      const parsed = retryFailedSchema.parse(body);
      return runner.retryFailed(parsed.runId, parsed.repeatCount);
    }

    if (pathname === '/api/runs/compare') {
      const parsed = compareRunsSchema.parse(body);
      const diff = store.compareRuns(parsed.baseRunId, parsed.targetRunId);
      if (!diff) throw new Error('Не вдалося порівняти вказані запуски.');
      return diff;
    }

    if (pathname === '/api/runs/report') {
      const parsed = reportQuerySchema.parse(body);
      const run = store.getRun(parsed.runId);
      if (!run) throw new Error('Запуск не знайдено.');
      if (run.reportMdPath && existsSync(run.reportMdPath) && run.reportJsonPath && existsSync(run.reportJsonPath)) {
        const payload: ReportPayload = {
          runId: run.id,
          markdown: readFileSync(run.reportMdPath, 'utf8'),
          json: readFileSync(run.reportJsonPath, 'utf8'),
          reportMdPath: run.reportMdPath,
          reportJsonPath: run.reportJsonPath,
          resultsDir: run.resultsDir,
        };
        return payload;
      }
      const reportsDir = join(run.resultsDir, 'reports');
      return generateRunReports(run, null, reportsDir);
    }

    if (pathname === '/api/runs/open-dir') {
      const parsed = openDirSchema.parse(body);
      const safeDir = resolveSafeRunDir(dataDir, parsed.runId);
      if (!safeDir) throw new Error('Каталог результатів не знайдено.');
      if (process.platform === 'win32') {
        execFile('explorer.exe', [safeDir], { windowsHide: true });
      }
      return { opened: true, path: safeDir };
    }

    return undefined;
  }

  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', rejectListen);
        resolveListen();
      });
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Локальна адреса сервера недоступна.');
    }
    auth = new SessionManager(15, addr.port === 32149 ? 'test_center_session' : 'test_center_session_' + addr.port);
    origin = `http://127.0.0.1:${addr.port}`;
    store.reconcileInterruptedRuns();
    const url = `${origin}/#${auth.issueLaunchKey()}`;

    let closing: Promise<void> | undefined;
    return {
      origin,
      url,
      port: addr.port,
      store,
      runner,
      close() {
        closing ??= (async () => {
          const active = runner.getActiveRunId();
          if (active) {
            await runner.cancelRun(active);
          }
          auth.clearAll();
          for (const client of sseClients) {
            client.end();
          }
          server.close();
          server.closeAllConnections();
          store.close();
        })();
        return closing;
      },
    };
  } catch (error) {
    server.close();
    store.close();
    throw error;
  }
}
