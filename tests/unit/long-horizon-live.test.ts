import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fullWorkspacePermissions } from '../../src/contracts';
import type { PlanEvent } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { Runtime } from '../../src/main/runtime';
import { ProcessManager } from '../../src/main/terminal';
import { pickWorkspace } from '../../src/main/workspaces';
import { recordAgentEvidence } from '../test-evidence';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';

describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Live Long-Horizon Execution через qwen3.5:9b', () => {
  it('Виконує багатокрокове завдання з автоматичним розбиттям, контролем токенів понад context=4096 і фінальною перевіркою', async () => {
    const dir = tempDir('live-lh-full-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'lh-app', version: '1.0.0', type: 'module', scripts: { test: 'node --test' } }, null, 2));
    writeFileSync(join(dir, 'README.md'), '# lh-app\n');

    const store = new Store(join(dir, 'continuum.sqlite'));
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    store.settings({
      ...store.settings(),
      model: testModel,
      context: 4096,
      tokens: 768,
      temperature: 0,
      thinking: false,
      maxIterations: 15,
      maxTaskSeconds: 300,
      maxTaskTokens: 200000,
      maxToolCalls: 80,
      maxStageRetries: 3,
    });

    const pm = new ProcessManager(() => undefined);
    const planEvents: PlanEvent[] = [];
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, async () => true, () => undefined, pm, undefined, event => planEvents.push(event));

    try {
      const chat = runtime.chat(space.id, 'Довготривалий тест');
      const prompt = [
        'Реалізуй у цьому проєкті невелику бібліотеку обробки тексту:',
        '1. Створи файл src/parser.js і експортуй parseKeyValue(line). Поверни об’єкт { key, value }. Розділяй рядок за першим знаком "=" і застосуй trim() до ключа й значення. Решту знаків "=" залишай у значенні. Для рядка без "=" функція має повернути null.',
        '2. Створи файл src/formatter.js і експортуй у ньому функцію formatPair(key, value), яка повертає рядок "[key]: value" у верхньому регістрі для key.',
        '3. Створи файл tests/app.test.js з тестами на node:test та node:assert/strict для обох функцій.',
        '4. Онови README.md коротким описом функцій та запусти npm test, щоб переконатися, що тести проходять.',
      ].join('\n');

      await runtime.send(chat.id, prompt, [], { forcePlan: true });

      const plans = runtime.plans(chat.id);
      recordAgentEvidence('Багатоетапне виконання', runtime.runs(chat.id), plans);
      expect(plans.length).toBe(1);
      const plan = plans[0];
      expect(plan.originalPrompt).toBe(prompt);
      expect(plan.stages.length).toBeGreaterThanOrEqual(2);
      expect(plan.checkpoints.length).toBeGreaterThanOrEqual(1);
      expect(plan.metrics.totalTokens).toBeGreaterThan(4096);
      expect(plan.finalVerification, plan.error ?? 'Фінальна перевірка плану').toBeDefined();
      expect(plan.criteria?.filter(c => c.mandatory && c.status !== 'verified')).toEqual([]);
      expect(plan.finalVerification?.passed, 'Фінальна перевірка підтвердила критерії').toBe(true);
      expect(planEvents.length).toBeGreaterThan(1);
      console.info(
        'LH_LIVE_METRICS',
        JSON.stringify({
          stages: plan.stages.length,
          checkpoints: plan.checkpoints.length,
          compactions: plan.metrics.compactions,
          totalTokens: plan.metrics.totalTokens,
          promptTokens: plan.metrics.promptTokens,
          outputTokens: plan.metrics.outputTokens,
          toolCalls: plan.metrics.toolCalls,
          finalPassed: plan.finalVerification?.passed,
        }),
      );

      expect(existsSync(join(dir, 'src/parser.js'))).toBe(true);
      expect(existsSync(join(dir, 'src/formatter.js'))).toBe(true);
      expect(existsSync(join(dir, 'tests/app.test.js'))).toBe(true);
      const readme = readFileSync(join(dir, 'README.md'), 'utf8');
      expect(readme.length).toBeGreaterThan(10);

      const testOut = execFileSync(process.execPath, ['--test'], { cwd: dir, encoding: 'utf8' });
      expect(testOut).toMatch(/pass\s+[1-9]/iu);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 300000);

  it('Відновлює перерваний план після перезапуску та завершує його без дублювання незворотної дії', async () => {
    const dir = tempDir('live-lh-recovery-');
    const dbPath = join(dir, 'continuum.sqlite');
    const project = join(dir, 'project');
    mkdirSync(join(project, 'src'), { recursive: true });
    mkdirSync(join(project, 'tests'), { recursive: true });
    writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'recovery-app', type: 'module', scripts: { test: 'node --test' } }, null, 2));
    writeFileSync(join(project, 'src/base.js'), 'export function baseSum(a, b) { return a + b; }\n');

    const store1 = new Store(dbPath);
    const space = store1.put('workspaces', { ...pickWorkspace(project), mode: 'full', permissions: fullWorkspacePermissions(true) });
    store1.settings({
      ...store1.settings(),
      model: testModel,
      context: 3072,
      tokens: 768,
      temperature: 0,
      thinking: false,
      maxTaskSeconds: 200,
      maxTaskTokens: 24000,
    });
    const rt1 = new Runtime(store1, () => undefined, () => undefined, () => undefined);
    const chat = rt1.chat(space.id, 'Відновлення після перезапуску');
    const planId = '99999999-1111-4111-8111-999999999999';
    store1.put('plans', {
      id: planId,
      chatId: chat.id,
      messageId: '88888888-1111-4111-8111-888888888888',
      runId: '77777777-1111-4111-8111-777777777777',
      workspaceId: space.id,
      originalPrompt: '1. Базовий модуль src/base.js вже готовий.\n2. Створи тест tests/base.test.js для baseSum(2, 3) === 5 та запусти npm test.',
      requirements: ['Зберегти src/base.js', 'Створити tests/base.test.js і запустити npm test'],
      acceptanceCriteria: ['node --test проходить'],
      status: 'running',
      currentStageId: 'stage_tests',
      stages: [
        {
          id: 'stage_base',
          index: 0,
          title: 'Базовий модуль',
          objective: 'Створити src/base.js',
          dependsOn: [],
          acceptanceCriteria: ['src/base.js створено'],
          status: 'completed',
          attempts: 1,
          maxAttempts: 3,
          verified: true,
          modifiedFiles: ['src/base.js'],
          errors: [],
          decisions: [],
          resultSummary: 'Готово',
        },
        {
          id: 'stage_tests',
          index: 1,
          title: 'Тести та перевірка',
          objective: 'Створити файл tests/base.test.js із тестом на node:test для baseSum з файлу ../src/base.js і запустити npm test',
          dependsOn: ['stage_base'],
          acceptanceCriteria: ['tests/base.test.js створено', 'npm test завершився з кодом 0'],
          status: 'running',
          attempts: 0,
          maxAttempts: 3,
          verified: false,
          modifiedFiles: [],
          errors: [],
          decisions: [],
        },
      ],
      checkpoints: [],
      decisions: [],
      modifiedFiles: ['src/base.js'],
      irreversibleActions: [{ tool: 'terminal_run', target: 'git commit -m base', at: Date.now() - 5000, stageId: 'stage_base' }],
      metrics: {
        startedAt: Date.now() - 5000,
        elapsedMs: 5000,
        promptTokens: 300,
        outputTokens: 100,
        totalTokens: 400,
        modelCalls: 1,
        toolCalls: 1,
        compactions: 0,
        retries: 0,
        lastContextWindow: 3072,
        lastPromptTokens: 300,
      },
      budgets: { maxTaskSeconds: 200, maxTaskTokens: 24000, maxToolCalls: 40, maxStageRetries: 2, maxModelCalls: 24 },
      updatedAt: Date.now() - 5000,
    });
    rt1.shutdown();
    await rt1.idle();
    store1.db.close();

    const store2 = new Store(dbPath);
    const pm = new ProcessManager(() => undefined);
    const rt2 = new Runtime(store2, () => undefined, () => undefined, () => undefined, async () => true, () => undefined, pm);

    try {
      const recovered = rt2.reconcileInterruptedPlans();
      expect(recovered).toHaveLength(1);
      expect(recovered[0].status).toBe('paused');
      expect(recovered[0].checkpoints.at(-1)?.reason).toBe('recovery');

      await rt2.resumePlan(planId);
      const updated = rt2.plans(chat.id)[0];
      expect(updated.status).toBe('completed');
      expect(updated.finalVerification?.passed).toBe(true);
      expect(updated.irreversibleActions).toHaveLength(1);
      expect(existsSync(join(project, 'src/base.js'))).toBe(true);
      expect(existsSync(join(project, 'tests/base.test.js'))).toBe(true);

      const testOut = execFileSync(process.execPath, ['--test'], { cwd: project, encoding: 'utf8' });
      expect(testOut).toContain('pass 1');
    } finally {
      pm.stopAll();
      rt2.shutdown();
      await rt2.idle();
      store2.db.close();
    }
  }, 180000);
});
