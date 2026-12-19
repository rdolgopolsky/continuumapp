import { mkdtempSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settingsSchema, subtaskAdaptiveProposalSchema, taskProfileKinds } from '../../src/contracts';
import type { ExecutionPlan, ModelCapabilities } from '../../src/contracts';
import {
  CALIBRATED_PROFILES,
  MAX_ESCALATIONS_PER_STAGE,
  classifyTaskProfile,
  effectiveAdaptiveBounds,
  escalateAdaptiveParams,
  resolveAdaptiveParams,
} from '../../src/main/adaptive-params';
import { ContextBudgetManager } from '../../src/main/context-budget';
import { extractExecutionCriteria } from '../../src/main/execution-criteria';
import { autoSplitStageAtMaxContext, orderedFileSteps } from '../../src/main/plan-engine';
import type { ResourceSnapshot } from '../../src/main/resources';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

const thinkingCapableModel: ModelCapabilities = {
  name: 'qwen3.5:9b',
  capabilities: ['completion', 'tools', 'thinking'],
  thinkingSupported: true,
  toolsSupported: true,
  contextLength: 32768,
  parameterSize: '9.7B',
  quantization: 'Q4_K_M',
  family: 'qwen35',
};

const basicModel: ModelCapabilities = {
  name: 'llama3.2:3b',
  capabilities: ['completion', 'tools'],
  thinkingSupported: false,
  toolsSupported: true,
  contextLength: 8192,
  parameterSize: '3B',
  quantization: 'Q4_K_M',
  family: 'llama',
};

const healthyResources: ResourceSnapshot = {
  cpu: 18,
  ramUsedMb: 8192,
  ramTotalMb: 32768,
  ramFreeMb: 24576,
  vramUsedMb: 7400,
  modelSizeMb: 7400,
  cpuOffloadBytes: 0,
  activeContextLength: 8192,
  runningModels: ['qwen3.5:9b'],
  vramSource: 'ollama_ps',
  vramAdvisory: null,
  online: true,
};

describe('Adaptive Model Parameter Management Unit Tests', () => {
  it('містить усі 10 початково відкаліброваних профілів і класифікує завдання детерміновано', () => {
    expect(Object.keys(CALIBRATED_PROFILES)).toHaveLength(10);
    for (const kind of taskProfileKinds) {
      expect(CALIBRATED_PROFILES[kind]).toBeDefined();
      expect(CALIBRATED_PROFILES[kind].contextWindow).toBeGreaterThanOrEqual(4096);
    }

    expect(classifyTaskProfile('Привіт, як справи?')).toBe('chat');
    expect(classifyTaskProfile('Прочитай і проаналізуй src/main/runtime.ts')).toBe('file_analysis');
    expect(classifyTaskProfile('Створи функцію parseConfig у utils.ts')).toBe('simple_code');
    expect(classifyTaskProfile('Діагностуй і виправ регресію у тестах')).toBe('complex_diagnostics');
    expect(classifyTaskProfile('Спроєктуй архітектуру й розбий задачу на етапи')).toBe('architecture_planning');
    expect(classifyTaskProfile('Виконай рефакторинг кількох файлів авторизації')).toBe('refactoring');
    expect(classifyTaskProfile('Запусти git status та npm test через термінал')).toBe('tool_execution');
    expect(classifyTaskProfile('Перевір критерії', { isVerification: true })).toBe('final_verification');
    expect(classifyTaskProfile('Цикл', { isBackground: true })).toBe('autonomous_reflection');
    expect(classifyTaskProfile('Пам’ять', { isMemoryConsolidation: true })).toBe('memory_consolidation');
  });

  it('валідує пропозицію планувальника через Zod і жорстко обмежує межами користувача та можливостями моделі', () => {
    const parsed = subtaskAdaptiveProposalSchema.parse({
      profile: 'complex_diagnostics',
      contextWindow: 65536,
      maxOutputTokens: 8192,
      temperature: 1.8,
      thinking: true,
      toolCallBudget: 250,
      maxIterations: 45,
      timeoutSeconds: 2000,
      recommendedSkills: ['vitest-runner'],
      memoryLimit: 20,
      requiredFiles: ['src/index.ts'],
      reason: 'Велика багатофайлова діагностика',
    });

    const settings = settingsSchema.parse({
      adaptiveMode: 'auto',
      minContext: 4096,
      maxContext: 8192,
      maxOutputPerCall: 1024,
      minTemperature: 0.15,
      maxTemperature: 0.4,
      thinkingMode: 'auto',
      maxToolCalls: 30,
      maxIterations: 10,
      maxTaskSeconds: 180,
      vramBudgetMb: 14336,
    });

    const resolved = resolveAdaptiveParams({
      settings,
      proposal: parsed,
      capabilities: basicModel,
      resources: healthyResources,
    });

    expect(resolved.contextWindow).toBe(8192);
    expect(resolved.maxOutputTokens).toBe(1024);
    expect(resolved.temperature).toBe(0.4);
    expect(resolved.thinking).toBe(false);
    expect(resolved.toolCallBudget).toBe(30);
    expect(resolved.maxIterations).toBe(10);
    expect(resolved.timeoutSeconds).toBe(180);
    expect(resolved.clampedFields).toContain('thinking');
    expect(resolved.clampedFields).toContain('contextWindow');
  });

  it('повертає точні налаштування користувача у ручному режимі й блокує автоескалацію', () => {
    const settings = settingsSchema.parse({
      adaptiveMode: 'manual',
      context: 6144,
      tokens: 900,
      temperature: 0.33,
      thinkingMode: 'off',
    });

    const resolved = resolveAdaptiveParams({
      settings,
      profile: 'complex_diagnostics',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
    });

    expect(resolved.mode).toBe('manual');
    expect(resolved.contextWindow).toBe(6144);
    expect(resolved.maxOutputTokens).toBe(900);
    expect(resolved.temperature).toBe(0.33);
    expect(resolved.thinking).toBe(false);

    const esc = escalateAdaptiveParams({
      current: resolved,
      settings,
      trigger: 'truncated',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
    });
    expect(esc.action).toBe('unchanged');
  });

  it('зберігає попередній num_ctx за гістерезисом між сусідніми викликами та знижує навантаження під тиском VRAM', () => {
    const settings = settingsSchema.parse({
      adaptiveMode: 'auto',
      minContext: 4096,
      maxContext: 16384,
      vramBudgetMb: 10240,
      allowCpuOffload: false,
    });

    const first = resolveAdaptiveParams({
      settings,
      profile: 'complex_diagnostics',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
    });
    expect(first.contextWindow).toBe(12288);

    const nextSameBudget = resolveAdaptiveParams({
      settings,
      profile: 'simple_code',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
      previousParams: first,
    });
    expect(nextSameBudget.contextWindow).toBe(12288);

    const pressuredResources: ResourceSnapshot = {
      ...healthyResources,
      vramUsedMb: 12000,
      cpuOffloadBytes: 512 * 1024 * 1024,
    };
    const steppedDown = resolveAdaptiveParams({
      settings,
      profile: 'simple_code',
      capabilities: thinkingCapableModel,
      resources: pressuredResources,
      previousParams: first,
    });
    expect(steppedDown.vramAdjusted).toBe(true);
    expect(steppedDown.contextWindow).toBeLessThan(first.contextWindow);
    expect(steppedDown.thinking).toBe(false);

    const noLiveVramWhenLoaded: ResourceSnapshot = {
      ...healthyResources,
      vramUsedMb: null,
      vramSource: 'unavailable',
      runningModels: ['qwen3.5:9b'],
    };
    const conservative = resolveAdaptiveParams({
      settings,
      profile: 'architecture_planning',
      capabilities: thinkingCapableModel,
      resources: noLiveVramWhenLoaded,
    });
    expect(conservative.contextWindow).toBeLessThanOrEqual(8192);
    expect(conservative.vramAdjusted).toBe(true);

    const tightSettings = settingsSchema.parse({
      adaptiveMode: 'auto',
      minContext: 4096,
      maxContext: 4096,
      maxOutputPerCall: 768,
      thinkingMode: 'auto',
    });
    const tightResolved = resolveAdaptiveParams({
      settings: tightSettings,
      profile: 'final_verification',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
    });
    expect(tightResolved.thinking).toBe(false);
  });

  it('виконує динамічну ескалацію, обмежує нескінченні ретраї і блокує автоматичний повтор із невідомими побічними ефектами', () => {
    const settings = settingsSchema.parse({
      adaptiveMode: 'auto',
      minContext: 4096,
      maxContext: 12288,
      maxOutputPerCall: 2048,
      minTemperature: 0.1,
      maxTemperature: 0.75,
      thinkingMode: 'auto',
    });

    let params = resolveAdaptiveParams({
      settings,
      profile: 'simple_code',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
    });
    expect(params.contextWindow).toBe(8192);
    expect(params.maxOutputTokens).toBe(1536);

    const truncEsc = escalateAdaptiveParams({
      current: params,
      settings,
      trigger: 'truncated',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
      stageId: 's1',
      iteration: 1,
    });
    expect(truncEsc.action).toBe('escalated');
    expect(truncEsc.params.maxOutputTokens).toBe(2048);
    expect(truncEsc.params.escalations).toBe(1);
    params = truncEsc.params;

    const blockedRetry = escalateAdaptiveParams({
      current: params,
      settings,
      trigger: 'retry',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
      canRetrySafely: false,
    });
    expect(blockedRetry.action).toBe('blocked_side_effect');

    const safeRetry = escalateAdaptiveParams({
      current: params,
      settings,
      trigger: 'retry',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
      canRetrySafely: true,
    });
    expect(safeRetry.action).toBe('escalated');
    expect(safeRetry.params.contextWindow).toBe(12288);
    expect(safeRetry.params.escalations).toBe(MAX_ESCALATIONS_PER_STAGE);

    const cappedSplit = escalateAdaptiveParams({
      current: safeRetry.params,
      settings,
      trigger: 'context_pressure',
      capabilities: thinkingCapableModel,
      resources: healthyResources,
    });
    expect(cappedSplit.action).toBe('split_or_checkpoint');
  });

  it('автоматично розбиває етап на максимальному контексті, перебудовує ContextBudgetManager і обмежує автономність', () => {
    const settings = settingsSchema.parse({
      adaptiveMode: 'auto',
      minContext: 4096,
      maxContext: 16384,
      backgroundMaxContext: 6144,
      backgroundMaxCallsPerCycle: 3,
      maxIterations: 20,
      maxToolCalls: 80,
    });

    const bgBounds = effectiveAdaptiveBounds(settings, true);
    expect(bgBounds.maxContext).toBe(6144);
    expect(bgBounds.maxIterations).toBe(3);

    const budget = new ContextBudgetManager(settings, false);
    budget.observeUsage(1000, 1100, 120);
    const prevScale = budget.currentScale;
    budget.reconfigure(12288, 2048, true);
    expect(budget.contextWindow).toBe(12288);
    expect(budget.thinkingReserve).toBeGreaterThan(0);
    expect(budget.currentScale).toBe(prevScale);

    const fakeDir = tempDir('split-unit-');
    expect(fakeDir).toBeTruthy();
    const plan: ExecutionPlan = {
      id: 'p1',
      chatId: 'c1',
      messageId: 'm1',
      runId: 'r1',
      workspaceId: 'w1',
      originalPrompt: 'Тест авторозбиття',
      requirements: ['req1'],
      acceptanceCriteria: ['ac1'],
      status: 'running',
      currentStageId: 's1',
      stages: [
        {
          id: 's1',
          index: 0,
          title: 'Великий етап',
          objective: 'Зробити дві частини роботи',
          dependsOn: [],
          acceptanceCriteria: ['Частина А', 'Частина Б'],
          status: 'running',
          attempts: 1,
          maxAttempts: 3,
          verified: false,
          modifiedFiles: [],
          errors: [],
          decisions: [],
        },
        {
          id: 's2',
          index: 1,
          title: 'Фінал',
          objective: 'Запустити тести',
          dependsOn: ['s1'],
          acceptanceCriteria: ['Тести пройдено'],
          status: 'pending',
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
      modifiedFiles: [],
      irreversibleActions: [],
      metrics: {
        startedAt: Date.now(),
        elapsedMs: 0,
        promptTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        modelCalls: 0,
        toolCalls: 0,
        compactions: 0,
        retries: 0,
        lastContextWindow: 8192,
        lastPromptTokens: 0,
      },
      budgets: {
        maxTaskSeconds: 300,
        maxTaskTokens: 64000,
        maxToolCalls: 40,
        maxStageRetries: 2,
        maxModelCalls: 64,
      },
      updatedAt: Date.now(),
    };

    expect(orderedFileSteps('1. Створи файл src/lib.js\n2. Онови docs/lib.js та запусти npm test')?.map(step => step.path))
      .toEqual(['src/lib.js','docs/lib.js']);
    expect(orderedFileSteps('1. Створи файл src/lib.js\n2. Перевір документацію')).toBeUndefined();
    plan.criteria = extractExecutionCriteria({prompt:'Запусти dev-сервер цього тестового проєкту',hasWorkspace:true,hasBrowser:true,stages:plan.stages});
    expect(plan.criteria.some(c => c.id === 'test:run')).toBe(false);
    const split = autoSplitStageAtMaxContext(plan, 's1');
    expect(plan.criteria.filter(c => c.id.startsWith('stage:s1:')).map(c => c.stageId)).toEqual([split.firstStageId,split.secondStageId]);
    expect(split.split).toBe(true);
    expect(plan.stages).toHaveLength(4);
    expect(plan.stages[0].status).toBe('skipped');
    expect(plan.stages[1].status).toBe('pending');
    expect(plan.stages[2].dependsOn).toEqual([split.firstStageId]);
    expect(plan.stages[3].dependsOn).toEqual([split.secondStageId]);
  });
});

it('зберігає профіль програмування, коли критерій створення коду включає запуск тестів', () => {
  expect(classifyTaskProfile('Створити модуль JavaScript і запустити npm test.', { isStage: true, isCodingWorkspace: true })).toBe('simple_code');
});
