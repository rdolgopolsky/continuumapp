import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import type {
  BenchmarkCheckResult,
  EnvironmentSnapshot,
  LogEntry,
  RunItemRecord,
  RunRecord,
  SseEvent,
  TestArtifact,
  TestCaseItem,
  TestCenterSettings,
  TestErrorDetail,
  TestKind,
  TestStatus,
} from '../shared/types';
import { inspectEnvironment } from './environment';
import { buildIsolatedEnv, cleanupRunTemp, createRunPaths, terminateChildTree, type RunPaths } from './isolation';
import { buildTestRegistry, flattenRegistryTests } from './registry';
import { generateRunReports, redactSecrets } from './reports';
import { computeSummary, type TestCenterStore } from './storage';
import {
  emptyTelemetry,
  extractTelemetryFromSqlite,
  parseTelemetryFromOutput,
  sampleOllamaVramMb,
} from './telemetry';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function kindOrder(item: TestCaseItem): number {
  const base: Record<TestKind, number> = {
    typecheck: 1,
    build: 2,
    vitest: item.heavyOllama ? 4 : 3,
    playwright: 5,
    benchmark: 6,
  };
  return base[item.kind];
}

function parseLocationFromText(text: string): { file: string | null; line: number | null; column: number | null } {
  const match = /([A-Za-z0-9_./\\-]+\.(?:ts|tsx|js|mjs|cjs)):(\d+)(?::(\d+))?/u.exec(text);
  if (!match) return { file: null, line: null, column: null };
  return {
    file: match[1].replace(/\\/g, '/'),
    line: Number(match[2]),
    column: match[3] ? Number(match[3]) : null,
  };
}

function extractExpectedActual(text: string): { expected: string | null; actual: string | null } {
  const expectedMatch = /Expected:\s*(.+)/u.exec(text);
  const receivedMatch = /(?:Received|Actual):\s*(.+)/u.exec(text);
  return {
    expected: expectedMatch ? expectedMatch[1].trim() : null,
    actual: receivedMatch ? receivedMatch[1].trim() : null,
  };
}

interface VitestJsonReport {
  numTotalTests?: number;
  numPassedTests?: number;
  numFailedTests?: number;
  numPendingTests?: number;
  testResults?: Array<{
    name?: string;
    status?: string;
    message?: string;
    assertionResults?: Array<{
      title?: string;
      fullName?: string;
      status?: string;
      duration?: number;
      failureMessages?: string[];
      location?: { line?: number; column?: number };
    }>;
  }>;
}

interface PlaywrightSuite {
  title?: string;
  file?: string;
  specs?: Array<{
    title?: string;
    file?: string;
    line?: number;
    column?: number;
    tests?: Array<{
      status?: string;
      results?: Array<{
        status?: string;
        duration?: number;
        error?: { message?: string; stack?: string; value?: string };
        attachments?: Array<{ name?: string; path?: string; contentType?: string }>;
      }>;
    }>;
  }>;
  suites?: PlaywrightSuite[];
}

function collectPlaywrightSpecs(suites: PlaywrightSuite[] | undefined): NonNullable<PlaywrightSuite['specs']> {
  if (!suites) return [];
  const all: NonNullable<PlaywrightSuite['specs']> = [];
  for (const suite of suites) {
    if (Array.isArray(suite.specs)) all.push(...suite.specs);
    if (Array.isArray(suite.suites)) all.push(...collectPlaywrightSpecs(suite.suites));
  }
  return all;
}

function collectArtifactsFromDir(dir: string, runArtifactsDir: string, subPrefix: string): TestArtifact[] {
  if (!existsSync(dir)) return [];
  const found: TestArtifact[] = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const abs = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (lower.endsWith('.png') || lower.endsWith('.zip') || lower.endsWith('.webm')) {
          const kind: TestArtifact['kind'] = lower.endsWith('.png') ? 'screenshot' : 'trace';
          const destRel = join(subPrefix, relative(dir, abs)).replace(/\\/g, '/');
          const destAbs = join(runArtifactsDir, destRel);
          mkdirSync(join(destAbs, '..'), { recursive: true });
          if (abs !== destAbs) {
            copyFileSync(abs, destAbs);
          }
          found.push({
            kind,
            name: basename(abs),
            relativePath: destRel,
            sizeBytes: statSync(destAbs).size,
          });
        }
      }
    }
  };
  walk(dir);
  return found;
}

export interface RunnerOptions {
  rootDir: string;
  dataDir: string;
  store: TestCenterStore;
  emit: (event: SseEvent) => void;
  extraItems?: TestCaseItem[];
}

export class TestRunner {
  private readonly rootDir: string;
  private readonly dataDir: string;
  private readonly store: TestCenterStore;
  private readonly emit: (event: SseEvent) => void;
  private readonly extraItems: Map<string, TestCaseItem>;
  private activeRunId: string | null = null;
  private activeChild: ChildProcess | null = null;
  private cancelRequested = false;
  private logSeq = 0;

  constructor(options: RunnerOptions) {
    this.rootDir = options.rootDir;
    this.dataDir = options.dataDir;
    this.store = options.store;
    this.emit = options.emit;
    this.extraItems = new Map((options.extraItems ?? []).map((item) => [item.id, item]));
  }

  getActiveRunId(): string | null {
    return this.activeRunId;
  }

  private resolveItemMap(): Map<string, TestCaseItem> {
    const registry = buildTestRegistry(this.rootDir);
    const map = flattenRegistryTests(registry);
    for (const [id, item] of this.extraItems.entries()) {
      map.set(id, item);
    }
    return map;
  }

  private checkBlockedReason(
    item: TestCaseItem,
    env: EnvironmentSnapshot,
    settings: TestCenterSettings,
    buildFailedInRun: boolean
  ): string | null {
    if (!env.nodeModulesPresent) {
      return 'Відсутній каталог node_modules.';
    }
    if (item.dependencies.includes('ollama')) {
      if (!settings.enableLiveTests) {
        return 'Live-тести Ollama вимкнено в налаштуваннях Test Center.';
      }
      if (!env.ollamaOnline) {
        return 'Локальна Ollama (127.0.0.1:11434) недоступна.';
      }
      if (settings.selectedModel && !env.ollamaModels.includes(settings.selectedModel)) {
        return `Модель ${settings.selectedModel} не знайдена в локальній Ollama.`;
      }
    }
    if (item.dependencies.includes('chromium') && !env.chromiumAvailable) {
      return 'Локальний браузер Playwright Chromium (.cache/playwright) не знайдено.';
    }
    if (item.dependencies.includes('electron') && !env.electronAvailable) {
      return 'Бінарник Electron відсутній у node_modules.';
    }
    if (item.kind === 'benchmark') {
      if (buildFailedInRun) {
        return 'Збірка Continuum не пройшла в цьому запуску.';
      }
      if (!env.distBuilt) {
        return 'Відсутня збірка dist/renderer. Спочатку виконайте Production Build.';
      }
    }
    return null;
  }

  async startRun(input: {
    itemIds: string[];
    profileId?: string | null;
    profileName?: string;
    repeatCount?: number;
    settingsOverride?: Partial<TestCenterSettings>;
  }): Promise<RunRecord> {
    if (this.activeRunId) {
      throw new Error('Інший запуск тестування вже виконується.');
    }

    const baseSettings = this.store.getSettings();
    const settings: TestCenterSettings = {
      ...baseSettings,
      ...(input.settingsOverride ?? {}),
    };
    const repeatCount = input.repeatCount ?? settings.repeatCount;
    const itemMap = this.resolveItemMap();
    const selected: TestCaseItem[] = [];
    for (const id of input.itemIds) {
      const found = itemMap.get(id);
      if (found) selected.push(found);
    }
    if (selected.length === 0) {
      throw new Error('Жодного дійсного тесту не вибрано.');
    }

    selected.sort((a, b) => kindOrder(a) - kindOrder(b));

    const registry = buildTestRegistry(this.rootDir);
    const envSnapshot = await inspectEnvironment(this.rootDir, settings.selectedModel, registry);
    const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 6)}`;
    const paths = createRunPaths(this.dataDir, runId);

    const items: RunItemRecord[] = [];
    for (let rep = 1; rep <= repeatCount; rep += 1) {
      for (const testItem of selected) {
        items.push({
          id: `${runId}::${rep}::${items.length}`,
          runId,
          registryItemId: testItem.id,
          categoryId: testItem.categoryId,
          filePath: testItem.filePath,
          testName: repeatCount > 1 ? `${testItem.testName} [#${rep}]` : testItem.testName,
          kind: testItem.kind,
          repeatIndex: rep,
          dependencies: testItem.dependencies,
          status: 'queued',
          reason: null,
          exitCode: null,
          startedAt: null,
          finishedAt: null,
          durationMs: null,
          error: null,
          telemetry: emptyTelemetry(null),
          artifacts: [],
          benchmarkChecks: [],
        });
      }
    }

    const run: RunRecord = {
      id: runId,
      profileId: input.profileId ?? null,
      profileName: input.profileName ?? 'Користувацький вибір',
      status: 'running',
      createdAt: Date.now(),
      startedAt: Date.now(),
      finishedAt: null,
      repeatCount,
      environment: {
        gitBranch: envSnapshot.gitBranch,
        gitHead: envSnapshot.gitHead,
        gitDirty: envSnapshot.gitDirty,
        codeFingerprint: envSnapshot.codeFingerprint,
        ollamaOnline: envSnapshot.ollamaOnline,
        ollamaVersion: envSnapshot.ollamaVersion,
        selectedModel: settings.selectedModel,
        nodeVersion: envSnapshot.nodeVersion,
      },
      settings,
      summary: computeSummary(items),
      items,
      logPath: paths.logFile,
      reportMdPath: null,
      reportJsonPath: null,
      resultsDir: paths.runDir,
    };

    this.store.saveRun(run);
    this.activeRunId = runId;
    this.cancelRequested = false;
    this.emit({ type: 'run-updated', run });

    void this.executeRun(
      run,
      selected,
      envSnapshot,
      paths,
      typeof input.settingsOverride?.defaultTimeoutMs === 'number'
    );
    return run;
  }

  async cancelRun(runId: string): Promise<boolean> {
    if (this.activeRunId !== runId) return false;
    this.cancelRequested = true;
    if (this.activeChild) {
      await terminateChildTree(this.activeChild);
    }
    return true;
  }

  async retryFailed(runId: string, repeatCount?: number): Promise<RunRecord> {
    const previous = this.store.getRun(runId);
    if (!previous) {
      throw new Error('Запуск для повторного виконання не знайдено.');
    }
    const failedIds = Array.from(
      new Set(
        previous.items
          .filter((item) => item.status === 'failed' || item.status === 'timeout')
          .map((item) => item.registryItemId)
      )
    );
    if (failedIds.length === 0) {
      throw new Error('У вибраному запуску немає невдалих тестів.');
    }
    return this.startRun({
      itemIds: failedIds,
      profileId: previous.profileId,
      profileName: `Повтор невдалих (${previous.profileName})`,
      repeatCount: repeatCount ?? 1,
      settingsOverride: previous.settings,
    });
  }

  private pushLog(
    run: RunRecord,
    paths: RunPaths,
    itemId: string | null,
    stream: LogEntry['stream'],
    text: string
  ): void {
    const safeText = redactSecrets(text);
    this.logSeq += 1;
    const entry: LogEntry = {
      id: this.logSeq,
      runId: run.id,
      itemId,
      timestamp: Date.now(),
      stream,
      text: safeText,
    };
    try {
      appendFileSync(
        paths.logFile,
        `[${new Date(entry.timestamp).toISOString()}] [${stream}] ${safeText}\n`,
        'utf8'
      );
    } catch {
    }
    this.emit({ type: 'log', entry });
  }

  private async executeRun(
    run: RunRecord,
    selectedItems: TestCaseItem[],
    envSnapshot: EnvironmentSnapshot,
    paths: RunPaths,
    explicitTimeout: boolean
  ): Promise<void> {
    const sourceById = new Map(selectedItems.map((item) => [item.id, item]));
    let buildFailedInRun = false;

    try {
      for (const item of run.items) {
        const sourceItem = sourceById.get(item.registryItemId);
        if (!sourceItem) continue;

        if (this.cancelRequested) {
          item.status = 'cancelled';
          item.reason = 'Скасовано користувачем.';
          item.finishedAt = Date.now();
          run.summary = computeSummary(run.items);
          this.store.updateRunItem(run, item);
          this.emit({ type: 'item-updated', runId: run.id, item });
          continue;
        }

        const blockedReason = this.checkBlockedReason(
          sourceItem,
          envSnapshot,
          run.settings,
          buildFailedInRun
        );
        if (blockedReason) {
          item.status = 'blocked';
          item.reason = blockedReason;
          item.finishedAt = Date.now();
          item.durationMs = 0;
          run.summary = computeSummary(run.items);
          this.store.updateRunItem(run, item);
          this.pushLog(run, paths, item.id, 'system', `BLOCKED ${item.testName}: ${blockedReason}`);
          this.emit({ type: 'item-updated', runId: run.id, item });
          continue;
        }

        item.status = 'running';
        item.startedAt = Date.now();
        run.summary = computeSummary(run.items);
        this.store.updateRunItem(run, item);
        this.emit({ type: 'item-updated', runId: run.id, item });
        this.pushLog(run, paths, item.id, 'system', `START ${item.filePath} :: ${item.testName}`);

        const itemStatus = await this.executeSingleItem(
          run,
          item,
          sourceItem,
          paths,
          envSnapshot.ollamaOnline,
          explicitTimeout
        );

        if (item.kind === 'build' && itemStatus !== 'passed') {
          buildFailedInRun = true;
        }
        if (item.kind === 'build' && itemStatus === 'passed') {
          envSnapshot.distBuilt = true;
        }

        run.summary = computeSummary(run.items);
        this.store.updateRunItem(run, item);
        this.emit({ type: 'item-updated', runId: run.id, item });
      }

      if (this.cancelRequested) {
        run.status = 'cancelled';
      } else if (run.summary.failed > 0) {
        run.status = 'failed';
      } else if (run.summary.timeout > 0) {
        run.status = 'timeout';
      } else if (run.summary.blocked === run.summary.total && run.summary.total > 0) {
        run.status = 'blocked';
      } else if (run.summary.skipped === run.summary.total && run.summary.total > 0) {
        run.status = 'skipped';
      } else {
        run.status = 'passed';
      }

      run.finishedAt = Date.now();
      run.summary = computeSummary(run.items);

      const allRuns = this.store.listRuns(10);
      const previous = allRuns.find(
        (candidate) =>
          candidate.id !== run.id &&
          (candidate.status === 'passed' || candidate.status === 'failed' || candidate.status === 'timeout')
      );
      const comparison = previous ? this.store.compareRuns(previous.id, run.id) : null;
      const reportPayload = generateRunReports(run, comparison, paths.reportsDir);
      run.reportMdPath = reportPayload.reportMdPath;
      run.reportJsonPath = reportPayload.reportJsonPath;
      this.store.saveRun(run);
      this.emit({ type: 'run-updated', run });
    } finally {
      cleanupRunTemp(paths);
      this.activeChild = null;
      this.activeRunId = null;
    }
  }

  private async executeSingleItem(
    run: RunRecord,
    item: RunItemRecord,
    sourceItem: TestCaseItem,
    paths: RunPaths,
    ollamaOnline: boolean,
    explicitTimeout: boolean
  ): Promise<TestStatus> {
    const startTime = Date.now();
    const timeoutMs = explicitTimeout
      ? run.settings.defaultTimeoutMs
      : Math.max(sourceItem.estimatedTimeoutMs, run.settings.defaultTimeoutMs);
    const itemKey = item.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const jsonOutPath = join(paths.tmpDir, `${itemKey}.json`);
    const itemArtifactsDir = join(paths.tmpDir, `artifacts-${itemKey}`);
    mkdirSync(itemArtifactsDir, { recursive: true });

    const isolatedEnv = buildIsolatedEnv(this.rootDir, paths, {
      enableLiveTests: run.settings.enableLiveTests,
      enableEmbedServer: run.settings.enableEmbedServer,
      enableWindowsBrowserTests: run.settings.enableWindowsBrowserTests,
      selectedModel: run.settings.selectedModel,
    });

    let command = process.execPath;
    let args: string[] = [];

    if (sourceItem.kind === 'typecheck') {
      args = [resolve(this.rootDir, 'node_modules/typescript/bin/tsc'), '--noEmit'];
    } else if (sourceItem.kind === 'build') {
      command = process.platform === 'win32' ? 'cmd.exe' : 'npm';
      args = process.platform === 'win32' ? ['/c', 'npm.cmd', 'run', 'build'] : ['run', 'build'];
    } else if (sourceItem.kind === 'vitest') {
      args = [
        resolve(this.rootDir, 'node_modules/vitest/vitest.mjs'),
        'run',
        sourceItem.filePath,
        '--reporter=json',
        `--outputFile=${jsonOutPath}`,
        '--no-file-parallelism',
      ];
      if (!sourceItem.id.endsWith(`::0::${sourceItem.filePath}`) && sourceItem.testName !== basename(sourceItem.filePath)) {
        args.push('-t', escapeRegex(sourceItem.testName));
      }
    } else if (sourceItem.kind === 'playwright') {
      isolatedEnv.PLAYWRIGHT_JSON_OUTPUT_NAME = jsonOutPath;
      args = [
        resolve(this.rootDir, 'node_modules/@playwright/test/cli.js'),
        'test',
        sourceItem.filePath,
        '--reporter=json',
        `--output=${itemArtifactsDir}`,
        '--trace=retain-on-failure',
      ];
      if (sourceItem.testName !== basename(sourceItem.filePath)) {
        args.push('-g', escapeRegex(sourceItem.testName));
      }
    } else if (sourceItem.kind === 'benchmark') {
      const scenarioPath = resolve(this.rootDir, sourceItem.filePath);
      const workerPath = resolve(this.rootDir, 'dist/test-center/benchmark-worker.cjs');
      args = [workerPath, scenarioPath, this.rootDir, paths.dataDir, paths.tmpDir];
    }

    const childResult = await this.spawnWithTimeout(
      run,
      paths,
      item.id,
      command,
      args,
      isolatedEnv,
      timeoutMs
    );

    const finishedAt = Date.now();
    const durationMs = Math.max(0, finishedAt - startTime);
    item.finishedAt = finishedAt;
    item.durationMs = durationMs;
    item.exitCode = childResult.exitCode;

    let telemetry = emptyTelemetry(durationMs);
    telemetry = parseTelemetryFromOutput(childResult.combinedOutput, telemetry);
    telemetry = extractTelemetryFromSqlite(paths.dataDir, telemetry);
    if (ollamaOnline && sourceItem.dependencies.includes('ollama')) {
      telemetry.vramMb = await sampleOllamaVramMb(run.settings.selectedModel);
    }
    telemetry.ramMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    item.telemetry = telemetry;
    item.artifacts = collectArtifactsFromDir(itemArtifactsDir, paths.artifactsDir, itemKey);

    if (childResult.cancelled) {
      item.status = 'cancelled';
      item.reason = 'Скасовано користувачем.';
      return item.status;
    }

    if (childResult.timedOut) {
      item.status = 'timeout';
      item.reason = `Перевищено таймаут (${Math.round(timeoutMs / 1000)} с).`;
      item.error = {
        message: item.reason,
        file: sourceItem.filePath,
        line: null,
        column: null,
        stack: childResult.combinedOutput.slice(-2000) || null,
        expected: null,
        actual: null,
      };
      return item.status;
    }

    if (sourceItem.kind === 'vitest') {
      this.applyVitestResult(item, sourceItem, jsonOutPath, childResult);
      return item.status;
    }

    if (sourceItem.kind === 'playwright') {
      this.applyPlaywrightResult(item, sourceItem, jsonOutPath, childResult);
      return item.status;
    }

    if (sourceItem.kind === 'benchmark') {
      this.applyBenchmarkResult(item, sourceItem, childResult);
      return item.status;
    }

    if (childResult.exitCode === 0) {
      item.status = 'passed';
    } else {
      item.status = 'failed';
      const msg = childResult.stderr.trim() || childResult.stdout.trim() || `Код виходу ${childResult.exitCode}`;
      const loc = parseLocationFromText(msg);
      item.error = {
        message: msg.split(/\r?\n/u)[0] ?? msg,
        file: loc.file ?? sourceItem.filePath,
        line: loc.line,
        column: loc.column,
        stack: msg.slice(-3000),
        expected: null,
        actual: null,
      };
    }
    return item.status;
  }

  private applyVitestResult(
    item: RunItemRecord,
    sourceItem: TestCaseItem,
    jsonOutPath: string,
    childResult: { exitCode: number | null; stdout: string; stderr: string; combinedOutput: string }
  ): void {
    if (existsSync(jsonOutPath)) {
      try {
        const parsed = JSON.parse(readFileSync(jsonOutPath, 'utf8')) as VitestJsonReport;
        const assertions = (parsed.testResults ?? []).flatMap((tr) =>
          (tr.assertionResults ?? []).map((ar) => ({ ...ar, fileName: tr.name ?? sourceItem.filePath }))
        );
        const matched = assertions.filter(
          (a) => a.title === sourceItem.testName || a.fullName?.includes(sourceItem.testName)
        );
        const targetList = matched.length > 0 ? matched : assertions;

        if (targetList.length === 0) {
          if (childResult.exitCode !== 0) {
            item.status = 'failed';
            const suiteError = parsed.testResults?.[0]?.message || childResult.combinedOutput;
            const loc = parseLocationFromText(suiteError);
            item.error = {
              message: suiteError.split(/\r?\n/u)[0] ?? 'Помилка виконання Vitest.',
              file: loc.file ?? sourceItem.filePath,
              line: loc.line,
              column: loc.column,
              stack: suiteError.slice(-3000),
              expected: null,
              actual: null,
            };
          } else {
            item.status = 'skipped';
            item.reason = 'Vitest не виконав жодного тесту за заданим фільтром.';
          }
          return;
        }

        const failedAssertion = targetList.find((a) => a.status === 'failed');
        if (failedAssertion) {
          item.status = 'failed';
          const rawMsg = (failedAssertion.failureMessages ?? []).join('\n') || 'Тест завершився помилкою.';
          const loc = parseLocationFromText(rawMsg);
          const diff = extractExpectedActual(rawMsg);
          item.error = {
            message: rawMsg.split(/\r?\n/u)[0] ?? rawMsg,
            file: loc.file ?? sourceItem.filePath,
            line: failedAssertion.location?.line ?? loc.line,
            column: failedAssertion.location?.column ?? loc.column,
            stack: rawMsg.slice(-3000),
            expected: diff.expected,
            actual: diff.actual,
          };
          return;
        }

        const allSkipped = targetList.every(
          (a) => a.status === 'skipped' || a.status === 'pending' || a.status === 'todo'
        );
        if (allSkipped) {
          item.status = 'skipped';
          item.reason = 'Тест пропущено (test.skip або відсутній прапорець середовища).';
          return;
        }

        if (childResult.exitCode === 0 && targetList.some((a) => a.status === 'passed')) {
          item.status = 'passed';
          return;
        }
      } catch {
      }
    }

    if (childResult.exitCode === 0) {
      item.status = 'skipped';
      item.reason = 'Відсутній структурований JSON-звіт Vitest; виконання не підтверджено.';
      return;
    }
    item.status = 'failed';
    const raw = childResult.combinedOutput.trim() || `Vitest завершився з кодом ${childResult.exitCode}`;
    const loc = parseLocationFromText(raw);
    item.error = {
      message: raw.split(/\r?\n/u)[0] ?? raw,
      file: loc.file ?? sourceItem.filePath,
      line: loc.line,
      column: loc.column,
      stack: raw.slice(-3000),
      expected: null,
      actual: null,
    };
  }

  private applyPlaywrightResult(
    item: RunItemRecord,
    sourceItem: TestCaseItem,
    jsonOutPath: string,
    childResult: { exitCode: number | null; combinedOutput: string }
  ): void {
    if (existsSync(jsonOutPath)) {
      try {
        const parsed = JSON.parse(readFileSync(jsonOutPath, 'utf8')) as {
          suites?: PlaywrightSuite[];
          errors?: Array<{ message?: string; stack?: string }>;
        };
        const specs = collectPlaywrightSpecs(parsed.suites);
        const matchedSpecs = specs.filter((spec) => spec.title === sourceItem.testName);
        const targetSpecs = matchedSpecs.length > 0 ? matchedSpecs : specs;
        const results = targetSpecs.flatMap((spec) =>
          (spec.tests ?? []).flatMap((t) => (t.results ?? []).map((r) => ({ ...r, spec })))
        );

        if (results.length === 0) {
          if (childResult.exitCode !== 0 || (parsed.errors && parsed.errors.length > 0)) {
            item.status = 'failed';
            const msg = parsed.errors?.[0]?.message || childResult.combinedOutput;
            item.error = {
              message: msg.split(/\r?\n/u)[0] ?? 'Помилка Playwright.',
              file: sourceItem.filePath,
              line: null,
              column: null,
              stack: (parsed.errors?.[0]?.stack ?? msg).slice(-3000),
              expected: null,
              actual: null,
            };
          } else {
            item.status = 'skipped';
            item.reason = 'Playwright не запустив жодного сценарію.';
          }
          return;
        }

        const timedOut = results.find((r) => r.status === 'timedOut');
        if (timedOut) {
          item.status = 'timeout';
          item.reason = 'Playwright зафіксував перевищення часу тесту.';
          item.error = {
            message: timedOut.error?.message ?? item.reason,
            file: timedOut.spec.file ?? sourceItem.filePath,
            line: timedOut.spec.line ?? null,
            column: timedOut.spec.column ?? null,
            stack: timedOut.error?.stack ?? null,
            expected: null,
            actual: null,
          };
          return;
        }

        const failed = results.find((r) => r.status === 'failed' || r.status === 'interrupted');
        if (failed || childResult.exitCode !== 0) {
          item.status = 'failed';
          const msg = failed?.error?.message || childResult.combinedOutput || 'Playwright test failed';
          const diff = extractExpectedActual(msg);
          item.error = {
            message: msg.split(/\r?\n/u)[0] ?? msg,
            file: failed?.spec.file ?? sourceItem.filePath,
            line: failed?.spec.line ?? null,
            column: failed?.spec.column ?? null,
            stack: (failed?.error?.stack ?? msg).slice(-3000),
            expected: diff.expected,
            actual: diff.actual,
          };
          return;
        }

        if (results.every((r) => r.status === 'skipped')) {
          item.status = 'skipped';
          item.reason = 'Сценарій Playwright пропущено (test.skip).';
          return;
        }

        if (results.some((r) => r.status === 'passed')) {
          item.status = 'passed';
          return;
        }
      } catch {
      }
    }

    if (childResult.exitCode === 0) {
      item.status = 'skipped';
      item.reason = 'Відсутній JSON-звіт Playwright.';
      return;
    }
    item.status = 'failed';
    item.error = {
      message: childResult.combinedOutput.split(/\r?\n/u)[0] ?? 'Помилка Playwright.',
      file: sourceItem.filePath,
      line: null,
      column: null,
      stack: childResult.combinedOutput.slice(-3000),
      expected: null,
      actual: null,
    };
  }

  private applyBenchmarkResult(
    item: RunItemRecord,
    sourceItem: TestCaseItem,
    childResult: { exitCode: number | null; combinedOutput: string }
  ): void {
    const lines = childResult.combinedOutput.split(/\r?\n/u);
    for (const line of lines) {
      const idx = line.indexOf('CONTINUUM_BENCHMARK_RESULT');
      if (idx < 0) continue;
      const start = line.indexOf('{', idx);
      if (start < 0) continue;
      try {
        const parsed = JSON.parse(line.slice(start)) as {
          passed?: boolean;
          planStatus?: string;
          planError?: string | null;
          checks?: BenchmarkCheckResult[];
        };
        if (Array.isArray(parsed.checks)) {
          item.benchmarkChecks = parsed.checks;
        }
        if (parsed.passed && childResult.exitCode === 0) {
          item.status = 'passed';
        } else {
          item.status = 'failed';
          const failedChecks = (parsed.checks ?? []).filter((c) => !c.passed).map((c) => c.title);
          const msg =
            failedChecks.length > 0
              ? `Не пройдено незалежні перевірки: ${failedChecks.join('; ')}`
              : parsed.planError || `Статус плану: ${parsed.planStatus ?? 'unknown'}`;
          item.error = {
            message: msg,
            file: sourceItem.filePath,
            line: null,
            column: null,
            stack: childResult.combinedOutput.slice(-3000),
            expected: 'Усі незалежні перевірки пройдені (passed)',
            actual: msg,
          };
        }
        return;
      } catch {
      }
    }

    item.status = 'failed';
    item.error = {
      message: childResult.combinedOutput.split(/\r?\n/u)[0] ?? 'Помилка виконання бенчмарку.',
      file: sourceItem.filePath,
      line: null,
      column: null,
      stack: childResult.combinedOutput.slice(-3000),
      expected: null,
      actual: null,
    };
  }

  private spawnWithTimeout(
    run: RunRecord,
    paths: RunPaths,
    itemId: string,
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    timeoutMs: number
  ): Promise<{
    exitCode: number | null;
    stdout: string;
    stderr: string;
    combinedOutput: string;
    timedOut: boolean;
    cancelled: boolean;
  }> {
    return new Promise((resolveRun) => {
      const child = spawn(command, args, {
        cwd: this.rootDir,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.activeChild = child;

      let stdout = '';
      let stderr = '';
      let combinedOutput = '';
      let timedOut = false;
      let settled = false;

      const timer = setTimeout(() => {
        timedOut = true;
        void terminateChildTree(child);
      }, timeoutMs);

      const handleChunk = (stream: 'stdout' | 'stderr', chunk: Buffer) => {
        const text = chunk.toString('utf8');
        if (stream === 'stdout') stdout += text;
        else stderr += text;
        combinedOutput += text;
        for (const line of text.split(/\r?\n/u)) {
          if (line.trim().length > 0) {
            this.pushLog(run, paths, itemId, stream, line);
          }
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => handleChunk('stdout', chunk));
      child.stderr?.on('data', (chunk: Buffer) => handleChunk('stderr', chunk));

      const finish = (exitCode: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.activeChild === child) {
          this.activeChild = null;
        }
        resolveRun({
          exitCode,
          stdout,
          stderr,
          combinedOutput,
          timedOut,
          cancelled: this.cancelRequested && !timedOut,
        });
      };

      child.once('error', (error: Error) => {
        const msg = error.message;
        stderr += `\n${msg}`;
        combinedOutput += `\n${msg}`;
        this.pushLog(run, paths, itemId, 'stderr', msg);
        finish(1);
      });

      child.once('close', (code) => {
        finish(code);
      });
    });
  }
}

export type { TestErrorDetail, TestStatus };
