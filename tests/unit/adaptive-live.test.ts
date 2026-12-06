import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fullWorkspacePermissions } from '../../src/contracts';
import type { ActivityEvent, PlanEvent, Settings } from '../../src/contracts';
import { escalateAdaptiveParams } from '../../src/main/adaptive-params';
import { Store } from '../../src/main/database';
import { clearModelCapabilitiesCache, inspectModelCapabilities } from '../../src/main/ollama';
import { inspectResourceSnapshot } from '../../src/main/resources';
import { Runtime } from '../../src/main/runtime';
import { ProcessManager } from '../../src/main/terminal';
import { pickWorkspace } from '../../src/main/workspaces';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function createHarness(dir: string, override: Partial<Settings> = {}) {
  const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
  const store = new Store(join(dir, 'continuum.sqlite'));
  const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
  store.settings({
    ...store.settings(),
    model: testModel,
    adaptiveMode: 'auto',
    minContext: 4096,
    maxContext: 16384,
    maxOutputPerCall: 2048,
    minTemperature: 0.1,
    maxTemperature: 0.75,
    thinkingMode: 'auto',
    vramBudgetMb: 14336,
    allowCpuOffload: false,
    maxIterations: 15,
    maxTaskSeconds: 300,
    maxTaskTokens: 200000,
    maxToolCalls: 80,
    maxStageRetries: 2,
    ...override,
  });
  const pm = new ProcessManager(() => undefined);
  const activityEvents: ActivityEvent[] = [];
  const planEvents: PlanEvent[] = [];
  const runtime = new Runtime(
    store,
    () => undefined,
    () => undefined,
    () => undefined,
    async () => true,
    event => activityEvents.push(event),
    pm,
    undefined,
    event => planEvents.push(event),
  );
  return { store, space, runtime, pm, activityEvents, planEvents };
}

describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Live Adaptive Model Parameter Management (qwen3.5:9b)', () => {
  it('інспектує реальні можливості qwen3.5:9b та стан ресурсів Ollama /api/ps', async () => {
    const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
    clearModelCapabilitiesCache();
    const caps = await inspectModelCapabilities(testModel, true);
    expect(caps.name).toBe(testModel);
    expect(caps.toolsSupported).toBe(true);
    expect(caps.capabilities.length).toBeGreaterThan(0);

    const res = await inspectResourceSnapshot();
    expect(res.online).toBe(true);
    expect(res.ramTotalMb).toBeGreaterThan(1024);
    console.info('[ADAPTIVE_CAPABILITIES]', JSON.stringify({ caps, res }));
  });

  it('коректно підбирає компактний профіль для простого чату та аналіз файлів для читання проєкту', async () => {
    const dir = tempDir('live-adaptive-chat-files-');
    writeFileSync(join(dir, 'alpha.txt'), 'ALPHA_CODE=42\nservice=billing\n');
    writeFileSync(join(dir, 'beta.txt'), 'BETA_PORT=8089\ntimeout=30\n');
    writeFileSync(join(dir, 'gamma.txt'), 'GAMMA_MODE=strict\nretries=2\n');

    const { store, space, runtime, pm } = createHarness(dir);
    try {
      const chatSimple = runtime.chat(space.id, 'Простий чат');
      await runtime.send(chatSimple.id, 'Скільки буде 7 + 8? Відповідай одним числом.', []);
      const simpleRun = runtime.runs(chatSimple.id).at(-1);
      expect(simpleRun?.status).toBe('completed');
      expect(simpleRun?.adaptive?.currentProfile).toBe('chat');
      expect(simpleRun?.adaptive?.currentParams.contextWindow).toBe(6144);
      expect(simpleRun?.adaptive?.currentParams.thinking).toBe(false);
      expect(simpleRun?.adaptive?.actualOutputTokens).toBeGreaterThan(0);

      const chatFiles = runtime.chat(space.id, 'Аналіз файлів');
      await runtime.send(chatFiles.id, 'Прочитай файли alpha.txt, beta.txt та gamma.txt у просторі і назви значення ALPHA_CODE і BETA_PORT.', []);
      const fileRun = runtime.runs(chatFiles.id).at(-1);
      const reply = runtime.messages(chatFiles.id).at(-1)?.content ?? '';
      expect(fileRun?.status).toBe('completed');
      expect(fileRun?.adaptive?.currentProfile).toBe('file_analysis');
      expect(fileRun?.adaptive?.currentParams.contextWindow).toBeGreaterThanOrEqual(8192);
      expect(reply).toContain('42');
      expect(reply).toContain('8089');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 180000);

  it('виконує складну діагностику з адаптивним планом, кількома етапами і різними параметрами підзадач', async () => {
    const dir = tempDir('live-adaptive-diag-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'bugfix-demo', version: '1.0.0', type: 'module', scripts: { test: 'node --test' } }, null, 2));
    writeFileSync(
      join(dir, 'calc.js'),
      'export function sumPositive(values) {\n  return values.reduce((acc, n) => acc + n, 1);\n}\n',
    );
    writeFileSync(
      join(dir, 'calc.test.js'),
      'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { sumPositive } from "./calc.js";\ntest("sums positive numbers", () => {\n  assert.equal(sumPositive([2, 3, 5]), 10);\n});\n',
    );

    const { store, space, runtime, pm } = createHarness(dir);
    try {
      const chat = runtime.chat(space.id, 'Діагностика й план');
      await runtime.send(
        chat.id,
        [
          '1. Прочитай calc.js і calc.test.js та діагностуй, чому тест sumPositive не проходить.',
          '2. Виправ помилку у calc.js і додай тест на порожній масив [] у calc.test.js.',
          '3. Запусти npm test через terminal_run і переконайся, що всі тести проходять.',
        ].join('\n'),
        [],
        { forcePlan: true },
      );

      const plan = runtime.plans(chat.id).at(-1);
      const run = runtime.runs(chat.id).at(-1);
      expect(plan).toBeDefined();
      expect(plan?.status).toBe('completed');
      expect(plan?.adaptiveSummary).toBeDefined();
      expect((plan?.adaptiveChanges?.length ?? 0)).toBeGreaterThanOrEqual(1);
      expect(plan?.stages.every(s => Boolean(s.resolvedParams))).toBe(true);
      expect(run?.adaptive?.vramSource).toBe('ollama_ps');
      expect(run?.adaptive?.vramUsedMb).toBeGreaterThan(0);
      expect(readFileSync(join(dir, 'calc.js'), 'utf8')).toContain(', 0');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 240000);

  it('обробляє обрізання генерації, вузький ліміт контексту та жорсткі обмеження ручного режиму', async () => {
    const dir = tempDir('live-adaptive-bounds-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'bounds-demo', version: '1.0.0', type: 'module', scripts: { test: 'node -e "process.exit(0)"' } }, null, 2));
    writeFileSync(join(dir, 'notes.txt'), 'LINE1=OK\nLINE2=VERIFIED\n');

    const { store, space, runtime, pm } = createHarness(dir, {
      adaptiveMode: 'auto',
      minContext: 4096,
      maxContext: 4096,
      maxOutputPerCall: 256,
      thinkingMode: 'off',
    });
    try {
      const tightPlanChat = runtime.chat(space.id, 'Межа контексту');
      await runtime.send(
        tightPlanChat.id,
        [
          '1. Прочитай notes.txt і перевір рядки.',
          '2. Створи out.txt із вмістом OK та підтверди файл.',
        ].join('\n'),
        [],
        { forcePlan: true },
      );
      const tightPlan = runtime.plans(tightPlanChat.id).at(-1);
      expect(tightPlan?.originalPrompt).toContain('out.txt');
      expect(tightPlan?.stages.every(s => (s.resolvedParams?.contextWindow ?? 4096) <= 4096)).toBe(true);
      expect(existsSync(join(dir, 'out.txt'))).toBe(true);

      store.settings({
        ...store.settings(),
        adaptiveMode: 'manual',
        context: 4096,
        tokens: 384,
        temperature: 0,
        thinkingMode: 'off',
      });
      const manualChat = runtime.chat(space.id, 'Ручний режим');
      await runtime.send(manualChat.id, 'Повтори рівно слово: CONTINUUM_OK', []);
      const manualRun = runtime.runs(manualChat.id).at(-1);
      expect(manualRun?.adaptive?.mode).toBe('manual');
      expect(manualRun?.adaptive?.currentParams.contextWindow).toBe(4096);
      expect(manualRun?.adaptive?.currentParams.maxOutputTokens).toBe(384);
      expect(manualRun?.adaptive?.currentParams.temperature).toBe(0);
      expect(manualRun?.adaptive?.currentParams.thinking).toBe(false);

      const truncRes = escalateAdaptiveParams({
        current: {
          profile: 'simple_code',
          contextWindow: 4096,
          maxOutputTokens: 256,
          temperature: 0.25,
          thinking: false,
          toolCallBudget: 12,
          maxIterations: 8,
          timeoutSeconds: 120,
          recommendedSkills: [],
          memoryLimit: 6,
          requiredFiles: [],
          mode: 'auto',
          reason: 'Початковий',
          escalations: 0,
          clampedFields: [],
          vramAdjusted: false,
        },
        settings: { ...store.settings(), adaptiveMode: 'auto', minContext: 4096, maxContext: 8192, maxOutputPerCall: 1024 },
        trigger: 'truncated',
      });
      expect(truncRes.action).toBe('escalated');
      expect(truncRes.params.maxOutputTokens).toBeGreaterThan(256);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 240000);

  it('порівнює фіксовані та адаптивні параметри на однакових завданнях і логує фактичні метрики', async () => {
    const fixedDir = tempDir('live-bench-fixed-');
    const adaptiveDir = tempDir('live-bench-adaptive-');
    for (const d of [fixedDir, adaptiveDir]) {
      writeFileSync(join(d, 'package.json'), JSON.stringify({ name: 'bench', version: '1.0.0', type: 'module', scripts: { test: 'node --test' } }, null, 2));
      writeFileSync(join(d, 'math.js'), 'export function multiply(a, b) {\n  return a + b;\n}\n');
      writeFileSync(join(d, 'math.test.js'), 'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { multiply } from "./math.js";\ntest("mul", () => {\n  assert.equal(multiply(6, 7), 42);\n});\n');
    }

    const runSuite = async (dir: string, mode: 'manual' | 'auto') => {
      const h = createHarness(dir, mode === 'manual'
        ? {
            adaptiveMode: 'manual',
            context: 12288,
            tokens: 1536,
            temperature: 0.65,
            thinkingMode: 'off',
            thinking: false,
          }
        : {
            adaptiveMode: 'auto',
            minContext: 4096,
            maxContext: 16384,
            maxOutputPerCall: 2048,
            minTemperature: 0.1,
            maxTemperature: 0.75,
            thinkingMode: 'auto',
          });
      const t0 = Date.now();
      try {
        const c1 = h.runtime.chat(h.space.id, 'Bench 1 ' + mode);
        await h.runtime.send(c1.id, 'Назви столицю України одним словом.', []);
        const r1 = h.runtime.runs(c1.id).at(-1);

        const c2 = h.runtime.chat(h.space.id, 'Bench 2 ' + mode);
        await h.runtime.send(c2.id, 'Прочитай math.js і math.test.js, виправ функцію multiply на a * b і запусти npm test через terminal_run.', []);
        const r2 = h.runtime.runs(c2.id).at(-1);
        const fixedOk = readFileSync(join(dir, 'math.js'), 'utf8').includes('*');
        const elapsedMs = Date.now() - t0;
        return {
          mode,
          elapsedMs,
          chatCtx: r1?.adaptive?.currentParams.contextWindow ?? 0,
          codeCtx: r2?.adaptive?.currentParams.contextWindow ?? 0,
          promptTokens: (r1?.adaptive?.actualPromptTokens ?? 0) + (r2?.adaptive?.actualPromptTokens ?? 0),
          outputTokens: (r1?.adaptive?.actualOutputTokens ?? 0) + (r2?.adaptive?.actualOutputTokens ?? 0),
          vramUsedMb: r2?.adaptive?.vramUsedMb ?? null,
          escalations: (r1?.adaptive?.escalations ?? 0) + (r2?.adaptive?.escalations ?? 0),
          fixedOk,
        };
      } finally {
        h.pm.stopAll();
        h.runtime.shutdown();
        await h.runtime.idle();
        h.store.db.close();
      }
    };

    const fixedMetrics = await runSuite(fixedDir, 'manual');
    const adaptiveMetrics = await runSuite(adaptiveDir, 'auto');
    console.info('[ADAPTIVE_BENCHMARK]', JSON.stringify({ fixedMetrics, adaptiveMetrics }));

    expect(fixedMetrics.fixedOk).toBe(true);
    expect(adaptiveMetrics.fixedOk).toBe(true);
    expect(adaptiveMetrics.chatCtx).toBeLessThan(fixedMetrics.chatCtx);
    expect(adaptiveMetrics.vramUsedMb).not.toBeNull();
  }, 300000);
});
