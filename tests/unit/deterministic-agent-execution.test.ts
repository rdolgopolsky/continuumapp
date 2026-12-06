import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fullWorkspacePermissions, permissionsForMode, settingsSchema } from '../../src/contracts';
import type { AgentOperation, ExecutionCriterion, ExecutionPlan } from '../../src/contracts';
import { ContextBudgetManager } from '../../src/main/context-budget';
import { Store } from '../../src/main/database';
import {
  evaluateExecutionCriteria,
  extractExecutionCriteria,
  probeLocalGitState,
  RepeatedErrorGuard,
} from '../../src/main/execution-criteria';
import * as ollama from '../../src/main/ollama';
import {
  checkStageDependencies,
  findProducerStageForMissingFile,
  reopenOrInsertRepairStage,
} from '../../src/main/plan-engine';
import { Runtime } from '../../src/main/runtime';
import { allocateTaskBudget, planCallAllowance, TaskBudgetStop } from '../../src/main/task-budget';
import { ProcessManager } from '../../src/main/terminal';
import { pickWorkspace } from '../../src/main/workspaces';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function setupRuntime(dir: string, perms = fullWorkspacePermissions(true), dbPath = ':memory:') {
  const store = new Store(dbPath);
  const space = store.put('workspaces', {
    ...pickWorkspace(dir),
    mode: 'full',
    permissions: perms,
  });
  const pm = new ProcessManager(() => undefined);
  const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, async () => true, () => undefined, pm);
  return { store, space, pm, runtime };
}

afterEach(() => {
  vi.restoreAllMocks();
  ollama.clearModelCapabilitiesCache();
});

describe('Deterministic Agent Execution Stabilization', () => {
  it('1. Модель повідомляє про завершення, хоча обов’язковий критерій не виконано', async () => {
    const dir = tempDir('det-1-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd1', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    vi.spyOn(ollama, 'complete').mockResolvedValue({
      content: 'Файл out.js успішно створено.',
      calls: [],
      tokens: 20,
      promptTokens: 200,
      duration: 50,
    });

    try {
      const chat = runtime.chat(space.id, 'Критерій 1');
      await runtime.send(chat.id, 'Створи файл out.js з функцією greet().', []);
      const run = runtime.runs(chat.id)[0];
      expect(run.status).toBe('failed');
      expect(run.stopReason).not.toBe('completed');
      expect(run.criteria?.some(c => c.target === 'out.js' && c.status !== 'verified')).toBe(true);
      expect(existsSync(join(dir, 'out.js'))).toBe(false);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('2. Модель виконує Git-коміт, але пропускає явно запитану локальну конфігурацію user.name та user.email', async () => {
    const dir = tempDir('det-2-');
    writeFileSync(join(dir, '.env'), 'SECRET=1\n');
    writeFileSync(join(dir, 'index.js'), 'export const x = 1;\n');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd2', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    let step = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async () => {
      step++;
      if (step === 1) {
        return {
          content: '',
          calls: [
            { function: { name: 'terminal_run', arguments: { executable: 'git', args: ['init'], cwd: '.' } } },
            { function: { name: 'workspace_create_file', arguments: { path: '.gitignore', text: '.env\n' } } },
          ],
          tokens: 30,
          promptTokens: 300,
          duration: 50,
        };
      }
      if (step === 2) {
        return {
          content: '',
          calls: [
            { function: { name: 'terminal_run', arguments: { executable: 'git', args: ['add', '.'], cwd: '.' } } },
            {
              function: {
                name: 'terminal_run',
                arguments: { executable: 'git', args: ['-c', 'user.name=Temp', '-c', 'user.email=temp@example.com', 'commit', '-m', 'init'], cwd: '.' },
              },
            },
          ],
          tokens: 30,
          promptTokens: 320,
          duration: 50,
        };
      }
      return { content: 'Коміт створено.', calls: [], tokens: 15, promptTokens: 340, duration: 40 };
    });

    try {
      const chat = runtime.chat(space.id, 'Git A');
      await runtime.send(
        chat.id,
        'Ініціалізуй Git, створи .gitignore з .env, налаштуй локально user.name і user.email у цьому репозиторії та зроби перший коміт.',
        [],
      );
      const run = runtime.runs(chat.id)[0];
      const gitState = probeLocalGitState(space);
      expect(gitState.headHash).toBeTruthy();
      expect(gitState.localUserName).toBeNull();
      expect(gitState.localUserEmail).toBeNull();
      expect(run.status).toBe('failed');
      expect(run.criteria?.find(c => c.id === 'git:local-user-name')?.status).not.toBe('verified');
      expect(run.criteria?.find(c => c.id === 'git:local-user-email')?.status).not.toBe('verified');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('3. Модель повторює невдалу команду з неіснуючою робочою директорією', async () => {
    const dir = tempDir('det-3-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd3', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    vi.spyOn(ollama, 'complete').mockResolvedValue({
      content: '',
      calls: [{ function: { name: 'terminal_run', arguments: { executable: 'git', args: ['status'], cwd: 'no-such-folder' } } }],
      tokens: 20,
      promptTokens: 240,
      duration: 40,
    });

    try {
      const chat = runtime.chat(space.id, 'Git C repeat');
      await runtime.send(chat.id, 'Перевір git status у проєкті та зроби коміт.', []);
      const run = runtime.runs(chat.id)[0];
      expect(run.status).toBe('failed');
      expect(run.stopReason).toBe('no_progress');
      const statusCalls = run.operations.filter(op => op.tool === 'terminal_run');
      expect(statusCalls.length).toBeLessThanOrEqual(4);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('4. Модель виправляє cwd після структурованої діагностики і завершує команду', async () => {
    const dir = tempDir('det-4-');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'cwd-fix', type: 'module', scripts: { test: 'node --test' } }));
    writeFileSync(join(dir, 'app.test.js'), 'import test from "node:test"; import assert from "node:assert/strict"; test("ok", () => assert.equal(1, 1));\n');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd4', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    let sawAvailableDirs = false;
    let call = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async (_s, messages) => {
      call++;
      if (call === 1) {
        return {
          content: '',
          calls: [{ function: { name: 'terminal_run', arguments: { executable: 'npm', args: ['test'], cwd: 'wrong-dir' } } }],
          tokens: 20,
          promptTokens: 240,
          duration: 40,
        };
      }
      if (call === 2) {
        const lastTool = messages.findLast(m => m.role === 'tool')?.content ?? '';
        sawAvailableDirs = lastTool.includes('"workspaceRoot":"."') && lastTool.includes('"availableDirectories"') && lastTool.includes('src');
        return {
          content: '',
          calls: [{ function: { name: 'terminal_run', arguments: { executable: 'npm', args: ['test'], cwd: '.' } } }],
          tokens: 20,
          promptTokens: 280,
          duration: 40,
        };
      }
      return { content: 'Тести успішно пройдено.', calls: [], tokens: 15, promptTokens: 300, duration: 30 };
    });

    try {
      const chat = runtime.chat(space.id, 'CWD recover');
      await runtime.send(chat.id, 'Запусти npm test у проєкті.', []);
      const run = runtime.runs(chat.id)[0];
      expect(sawAvailableDirs).toBe(true);
      expect(run.status).toBe('completed');
      expect(run.stopReason).toBe('completed');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('5. Модель намагається перейти до залежного етапу без необхідного файлу попереднього етапу', async () => {
    const dir = tempDir('det-5-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dep-check', type: 'module', scripts: { test: 'node --test' } }));
    const { store, space, pm, runtime } = setupRuntime(dir);
    const chat = runtime.chat(space.id, 'Dep check');
    const plan: ExecutionPlan = {
      id: 'dep-plan-1',
      chatId: chat.id,
      messageId: 'm1',
      runId: 'r1',
      workspaceId: space.id,
      originalPrompt: '1. Створи src/core.js\n2. Створи tests/core.test.js і запусти npm test',
      requirements: ['Створити src/core.js', 'Створити тести'],
      acceptanceCriteria: ['Тести проходять'],
      status: 'paused',
      currentStageId: 'stage_test',
      stages: [
        {
          id: 'stage_core',
          index: 0,
          title: 'Ядро',
          objective: 'Створити файл src/core.js',
          dependsOn: [],
          acceptanceCriteria: ['src/core.js створено'],
          status: 'completed',
          attempts: 1,
          maxAttempts: 3,
          verified: true,
          modifiedFiles: ['src/core.js'],
          errors: [],
          decisions: [],
        },
        {
          id: 'stage_test',
          index: 1,
          title: 'Тести',
          objective: 'Створити файл tests/core.test.js і запустити npm test',
          dependsOn: ['stage_core'],
          acceptanceCriteria: ['tests/core.test.js створено', 'npm test завершено з кодом 0'],
          status: 'pending',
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
      modifiedFiles: ['src/core.js'],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 100, promptTokens: 100, outputTokens: 20, totalTokens: 120, modelCalls: 1, toolCalls: 1, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 100 },
      budgets: { mode: 'fixed', maxTaskSeconds: 120, maxTaskTokens: 32000, maxToolCalls: 40, maxStageRetries: 2, maxModelCalls: 20 },
      updatedAt: Date.now(),
    };
    store.put('plans', plan);

    const depResult = checkStageDependencies(space, plan, plan.stages[1]);
    expect(depResult.ok).toBe(false);
    expect(depResult.missing[0].path).toBe('src/core.js');

    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd5', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    const observedPrompts: string[] = [];
    let call = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async (_s, messages) => {
      call++;
      observedPrompts.push(messages.map(m => m.content).join('\n'));
      if (call === 1) {
        return {
          content: '',
          calls: [{ function: { name: 'workspace_create_file', arguments: { path: 'src/core.js', text: 'export const val = 42;\n' } } }],
          tokens: 25,
          promptTokens: 400,
          duration: 30,
        };
      }
      if (call === 2) return { content: 'core створено', calls: [], tokens: 10, promptTokens: 420, duration: 20 };
      if (call === 3) {
        return {
          content: '',
          calls: [
            { function: { name: 'workspace_create_file', arguments: { path: 'tests/core.test.js', text: 'import test from "node:test"; import assert from "node:assert/strict"; import { val } from "../src/core.js"; test("val", () => assert.equal(val, 42));\n' } } },
            { function: { name: 'terminal_run', arguments: { executable: 'npm', args: ['test'], cwd: '.' } } },
          ],
          tokens: 30,
          promptTokens: 450,
          duration: 30,
        };
      }
      return { content: 'Тести виконано', calls: [], tokens: 10, promptTokens: 470, duration: 20 };
    });

    try {
      await runtime.resumePlan(plan.id);
      const finished = runtime.plans(chat.id)[0];
      expect(observedPrompts[0]).toContain('stage_core');
      expect(existsSync(join(dir, 'src/core.js'))).toBe(true);
      expect(existsSync(join(dir, 'tests/core.test.js'))).toBe(true);
      expect(finished.status).toBe('completed');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('6. Попередній завершений етап повторно відкривається після втрати необхідного файлу', () => {
    const dir = tempDir('det-6-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    try {
      const chat = runtime.chat(space.id, 'Reopen');
      const plan: ExecutionPlan = {
        id: 'reopen-plan',
        chatId: chat.id,
        messageId: 'm1',
        runId: 'r1',
        workspaceId: space.id,
        originalPrompt: '1. Створи src/module.js\n2. Протестуй src/module.js',
        requirements: [],
        acceptanceCriteria: [],
        status: 'running',
        currentStageId: 's2',
        stages: [
          { id: 's1', index: 0, title: 'Модуль', objective: 'Створити src/module.js', dependsOn: [], acceptanceCriteria: ['src/module.js створено'], status: 'completed', attempts: 1, maxAttempts: 3, verified: true, modifiedFiles: ['src/module.js'], errors: [], decisions: [] },
          { id: 's2', index: 1, title: 'Тест', objective: 'Протестувати', dependsOn: ['s1'], acceptanceCriteria: ['Тест пройдено'], status: 'running', attempts: 1, maxAttempts: 3, verified: false, modifiedFiles: [], errors: [], decisions: [] },
        ],
        checkpoints: [],
        decisions: [],
        modifiedFiles: ['src/module.js'],
        irreversibleActions: [],
        metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 0 },
        budgets: { maxTaskSeconds: 120, maxTaskTokens: 16384, maxToolCalls: 40, maxStageRetries: 2, maxModelCalls: 16 },
        updatedAt: Date.now(),
      };
      const producer = findProducerStageForMissingFile(plan, 's2', 'src/module.js');
      expect(producer?.id).toBe('s1');
      const res = reopenOrInsertRepairStage(plan, plan.stages[1], producer, 'src/module.js', 'Файл втрачено');
      expect(res.action).toBe('reopened');
      expect(plan.stages[0].status).toBe('pending');
      expect(plan.stages[0].verified).toBe(false);
      expect(plan.currentStageId).toBe('s1');
      expect(existsSync(join(dir, 'src/module.js'))).toBe(false);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      store.db.close();
    }
  });

  it('7. Модель повторює застарілий патч без повторного читання', async () => {
    const dir = tempDir('det-7-');
    const targetFile = join(dir, 'app.js');
    writeFileSync(targetFile, 'export const a = 1;\nexport const b = 2;\n');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd7', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    let step = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async () => {
      step++;
      if (step === 1) {
        return { content: '', calls: [{ function: { name: 'workspace_read', arguments: { path: 'app.js' } } }], tokens: 15, promptTokens: 200, duration: 20 };
      }
      if (step === 2) {
        writeFileSync(targetFile, 'export const a = 100;\nexport const b = 2;\n');
      }
      return {
        content: '',
        calls: [{ function: { name: 'workspace_apply_patch', arguments: { path: 'app.js', edits: [{ target: 'export const a = 1;', replacement: 'export const a = 9;' }] } } }],
        tokens: 20,
        promptTokens: 250,
        duration: 20,
      };
    });

    try {
      const chat = runtime.chat(space.id, 'Stale patch');
      await runtime.send(chat.id, 'Відредагуй файл app.js та онови a на 9.', []);
      const run = runtime.runs(chat.id)[0];
      expect(run.status).toBe('failed');
      expect(run.stopReason).toBe('no_progress');
      expect(readFileSync(targetFile, 'utf8')).toContain('export const a = 100;');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('8. Після повторного читання діапазону коректний патч дозволено', async () => {
    const dir = tempDir('det-8-');
    const targetFile = join(dir, 'app.js');
    writeFileSync(targetFile, 'export const a = 1;\nexport const b = 2;\n');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd8', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    let step = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async () => {
      step++;
      if (step === 1) {
        return { content: '', calls: [{ function: { name: 'workspace_read', arguments: { path: 'app.js' } } }], tokens: 15, promptTokens: 200, duration: 20 };
      }
      if (step === 2) {
        writeFileSync(targetFile, 'export const a = 100;\nexport const b = 2;\n');
        return {
          content: '',
          calls: [{ function: { name: 'workspace_apply_patch', arguments: { path: 'app.js', edits: [{ target: 'export const a = 1;', replacement: 'export const a = 9;' }] } } }],
          tokens: 20,
          promptTokens: 230,
          duration: 20,
        };
      }
      if (step === 3) {
        return {
          content: '',
          calls: [{ function: { name: 'workspace_read_range', arguments: { path: 'app.js', startLine: 1, endLine: 5 } } }],
          tokens: 20,
          promptTokens: 260,
          duration: 20,
        };
      }
      if (step === 4) {
        return {
          content: '',
          calls: [{ function: { name: 'workspace_apply_patch', arguments: { path: 'app.js', edits: [{ target: 'export const a = 100;', replacement: 'export const a = 9;' }] } } }],
          tokens: 20,
          promptTokens: 290,
          duration: 20,
        };
      }
      return { content: 'Файл app.js оновлено.', calls: [], tokens: 12, promptTokens: 310, duration: 20 };
    });

    try {
      const chat = runtime.chat(space.id, 'Valid reread patch');
      await runtime.send(chat.id, 'Відредагуй файл app.js та онови a на 9.', []);
      const run = runtime.runs(chat.id)[0];
      expect(run.status).toBe('completed');
      expect(readFileSync(targetFile, 'utf8')).toContain('export const a = 9;');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('9. Обов’язкова браузерна операція (screenshot) залишається невиконаною', () => {
    const prompt = 'Відкрий http://127.0.0.1:4123 через browser_tab, натисни #probe (click) і зроби screenshot.';
    const criteria = extractExecutionCriteria({ prompt, hasWorkspace: false, hasBrowser: true });
    const ops: AgentOperation[] = [
      { operationId: '1', taskId: 't', messageId: 'm', correlationId: 'r', tool: 'browser_tab', label: 'go', target: 'go', status: 'completed', startedAt: 1, finishedAt: 2 },
      { operationId: '2', taskId: 't', messageId: 'm', correlationId: 'r', tool: 'browser_tab', label: 'click', target: 'click', status: 'completed', startedAt: 3, finishedAt: 4 },
    ];
    const evalRes = evaluateExecutionCriteria(criteria, {
      operations: ops,
      modifiedFiles: [],
      originalPrompt: prompt,
      hasBrowserTab: true,
      hasBrowserInspect: false,
      supportsVision: true,
    });
    expect(evalRes.allMandatoryVerified).toBe(false);
    expect(evalRes.unmetMandatory.some(c => c.id === 'browser:screenshot')).toBe(true);
  });

  it('10. Звичайні операції етапу не витрачають резерв фінальної перевірки', () => {
    const dir = tempDir('det-10-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    try {
      const chat = runtime.chat(space.id);
      const settings = store.settings();
      const budget = new ContextBudgetManager(settings, false);
      const plan: ExecutionPlan = {
        id: 'reserve-plan',
        chatId: chat.id,
        messageId: 'm1',
        runId: 'r1',
        workspaceId: space.id,
        originalPrompt: 'Створи app.js',
        requirements: [],
        acceptanceCriteria: [],
        status: 'running',
        stages: [{ id: 's1', index: 0, title: 'Етап', objective: 'Створити app.js', dependsOn: [], acceptanceCriteria: ['Готово'], status: 'running', attempts: 1, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] }],
        checkpoints: [],
        decisions: [],
        modifiedFiles: [],
        irreversibleActions: [],
        metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 7800, outputTokens: 200, totalTokens: 8000, modelCalls: 4, toolCalls: 2, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 1900 },
        budgets: { mode: 'fixed', maxTaskSeconds: 120, maxTaskTokens: 10500, maxToolCalls: 30, maxStageRetries: 1, maxModelCalls: 20 },
        updatedAt: Date.now(),
      };
      const params = { context: 4096, tokens: 512, thinking: false };
      const msgs = [{ role: 'user' as const, content: 'Виконай етап.' }];
      expect(() =>
        planCallAllowance(plan, budget, msgs, undefined, params, settings, 'stage', { needsLlmVerification: true }),
      ).toThrow(TaskBudgetStop);
      const verifyAllowance = planCallAllowance(plan, budget, msgs, undefined, params, settings, 'verification', { needsLlmVerification: true });
      expect(verifyAllowance.context).toBeGreaterThanOrEqual(2048);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      store.db.close();
    }
  });

  it('11. Детермінована фінальна верифікація не викликає LLM', async () => {
    const dir = tempDir('det-11-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'det-verify', type: 'module', scripts: { test: 'node --test' } }));
    const { store, space, pm, runtime } = setupRuntime(dir);
    const chat = runtime.chat(space.id, 'Deterministic verify');
    const prompt = '1. Створи файл src/calc.js\n2. Запусти npm test';
    const criteria = extractExecutionCriteria({ prompt, hasWorkspace: true, hasBrowser: false });
    const plan: ExecutionPlan = {
      id: 'det-verify-plan',
      chatId: chat.id,
      messageId: 'm1',
      runId: 'r1',
      workspaceId: space.id,
      originalPrompt: prompt,
      requirements: ['Створити src/calc.js', 'Запустити npm test'],
      acceptanceCriteria: ['npm test проходить'],
      criteria,
      status: 'paused',
      currentStageId: 's1',
      stages: [
        { id: 's1', index: 0, title: 'Реалізація', objective: 'Створити файл src/calc.js і запустити npm test', dependsOn: [], acceptanceCriteria: ['src/calc.js створено', 'npm test виконано'], status: 'pending', attempts: 0, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] },
      ],
      checkpoints: [],
      decisions: [],
      modifiedFiles: [],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 0 },
      budgets: { mode: 'fixed', maxTaskSeconds: 120, maxTaskTokens: 32000, maxToolCalls: 30, maxStageRetries: 1, maxModelCalls: 16 },
      updatedAt: Date.now(),
    };
    store.put('plans', plan);
    writeFileSync(join(dir, 'calc.test.js'), 'import test from "node:test"; import assert from "node:assert/strict"; test("ok", () => assert.equal(1, 1));\n');

    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd11', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    let formatCalls = 0;
    let call = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async (_s, _m, _sig, _emit, req) => {
      if (req?.format) formatCalls++;
      call++;
      if (call === 1) {
        return {
          content: '',
          calls: [
            { function: { name: 'workspace_create_file', arguments: { path: 'src/calc.js', text: 'export const add = (a, b) => a + b;\n' } } },
            { function: { name: 'terminal_run', arguments: { executable: 'npm', args: ['test'], cwd: '.' } } },
          ],
          tokens: 25,
          promptTokens: 350,
          duration: 20,
        };
      }
      return { content: 'Готово.', calls: [], tokens: 10, promptTokens: 380, duration: 15 };
    });

    try {
      await runtime.resumePlan(plan.id);
      const finished = runtime.plans(chat.id)[0];
      expect(finished.status).toBe('completed');
      expect(finished.finalVerification?.passed).toBe(true);
      expect(formatCalls).toBe(0);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('12. Фіксований бюджет не перевищує жорсткої стелі', () => {
    const settings = settingsSchema.parse({ taskBudgetMode: 'fixed', maxTaskTokens: 16384 });
    const budget = new ContextBudgetManager(settings, false);
    const plan: ExecutionPlan = {
      id: 'fixed-cap',
      chatId: 'c1',
      messageId: 'm1',
      runId: 'r1',
      workspaceId: 'w1',
      originalPrompt: 'Test',
      requirements: [],
      acceptanceCriteria: [],
      status: 'running',
      stages: [{ id: 's1', index: 0, title: 'S1', objective: 'Obj', dependsOn: [], acceptanceCriteria: ['C1'], status: 'running', attempts: 1, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] }],
      checkpoints: [],
      decisions: [],
      modifiedFiles: [],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 14500, outputTokens: 500, totalTokens: 15000, modelCalls: 4, toolCalls: 1, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 3500 },
      budgets: { mode: 'fixed', maxTaskSeconds: 120, maxTaskTokens: 16384, maxToolCalls: 20, maxStageRetries: 1, maxModelCalls: 16 },
      updatedAt: Date.now(),
    };
    allocateTaskBudget(plan, 16384, 8000);
    expect(plan.budgets.maxTaskTokens).toBe(16384);
    expect(plan.budgets.allocatedTokens).toBeUndefined();
    expect(() =>
      planCallAllowance(plan, budget, [{ role: 'user', content: 'Далі' }], undefined, { context: 4096, tokens: 512, thinking: false }, settings, 'stage'),
    ).toThrow(TaskBudgetStop);
  });

  it('13. Адаптивний бюджет збільшується лише в межах дозволеної стелі', () => {
    const plan: ExecutionPlan = {
      id: 'adaptive-cap',
      chatId: 'c1',
      messageId: 'm1',
      runId: 'r1',
      workspaceId: 'w1',
      originalPrompt: 'Test',
      requirements: [],
      acceptanceCriteria: [],
      status: 'running',
      stages: [
        { id: 's1', index: 0, title: 'S1', objective: 'Obj1', dependsOn: [], acceptanceCriteria: ['C1'], status: 'pending', attempts: 0, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] },
        { id: 's2', index: 1, title: 'S2', objective: 'Obj2', dependsOn: ['s1'], acceptanceCriteria: ['C2'], status: 'pending', attempts: 0, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] },
      ],
      checkpoints: [],
      decisions: [],
      modifiedFiles: [],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 0 },
      budgets: { mode: 'adaptive', maxTaskSeconds: 120, maxTaskTokens: 32000, maxToolCalls: 20, maxStageRetries: 1, maxModelCalls: 16 },
      updatedAt: Date.now(),
    };
    allocateTaskBudget(plan, 16384, 5000);
    expect(plan.budgets.allocatedTokens).toBeGreaterThan(16384);
    expect(plan.budgets.allocatedTokens).toBeLessThanOrEqual(32000);
    allocateTaskBudget(plan, 16384, 90000);
    expect(plan.budgets.allocatedTokens).toBe(32000);
  });

  it('14. Недостатній бюджет коректно призупиняє виконання зі збереженням контрольної точки', async () => {
    const dir = tempDir('det-14-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    const chat = runtime.chat(space.id, 'Insufficient budget');
    const plan: ExecutionPlan = {
      id: 'tight-pause-plan',
      chatId: chat.id,
      messageId: 'm1',
      runId: 'r1',
      workspaceId: space.id,
      originalPrompt: 'Створи файл tight.js',
      requirements: ['Створити tight.js'],
      acceptanceCriteria: ['tight.js існує'],
      status: 'paused',
      currentStageId: 's1',
      stages: [{ id: 's1', index: 0, title: 'Етап', objective: 'Створити tight.js', dependsOn: [], acceptanceCriteria: ['tight.js існує'], status: 'pending', attempts: 0, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] }],
      checkpoints: [],
      decisions: [],
      modifiedFiles: [],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 7400, outputTokens: 200, totalTokens: 7600, modelCalls: 3, toolCalls: 0, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 2500 },
      budgets: { mode: 'fixed', maxTaskSeconds: 120, maxTaskTokens: 8000, maxToolCalls: 20, maxStageRetries: 1, maxModelCalls: 16 },
      updatedAt: Date.now(),
    };
    store.put('plans', plan);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd14', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 4096,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    const completeSpy = vi.spyOn(ollama, 'complete');

    try {
      await runtime.resumePlan(plan.id);
      const paused = store.item('plans', plan.id);
      expect(completeSpy).not.toHaveBeenCalled();
      expect(paused.status).toBe('paused');
      expect(paused.stopReason).toBe('budget_exhausted');
      expect(paused.checkpoints.length).toBeGreaterThanOrEqual(1);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('15. Compaction зберігає оригінальну мету та всі невиконані обов’язкові критерії', () => {
    const budget = new ContextBudgetManager(settingsSchema.parse({ context: 2048, tokens: 512 }), false);
    const originalPrompt = 'УНІКАЛЬНА_МЕТА: створити модуль X та зробити скриншот.';
    const unmet = ['КРИТЕРІЙ_А: створити x.js', 'КРИТЕРІЙ_Б: зробити screenshot'];
    const compactShort = budget.buildCompactActionContext({
      systemPrompt: 'Системна роль',
      originalPrompt,
      unmetCriteria: unmet,
      verifiedResults: ['КРИТЕРІЙ_0: відкрито сторінку'],
      latestError: 'Попередня помилка X',
      recentToolMessages: [{ role: 'tool', tool_name: 'browser_tab', content: 'Z'.repeat(2500) }],
    });
    expect(compactShort[1].content).toContain(originalPrompt);
    expect(compactShort[1].content).toContain('КРИТЕРІЙ_А');
    expect(compactShort[1].content).toContain('КРИТЕРІЙ_Б');
    expect(compactShort[1].content).toContain('КРИТЕРІЙ_0');

    const plan: ExecutionPlan = {
      id: 'c-plan',
      chatId: 'c1',
      messageId: 'm1',
      runId: 'r1',
      workspaceId: 'w1',
      originalPrompt,
      requirements: ['Вимога 1'],
      acceptanceCriteria: ['Критерій'],
      status: 'running',
      stages: [{ id: 's1', index: 0, title: 'S1', objective: 'Obj', dependsOn: [], acceptanceCriteria: ['C1'], status: 'running', attempts: 1, maxAttempts: 2, verified: false, modifiedFiles: [], errors: ['E1'], decisions: [] }],
      checkpoints: [],
      decisions: [],
      modifiedFiles: [],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0, compactions: 0, retries: 0, lastContextWindow: 2048, lastPromptTokens: 0 },
      budgets: { maxTaskSeconds: 120, maxTaskTokens: 16384, maxToolCalls: 20, maxStageRetries: 1, maxModelCalls: 16 },
      updatedAt: Date.now(),
    };
    const compactedPlan = budget.buildCompactedContext({
      systemPrompt: 'Sys',
      originalPrompt,
      plan,
      checkpoint: { id: 'cp1', createdAt: 1, stageId: 's1', reason: 'context_budget', summary: 'S', completedStageIds: [], modifiedFiles: [], decisions: [], openIssues: [], nextAction: 'Next', promptTokensAtCheckpoint: 100, totalTokensAtCheckpoint: 100 },
      activeStage: plan.stages[0],
      recentNotes: Array.from({ length: 8 }, (_, i) => 'Note ' + i + ' ' + 'W'.repeat(400)),
      unmetCriteria: unmet,
      verifiedResults: ['Підтверджено A'],
    });
    expect(compactedPlan[1].content).toContain(originalPrompt);
    expect(compactedPlan[1].content).toContain('КРИТЕРІЙ_А');
    expect(compactedPlan[1].content).toContain('КРИТЕРІЙ_Б');
  });

  it('16. Відновлення після перезапуску зберігає стан критеріїв виконання', async () => {
    const dir = tempDir('det-16-');
    const dbPath = join(dir, 'recovery.sqlite');
    const project = join(dir, 'project');
    mkdirSync(project);
    const { store: store1, space, pm: pm1, runtime: rt1 } = setupRuntime(project, fullWorkspacePermissions(true), dbPath);
    const chat = rt1.chat(space.id, 'Restart criteria');
    const criteria: ExecutionCriterion[] = [
      { id: 'file:a.js', description: 'Створити a.js', source: 'user_prompt', mandatory: true, status: 'verified', dependsOn: [], evidenceType: 'file', evidenceRef: 'a.js:1234', target: 'a.js' },
      { id: 'file:b.js', description: 'Створити b.js', source: 'user_prompt', mandatory: true, status: 'pending', dependsOn: ['file:a.js'], evidenceType: 'file', target: 'b.js' },
    ];
    store1.put('plans', {
      id: 'rec-crit-plan',
      chatId: chat.id,
      messageId: 'm1',
      runId: 'r1',
      workspaceId: space.id,
      originalPrompt: '1. Створи a.js\n2. Створи b.js',
      requirements: ['a.js', 'b.js'],
      acceptanceCriteria: ['Обидва файли'],
      criteria,
      status: 'running',
      currentStageId: 's2',
      stages: [
        { id: 's1', index: 0, title: 'S1', objective: 'a.js', dependsOn: [], acceptanceCriteria: ['a.js'], status: 'completed', attempts: 1, maxAttempts: 2, verified: true, modifiedFiles: ['a.js'], errors: [], decisions: [] },
        { id: 's2', index: 1, title: 'S2', objective: 'b.js', dependsOn: ['s1'], acceptanceCriteria: ['b.js'], status: 'running', attempts: 1, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] },
      ],
      checkpoints: [],
      decisions: [],
      modifiedFiles: ['a.js'],
      irreversibleActions: [],
      metrics: { startedAt: Date.now(), elapsedMs: 100, promptTokens: 100, outputTokens: 50, totalTokens: 150, modelCalls: 1, toolCalls: 1, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 100 },
      budgets: { maxTaskSeconds: 120, maxTaskTokens: 16384, maxToolCalls: 20, maxStageRetries: 1, maxModelCalls: 16 },
      updatedAt: Date.now(),
    });
    pm1.stopAll();
    rt1.shutdown();
    await rt1.idle();
    store1.db.close();

    const store2 = new Store(dbPath);
    const rt2 = new Runtime(store2, () => undefined, () => undefined, () => undefined);
    try {
      const recovered = rt2.reconcileInterruptedPlans();
      expect(recovered).toHaveLength(1);
      expect(recovered[0].criteria?.find(c => c.id === 'file:a.js')?.status).toBe('verified');
      expect(recovered[0].criteria?.find(c => c.id === 'file:b.js')?.status).toBe('pending');
      expect(recovered[0].checkpoints.at(-1)?.criteria?.find(c => c.id === 'file:a.js')?.evidenceRef).toBe('a.js:1234');
    } finally {
      rt2.shutdown();
      await rt2.idle();
      store2.db.close();
    }
  });

  it('17. Звичайна інформаційна відповідь не запускає агентний workflow', async () => {
    const dir = tempDir('det-17-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd17', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    const completeSpy = vi.spyOn(ollama, 'complete').mockResolvedValue({
      content: 'Команда git commit фіксує проіндексовані зміни в історії репозиторію.',
      calls: [],
      tokens: 18,
      promptTokens: 190,
      duration: 20,
    });

    try {
      const chat = runtime.chat(space.id, 'Питання');
      await runtime.send(chat.id, 'Що робить git commit?', []);
      const run = runtime.runs(chat.id)[0];
      expect(completeSpy).toHaveBeenCalledTimes(1);
      expect(run.criteria).toEqual([]);
      expect(run.status).toBe('completed');
      expect(run.stopReason).toBe('completed');
      expect(runtime.plans(chat.id)).toHaveLength(0);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('18. Відсутній дозвіл не обходиться через механізм відновлення', async () => {
    const dir = tempDir('det-18-');
    const { store, space, pm, runtime } = setupRuntime(dir, permissionsForMode('read', true));
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd18', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    vi.spyOn(ollama, 'complete').mockResolvedValue({
      content: 'Файл blocked.js створено.',
      calls: [],
      tokens: 12,
      promptTokens: 200,
      duration: 20,
    });

    try {
      const chat = runtime.chat(space.id, 'No perm');
      await runtime.send(chat.id, 'Створи файл blocked.js з кодом.', []);
      const run = runtime.runs(chat.id)[0];
      expect(existsSync(join(dir, 'blocked.js'))).toBe(false);
      expect(run.status).toBe('failed');
      expect(run.stopReason).toBe('permission_denied');
      expect(run.criteria?.some(c => c.status === 'blocked')).toBe(true);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('19. Тимчасові чати та політики пам’яті не порушуються під час виконання з критеріями', async () => {
    const dir = tempDir('det-19-');
    const { store, space, pm, runtime } = setupRuntime(dir);
    vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'd19', capabilities: ['tools'] }]);
    vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools'],
      thinkingSupported: false,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen3',
    });
    let call = 0;
    vi.spyOn(ollama, 'complete').mockImplementation(async () => {
      call++;
      if (call === 1) {
        return {
          content: '',
          calls: [{ function: { name: 'workspace_create_file', arguments: { path: 'temp-out.js', text: 'export const ok = true;\n' } } }],
          tokens: 20,
          promptTokens: 220,
          duration: 20,
        };
      }
      return { content: 'Створено temp-out.js', calls: [], tokens: 12, promptTokens: 240, duration: 15 };
    });

    try {
      const tempChat = runtime.chat(space.id, 'Тимчасовий', false, true);
      expect(tempChat.memoryPolicy).toBe('isolated');
      await runtime.send(tempChat.id, 'Створи файл temp-out.js з константою ok.', [], { remember: 'секретний запит тимчасового чату' });
      const run = runtime.runs(tempChat.id)[0];
      expect(run.status).toBe('completed');
      expect(run.criteria?.every(c => c.status === 'verified')).toBe(true);
      expect(store.list('memory')).toHaveLength(0);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  });

  it('20. Дані й артефакти іншого профілю не використовуються як докази виконання', () => {
    const store = new Store(':memory:');
    try {
      const chatA = store.put('chats', { id: 'chat-a', title: 'A', created: 1, autonomous: 0, unread: 0, workspace: '' });
      const refA = store.attachImages(chatA.id, [Buffer.from('profile-a-shot').toString('base64')])[0];
      expect(store.hasChatAttachment(chatA.id, refA)).toBe(true);

      const profB = store.put('profiles', { id: 'profile-b', name: 'B', created: 2 });
      store.profile = profB.id;
      const chatB = store.put('chats', { id: 'chat-b', title: 'B', created: 2, autonomous: 0, unread: 0, workspace: '' });
      expect(store.hasChatAttachment(chatB.id, refA)).toBe(false);

      const prompt = 'Відкрий http://127.0.0.1:4123 через browser_tab і зроби screenshot.';
      const criteria = extractExecutionCriteria({ prompt, hasWorkspace: false, hasBrowser: true });
      const evalRes = evaluateExecutionCriteria(criteria, {
        operations: [
          { operationId: '1', taskId: 't', messageId: 'm', correlationId: 'r', tool: 'browser_tab', label: 'go', target: 'go', status: 'completed', startedAt: 1, finishedAt: 2 },
          { operationId: '2', taskId: 't', messageId: 'm', correlationId: 'r', tool: 'browser_tab', label: 'screenshot', target: 'screenshot', status: 'completed', startedAt: 3, finishedAt: 4, imageAttachment: refA },
        ],
        modifiedFiles: [],
        originalPrompt: prompt,
        hasBrowserTab: true,
        hasBrowserInspect: false,
        supportsVision: true,
        verifyAttachment: ref => store.hasChatAttachment(chatB.id, ref),
      });
      expect(evalRes.allMandatoryVerified).toBe(false);
      expect(evalRes.unmetMandatory.some(c => c.id === 'browser:screenshot')).toBe(true);
    } finally {
      store.db.close();
    }
  });
});

describe('RepeatedErrorGuard state revision sensitivity', () => {
  it('дозволяє повтор команди після зміни стану через recordSuccess', () => {
    const guard = new RepeatedErrorGuard();
    const args = { executable: 'git', args: ['status'], cwd: 'bad' };
    guard.recordFailure('terminal_run', args, 'w1', 'bad', 'path_missing', 'missing');
    guard.recordFailure('terminal_run', args, 'w1', 'bad', 'path_missing', 'missing');
    expect(guard.checkBeforeRun('terminal_run', args, 'w1', 'bad').blocked).toBe(true);
    guard.recordSuccess('workspace_create_directory', { path: 'bad' }, 'w1', '.', 'ok', true);
    expect(guard.checkBeforeRun('terminal_run', args, 'w1', 'bad').blocked).toBe(false);
  });
});
