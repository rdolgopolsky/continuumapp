import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fullWorkspacePermissions, settingsSchema } from '../../src/contracts';
import type { AgentOperation, ExecutionPlan, PlanEvent } from '../../src/contracts';
import { ContextBudgetManager, estimateTokens } from '../../src/main/context-budget';
import { Store } from '../../src/main/database';
import * as ollama from '../../src/main/ollama';
import {
  createCheckpoint,
  gitCommitIssue,
  gitHeadEvidence,
  inspectRecoveryState,
  isIrreversibleTool,
  nextReadyStage,
  planTestIssue,
  requestedFileIssues,
  tapTestIssue,
  shouldUseLongHorizonPlan,
  verifyStageEvidence,
} from '../../src/main/plan-engine';
import { Runtime } from '../../src/main/runtime';
import { pickWorkspace } from '../../src/main/workspaces';

it('вимагає повторної перевірки після помилки тестів або нової зміни коду',() => {
  const op:AgentOperation = {operationId:'test',taskId:'task',messageId:'message',correlationId:'run',
    tool:'terminal_run',target:'npm test',label:'Тести',startedAt:1,status:'completed'};
  const edit:AgentOperation = {...op,tool:'workspace_apply_patch',change:{path:'src/index.js',kind:'edit',added:1,removed:1}};
  expect(planTestIssue('Запусти npm test',[])).toContain('Потрібен');
  expect(planTestIssue('Виправ проєкт',[{...op,status:'failed'}])).toContain('помилкою');
  expect(planTestIssue('Запусти npm test',[op,edit])).toContain('Повтори запуск');
  expect(planTestIssue('Запусти npm test',[op,edit,op])).toBeUndefined();
  expect(tapTestIssue('npm test','TAP version 13\nnot ok 1 - suite\n# tests 0\n# fail 0')).toContain('невдалі');
  expect(tapTestIssue('node --test','TAP version 13\nnot ok 1 - optional # TODO\n# tests 1')).toBeUndefined();
});

it('перевіряє окремо фактичний коміт і кожен явно перелічений файл', () => {
  const operation: AgentOperation = { operationId: 'commit', taskId: 'task', messageId: 'message', correlationId: 'run',
    tool: 'terminal_run', label: 'Git', startedAt: 1, status: 'completed' };
  const prompt = 'Зроби перший коміт.';
  expect(gitCommitIssue(prompt, [{ ...operation, target: 'git init' }])).toContain('Git-коміт');
  const initialized = { ...operation, target: 'git init', command: { cwd: '.', exitCode: 0 } };
  expect(gitCommitIssue(prompt, [initialized])).toContain('Додай дозволені файли через git add');
  expect(gitCommitIssue(prompt, [initialized, { ...initialized, target: 'git add .' }])).toContain('git add виконано');
  expect(gitCommitIssue(prompt, [{ ...operation, target: 'git commit --dry-run' }])).toContain('Git-коміт');
  const commit = { ...operation, target: 'git commit -m Init' };
  expect(gitCommitIssue(prompt, [commit])).toContain('Підтвердь новий HEAD');
  expect(gitCommitIssue(prompt, [{ ...commit, result: gitHeadEvidence(commit.target, '[main (root-commit) 12a34bc] Init\n 2 files changed') }])).toBeUndefined();
  expect(gitCommitIssue('Що робить git commit?', [])).toBeUndefined();
  expect(requestedFileIssues('Створи три файли:\n- ui.html (розмітка)\n- src/ui.scss (стилі)\n- ui.js (дія)', ['component/ui.html', 'src\\ui.scss']))
    .toEqual(['Підтвердити створення або збереження файлу ui.js']);
});

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

describe('Long-Horizon Execution & Context Management', () => {
  it('ContextBudgetManager точно оцінює кирилицю/код, калібрується за Ollama та зберігає originalPrompt при стисканні', () => {
    const settings = settingsSchema.parse({ context: 2048, tokens: 512, thinking: false });
    const manager = new ContextBudgetManager(settings, false);

    const cyrillicTokens = estimateTokens('Привіт, створи модуль обробки даних та протестуй його.');
    const codeTokens = estimateTokens('export function sum(a: number, b: number) { return a + b; }');
    expect(cyrillicTokens).toBeGreaterThan(10);
    expect(codeTokens).toBeGreaterThan(10);

    manager.observeUsage(200, 260, 80);
    expect(manager.currentScale).toBeGreaterThan(1);

    const longText = 'A'.repeat(4000);
    const trimmed = manager.trimToolOutput(longText, 120);
    expect(trimmed.length).toBeLessThan(longText.length);
    expect(trimmed).toContain('скорочено');

    const prompt = 'Оригінальний великий запит з вимогою зберегти кожен пункт 1, 2, 3 без втрат.';
    const plan: ExecutionPlan = {
      id: 'p1',
      chatId: 'c1',
      messageId: 'm1',
      runId: 'r1',
      workspaceId: 'w1',
      originalPrompt: prompt,
      requirements: ['Вимога 1', 'Вимога 2'],
      acceptanceCriteria: ['Критерій 1'],
      status: 'running',
      currentStageId: 's2',
      stages: [
        {
          id: 's1',
          index: 0,
          title: 'Етап 1',
          objective: 'Перший крок',
          dependsOn: [],
          acceptanceCriteria: ['Готово'],
          status: 'completed',
          attempts: 1,
          maxAttempts: 3,
          verified: true,
          modifiedFiles: ['a.js'],
          errors: [],
          decisions: [],
          resultSummary: 'Створено a.js',
        },
        {
          id: 's2',
          index: 1,
          title: 'Етап 2',
          objective: 'Другий крок',
          dependsOn: ['s1'],
          acceptanceCriteria: ['Протестовано'],
          status: 'running',
          attempts: 1,
          maxAttempts: 3,
          verified: false,
          modifiedFiles: [],
          errors: [],
          decisions: [],
        },
      ],
      checkpoints: [],
      decisions: ['Використано ESM'],
      modifiedFiles: ['a.js'],
      irreversibleActions: [],
      metrics: {
        startedAt: Date.now(),
        elapsedMs: 1000,
        promptTokens: 300,
        outputTokens: 120,
        totalTokens: 420,
        modelCalls: 2,
        toolCalls: 2,
        compactions: 0,
        retries: 0,
        lastContextWindow: 2048,
        lastPromptTokens: 300,
      },
      budgets: { maxTaskSeconds: 300, maxTaskTokens: 16384, maxToolCalls: 60, maxStageRetries: 2, maxModelCalls: 30 },
      updatedAt: Date.now(),
    };
    const cp = createCheckpoint(undefined, plan, 's1', 'context_budget', 'Продовжити етап 2');
    const compacted = manager.buildCompactedContext({
      systemPrompt: 'Системна інструкція',
      originalPrompt: prompt,
      plan,
      checkpoint: cp,
      activeStage: plan.stages[1],
      recentNotes: ['workspace_create_file(a.js) -> +5 рядків'],
    });
    expect(compacted).toHaveLength(2);
    expect(compacted[1].content).toContain(prompt);
    expect(compacted[1].content).toContain('Вимога 1');
    expect(compacted[1].content).toContain('Етап 2');

    const hugeHistory = [
      { role: 'system', content: 'Системна інструкція' },
      { role: 'user', content: 'X'.repeat(3500) },
    ];
    expect(manager.shouldCompact(hugeHistory)).toBe(true);
  });

  it('PlanEngine перевіряє реальні результати етапу, контрольні точки та стан файлів при відновленні', () => {
    const dir = tempDir('plan-engine-');
    const store = new Store(':memory:');
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    const settings = settingsSchema.parse({ context: 2048, tokens: 512 });

    expect(shouldUseLongHorizonPlan('Коротке питання: що таке Git?', space, settings)).toBe(false);
    expect(shouldUseLongHorizonPlan('1. Створити файл a.js\n2. Написати тести й запустити npm test', space, settings)).toBe(true);

    expect(isIrreversibleTool('terminal_run', { executable: 'git', args: ['commit', '-m', 'init'] }).irreversible).toBe(true);
    expect(isIrreversibleTool('workspace_read', { path: 'a.js' }).irreversible).toBe(false);

    const stage = {
      id: 's1',
      index: 0,
      title: 'Створення модуля',
      objective: 'Створити файл module.js',
      dependsOn: [],
      acceptanceCriteria: ['Файл module.js існує'],
      status: 'running' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: ['module.js'],
      errors: [],
      decisions: [],
    };
    const emptyCheck = verifyStageEvidence(space, stage, [], new Map());
    expect(emptyCheck.passed).toBe(false);
    expect(emptyCheck.errors.some(e => e.includes('відсутній на диску'))).toBe(true);

    writeFileSync(join(dir, 'module.js'), 'export const value = 42;\n');
    const ops = [
      {
        operationId: 'op1',
        taskId: 'p1',
        messageId: 'm1',
        correlationId: 'c1',
        tool: 'workspace_create_file',
        label: 'Створює файл',
        target: 'module.js',
        status: 'completed' as const,
        startedAt: Date.now() - 10,
        finishedAt: Date.now(),
        durationMs: 10,
        result: '+1 рядків',
      },
    ];
    const okCheck = verifyStageEvidence(space, stage, ops, new Map());
    expect(okCheck.passed).toBe(true);

    const plan: ExecutionPlan = {
      id: 'plan-1',
      chatId: 'chat-1',
      messageId: 'msg-1',
      runId: 'run-1',
      workspaceId: space.id,
      originalPrompt: 'Повний запит',
      requirements: ['Файл module.js'],
      acceptanceCriteria: ['Працює'],
      status: 'running',
      currentStageId: 's2',
      stages: [
        { ...stage, status: 'completed', verified: true },
        { ...stage, id: 's2', index: 1, title: 'Етап 2', dependsOn: ['s1'], status: 'pending', modifiedFiles: [] },
      ],
      checkpoints: [],
      decisions: [],
      modifiedFiles: ['module.js'],
      irreversibleActions: [],
      metrics: {
        startedAt: Date.now(),
        elapsedMs: 100,
        promptTokens: 50,
        outputTokens: 20,
        totalTokens: 70,
        modelCalls: 1,
        toolCalls: 1,
        compactions: 0,
        retries: 0,
        lastContextWindow: 2048,
        lastPromptTokens: 50,
      },
      budgets: { maxTaskSeconds: 300, maxTaskTokens: 16384, maxToolCalls: 60, maxStageRetries: 2, maxModelCalls: 30 },
      updatedAt: Date.now(),
    };
    expect(nextReadyStage(plan)?.id).toBe('s2');

    const cp = createCheckpoint(space, plan, 's1', 'stage_complete', 'Далі етап 2');
    expect(cp.modifiedFiles[0].hash).toBeTruthy();
    plan.checkpoints.push(cp);

    const healthyRecovery = inspectRecoveryState(space, plan);
    expect(healthyRecovery.missingFiles).toHaveLength(0);

    writeFileSync(join(dir, 'module.js'), 'export const value = 99;\n');
    const changedRecovery = inspectRecoveryState(space, plan);
    expect(changedRecovery.changedFiles).toContain('module.js');
    store.db.close();
  });

  it('Runtime виконує план із стисканням контексту, відновлює після перезапуску та ізолює автономність', async () => {
    const dir = tempDir('runtime-lh-');
    const dbPath = join(dir, 'state.sqlite');
    const project = join(dir, 'proj');
    mkdirSync(project);

    const store1 = new Store(dbPath);
    const space = store1.put('workspaces', { ...pickWorkspace(project), mode: 'full', background: 0, permissions: fullWorkspacePermissions(true) });
    store1.settings({ ...store1.settings(), context: 2048, tokens: 512, maxTaskTokens: 32000, maxStageRetries: 1, autonomous: false });

    const planEvents: PlanEvent[] = [];
    const runtime1 = new Runtime(
      store1,
      () => undefined,
      () => undefined,
      () => undefined,
      async () => true,
      () => undefined,
      undefined,
      undefined,
      event => planEvents.push(event),
    );
    const chat = runtime1.chat(space.id, 'Довгий план');

    const originalPrompt = '1. Створити файл alpha.js\n2. Створити файл beta.js і перевірити його';
    const seedPlan: ExecutionPlan = {
      id: '11111111-1111-4111-8111-111111111111',
      chatId: chat.id,
      messageId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      workspaceId: space.id,
      originalPrompt,
      requirements: ['Створити alpha.js', 'Створити beta.js'],
      acceptanceCriteria: ['Обидва файли існують'],
      status: 'running',
      currentStageId: 'stage_1',
      stages: [
        {
          id: 'stage_1',
          index: 0,
          title: 'Етап 1',
          objective: 'Створити alpha.js',
          dependsOn: [],
          acceptanceCriteria: ['alpha.js існує'],
          status: 'completed',
          attempts: 1,
          maxAttempts: 2,
          verified: true,
          modifiedFiles: ['alpha.js'],
          errors: [],
          decisions: [],
          resultSummary: 'Створено alpha.js',
        },
        {
          id: 'stage_2',
          index: 1,
          title: 'Етап 2',
          objective: 'Створити beta.js',
          dependsOn: ['stage_1'],
          acceptanceCriteria: ['beta.js існує'],
          status: 'running',
          attempts: 0,
          maxAttempts: 2,
          verified: false,
          modifiedFiles: [],
          errors: [],
          decisions: [],
        },
      ],
      checkpoints: [],
      decisions: [],
      modifiedFiles: ['alpha.js'],
      irreversibleActions: [{ tool: 'terminal_run', target: 'git commit -m init', at: Date.now() - 1000, stageId: 'stage_1' }],
      metrics: {
        startedAt: Date.now() - 1000,
        elapsedMs: 1000,
        promptTokens: 400,
        outputTokens: 120,
        totalTokens: 520,
        modelCalls: 1,
        toolCalls: 1,
        compactions: 0,
        retries: 0,
        lastContextWindow: 2048,
        lastPromptTokens: 400,
      },
      budgets: { maxTaskSeconds: 300, maxTaskTokens: 32000, maxToolCalls: 40, maxStageRetries: 1, maxModelCalls: 24 },
      updatedAt: Date.now(),
    };
    writeFileSync(join(project, 'alpha.js'), 'export const alpha = 1;\n');
    store1.put('plans', seedPlan);
    runtime1.shutdown();
    await runtime1.idle();
    store1.db.close();

    const store2 = new Store(dbPath);
    const eventsAfterRestart: PlanEvent[] = [];
    const runtime2 = new Runtime(
      store2,
      () => undefined,
      () => undefined,
      () => undefined,
      async () => true,
      () => undefined,
      undefined,
      undefined,
      event => eventsAfterRestart.push(event),
    );

    const recovered = runtime2.reconcileInterruptedPlans();
    expect(recovered).toHaveLength(1);
    expect(recovered[0].status).toBe('paused');
    expect(recovered[0].checkpoints.at(-1)?.reason).toBe('recovery');

    vi.spyOn(ollama, 'models').mockResolvedValue([
      { name: 'qwen3.5:9b', digest: 'd1', capabilities: ['tools'] },
    ]);
    let callNum = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async (_settings, messages, _signal, _emit, req) => {
      callNum++;
      if (req?.format) {
        return {
          content: JSON.stringify({ passed: true, summary: 'Усі вимоги виконано', missingRequirements: [] }),
          calls: [],
          tokens: 40,
          promptTokens: 320,
          duration: 100,
        };
      }
      expect(messages.some(m => m.content.includes(originalPrompt))).toBe(true);
      if (callNum === 1) {
        return {
          content: '',
          calls: [{ function: { name: 'workspace_create_file', arguments: { path: 'beta.js', text: 'export const beta = 2;\n' } } }],
          tokens: 35,
          promptTokens: 900,
          duration: 100,
        };
      }
      return {
        content: 'Етап 2 виконано, beta.js створено.',
        calls: [],
        tokens: 30,
        promptTokens: 950,
        duration: 100,
      };
    });

    await runtime2.resumePlan(seedPlan.id);
    const finished = runtime2.plans(chat.id)[0];
    expect(finished.status).toBe('completed');
    expect(finished.finalVerification?.passed).toBe(true);
    expect(finished.modifiedFiles).toContain('beta.js');
    expect(finished.irreversibleActions).toHaveLength(1);
    expect(eventsAfterRestart.length).toBeGreaterThan(0);

    const pausedNoop = runtime2.pausePlan(finished.id);
    expect(pausedNoop.status).toBe('completed');

    vi.restoreAllMocks();
    runtime2.shutdown();
    await runtime2.idle();
    store2.db.close();
  });
});
