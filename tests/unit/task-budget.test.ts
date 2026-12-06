import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { fullWorkspacePermissions, settingsSchema } from '../../src/contracts';
import type { ExecutionPlan } from '../../src/contracts';
import { ContextBudgetManager } from '../../src/main/context-budget';
import { Store } from '../../src/main/database';
import { clearModelCapabilitiesCache } from '../../src/main/ollama';
import { Runtime } from '../../src/main/runtime';
import { allocateTaskBudget, boundModelCall, planCallAllowance, plannedModelCallLimit } from '../../src/main/task-budget';
import { pickWorkspace, projectPathFor } from '../../src/main/workspaces';

function fixture() {
  const base = resolve('continuum-test-data');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'budget-'));
  const folder = join(root, 'project');
  mkdirSync(folder);
  writeFileSync(join(folder, 'existing.js'), 'export const ready = true;');
  const store = new Store(join(root, 'store.sqlite'));
  const workspace = store.put('workspaces', { ...pickWorkspace(folder), mode: 'full', permissions: fullWorkspacePermissions() });
  const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
  const chat = runtime.chat(workspace.id);
  store.settings({ ...store.settings(), model: 'budget-fixture:latest', adaptiveMode: 'manual', context: 4096 });
  const image = Buffer.from('persisted attachment fixture').toString('base64');
  const plan: ExecutionPlan = {
    id: 'continued-plan', chatId: chat.id, messageId: 'original-message', runId: 'original-run', taskId: 'original-task',
    workspaceId: workspace.id, originalPrompt: 'Реалізуй JavaScript-модуль module.js у цьому проєкті.', status: 'paused',
    imageAttachments: store.attachImages(chat.id, [image]), requirements: [], acceptanceCriteria: [],
    stages: [
      { id: 'done', index: 0, title: 'Аналіз', objective: 'Перевірити існуючі файли', status: 'completed',
        acceptanceCriteria: [], dependsOn: [], attempts: 1, maxAttempts: 1, verified: true, modifiedFiles: [], errors: [], decisions: [] },
      { id: 'code', index: 1, title: 'Реалізація', objective: 'Створити module.js', status: 'pending',
        acceptanceCriteria: ['module.js створено'], dependsOn: ['done'], attempts: 0, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] },
    ],
    checkpoints: [], decisions: [], modifiedFiles: [], irreversibleActions: [],
    metrics: { startedAt: Date.now(), elapsedMs: 100, promptTokens: 14300, outputTokens: 500, totalTokens: 14800, modelCalls: 3,
      toolCalls: 2, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 3200 },
    budgets: { maxTaskSeconds: 60, maxTaskTokens: 16384, maxToolCalls: 50, maxStageRetries: 1, maxModelCalls: 20 },
    updatedAt: Date.now(),
  };
  store.put('plans', plan);
  return { root, folder, store, workspace, chat, runtime, plan, image };
}

function ollama(respond: (request: { messages: Array<{ content: string; role: string; images?: string[] }>; format?: object }) => object) {
  const requests: Array<{ messages: Array<{ content: string; role: string; images?: string[] }>; format?: object }> = [];
  const mock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    switch (new URL(String(input)).pathname) {
      case '/api/tags': return Response.json({ models: [{ name: 'budget-fixture:latest', digest: 'budget-fixture' }] });
      case '/api/show': return Response.json({ capabilities: ['completion', 'tools', 'vision'] });
      case '/api/ps': return Response.json({ models: [] });
      case '/api/chat': {
        const request = JSON.parse(String(init?.body)) as typeof requests[number];
        requests.push(request);
        return new Response(JSON.stringify({ message: respond(request), prompt_eval_count: 600, eval_count: 60, done: true }) + '\n');
      }
      default: return new Response(null, { status: 404 });
    }
  });
  return { requests, restore: () => { mock.mockRestore(); clearModelCapabilitiesCache(); } };
}

it('розраховує ліміт викликів для всіх етапів і резервує виклик фінальної перевірки', () => {
  const { runtime, store, plan } = fixture();
  const settings = store.settings();
  const context = new ContextBudgetManager(settings, false);
  const params = { context: 4096, tokens: 512, thinking: false };
  const messages = [{ role: 'user' as const, content: 'Перевір результат.' }];
  try {
    plan.budgets.maxModelCalls = plannedModelCallLimit(4, 15);
    expect(plan.budgets.maxModelCalls).toBe(62);
    plan.metrics.totalTokens = 6000;
    plan.metrics.modelCalls = plan.budgets.maxModelCalls - 1;
    expect(() => planCallAllowance(plan, context, messages, undefined, params, settings, 'stage')).toThrow('ліміт викликів моделі');
    expect(planCallAllowance(plan, context, messages, undefined, params, settings, 'verification').context).toBe(4096);
  } finally {
    runtime.shutdown();
    store.db.close();
  }
});

it('зупиняє план до виклику, зберігає лічильники і відновлює той самий етап текстом після збільшення ліміту', async () => {
  const { runtime, store, plan, chat, image, folder } = fixture();
  let updatedWhileRunning = false;
  const mock = ollama(request => {
    if (!updatedWhileRunning) {
      runtime.updatePlanBudget(plan.id, 48000);
      updatedWhileRunning = true;
    }
    return request.format
    ? { content: JSON.stringify({ passed: true, summary: 'Перевірено', missingRequirements: [] }) }
    : request.messages.some(message => message.role === 'tool')
      ? { content: 'module.js створено' }
      : { content: '', tool_calls: [{ function: { name: 'workspace_create_file', arguments: { path: join(folder, 'module.js'), text: 'export const value = 1;' } } }] };
  });
  try {
    await runtime.resumePlan(plan.id);
    expect(mock.requests).toHaveLength(0);
    expect(store.item('plans', plan.id).metrics.totalTokens).toBe(14800);
    expect(store.item('plans', plan.id).status).toBe('paused');
    runtime.updatePlanBudget(plan.id, 40000);
    await runtime.send(chat.id, 'Продовжуй.', []);
    const resumed = store.item('plans', plan.id);
    expect(runtime.plans(chat.id)).toHaveLength(1);
    expect(resumed.status).toBe('completed');
    expect(resumed.originalPrompt).toBe(plan.originalPrompt);
    expect(resumed.metrics.totalTokens).toBe(14800 + 660 * mock.requests.length);
    expect(resumed.stages[0].attempts).toBe(1);
    expect(resumed.stages[1].profile).not.toBe('chat');
    expect(resumed.checkpoints[0].reason).toBe('context_budget');
    expect(resumed.taskId).toBe(plan.taskId);
    expect(resumed.budgets.maxTaskTokens).toBe(48000);
    expect(mock.requests.every(request => request.messages.some(message => message.images?.includes(image)))).toBe(true);
    expect(existsSync(join(folder, 'module.js'))).toBe(true);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    mock.restore();
  }
});

it('не обирає між призупиненими планами, а режим без ліміту зупиняє повторені заблоковані виклики', async () => {
  const { runtime, store, plan, chat } = fixture();
  store.put('plans', { ...plan, id: 'other-plan', budgets: { ...plan.budgets, mode: 'unlimited', maxTaskTokens: 512 } });
  const mock = ollama(() => ({
    content: '',
    tool_calls: [{ function: { name: 'workspace_list', arguments: { path: '../' } } }],
  }));
  try {
    await runtime.send(chat.id, 'Resume', []);
    expect(mock.requests).toHaveLength(0);
    expect(runtime.messages(chat.id).at(-1)?.content).toContain('Виберіть');
    await runtime.resumePlan('other-plan');
    const stopped = store.item('plans', 'other-plan');
    expect(stopped.status).toBe('paused');
    expect(stopped.error).toContain('без нових результатів');
    expect(stopped.metrics.totalTokens).toBeGreaterThan(14800);
    expect(stopped.metrics.toolCalls).toBeLessThan(20);
    expect(mock.requests.some(request => request.messages.some(message => message.content.includes('invalid_path')))).toBe(true);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    mock.restore();
  }
});

it('перерозподіляє адаптивний бюджет у межах стелі та перевіряє резерв до виклику', async () => {
  const { runtime, store, plan } = fixture();
  try {
    plan.budgets = { ...plan.budgets, mode: 'adaptive', maxTaskTokens: 40000 };
    allocateTaskBudget(plan, 16384, 6000);
    expect(plan.budgets.allocatedTokens).toBeGreaterThan(16384);
    expect(plan.budgets.finalReserve).toBeGreaterThan(0);
    expect(plan.budgets.stageTokenTargets?.code).toBeGreaterThan(0);
    allocateTaskBudget(plan, 16384, 50000);
    expect(plan.budgets.allocatedTokens).toBe(40000);
    const budget = new ContextBudgetManager(settingsSchema.parse({ context: 4096, tokens: 1024 }));
    const call = boundModelCall(budget, [{ role: 'user', content: 'Привіт' }], undefined, { context: 4096, tokens: 1024, thinking: false }, 3000);
    expect(call.context).toBe(3000);
    expect(call.promptReserve + call.tokens).toBeLessThanOrEqual(call.context);
    const tight = boundModelCall(budget, [{ role: 'user', content: 'a'.repeat(9100) }], undefined,
      { context: 4096, tokens: 1024, thinking: false }, 3000);
    expect(tight.tokens).toBeGreaterThanOrEqual(128);
    expect(tight.promptReserve + tight.tokens).toBeLessThanOrEqual(3000);
    expect(() => boundModelCall(budget, call.messages, undefined, { context: 4096, tokens: 1024, thinking: false }, 1600)).toThrow(/Залишок/u);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
  }
});

it('однаково вирішує абсолютні та відносні шляхи і відхиляє вихід за корінь', async () => {
  const { runtime, store, root, folder, workspace } = fixture();
  try {
    const external = join(root, 'outside');
    mkdirSync(external);
    writeFileSync(join(external, 'external.js'), 'export const hidden = true;');
    expect(projectPathFor(workspace, '.', 'read')).toBe(folder);
    expect(projectPathFor(workspace, '.\\existing.js', 'read')).toBe(join(folder, 'existing.js'));
    expect(projectPathFor(workspace, join(folder, 'existing.js'), 'read')).toBe(join(folder, 'existing.js'));
    expect(() => projectPathFor(workspace, join(external, 'external.js'), 'read')).toThrow(/за межами/u);
    expect(() => projectPathFor(workspace, folder + '\\..\\outside\\external.js', 'read')).toThrow(/заборонено/u);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
  }
});

it('у режимі без ліміту токенів не відновлює виконання після вичерпання часу', async () => {
  const { runtime, store, plan } = fixture();
  plan.budgets.mode = 'unlimited';
  plan.metrics.elapsedMs = plan.budgets.maxTaskSeconds * 1000;
  store.put('plans', plan);
  const mock = ollama(() => ({ content: 'Виклик не очікується' }));
  try {
    await runtime.resumePlan(plan.id);
    expect(mock.requests).toHaveLength(0);
    expect(store.item('plans', plan.id).error).toContain('часу');
    expect(store.item('plans', plan.id).metrics.modelCalls).toBe(3);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    mock.restore();
  }
});

it.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('qwen3.5:9b відновлює програмування з оригінальним вкладенням', async () => {
  const { runtime, store, plan, chat, folder } = fixture();
  const png = readFileSync(resolve('tests/fixtures/vision-red.png')).toString('base64');
  plan.imageAttachments = store.attachImages(chat.id, [png]);
  plan.originalPrompt = 'Створи JavaScript-модуль module.js в активному проєкті та експортуй константу value зі значенням 1.';
  plan.budgets.maxTaskSeconds = 180;
  store.put('plans', plan);
  const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
  store.settings({ ...store.settings(), model: testModel, adaptiveMode: 'auto', thinkingMode: 'off',
    temperature: 0, maxTaskSeconds: 180, maxContext: 8192 });
  try {
    runtime.updatePlanBudget(plan.id, 70000);
    await runtime.send(chat.id, 'Продовжуй', []);
    const actual = store.item('plans', plan.id);
    expect(runtime.plans(chat.id)).toHaveLength(1);
    expect(actual.metrics.totalTokens).toBeGreaterThan(14800);
    expect(actual.metrics.totalTokens).toBeLessThanOrEqual(70000);
    expect(actual.imageAttachments).toEqual(plan.imageAttachments);
    expect(actual.stages[1].profile).toBe('simple_code');
    expect(readFileSync(join(folder, 'module.js'), 'utf8')).toMatch(/export\s+const\s+value\s*=\s*1/u);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
  }
}, 180_000);
