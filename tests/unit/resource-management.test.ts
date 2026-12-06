import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fullWorkspacePermissions, settingsSchema } from '../../src/contracts';
import type { ExecutionPlan, HardwareProfile, ModelInventoryItem } from '../../src/contracts';
import { ContextBudgetManager } from '../../src/main/context-budget';
import { createCore } from '../../src/main/core';
import { Store } from '../../src/main/database';
import { HardwareService, computeHardwareFingerprint, parseWindowsGpuEntries, selectPrimaryGpu } from '../../src/main/hardware';
import { ModelCalibrationService, estimateInitialProfile, isProfileStale } from '../../src/main/model-calibration';
import { assessModelCompatibility } from '../../src/main/model-compatibility';
import { ModelInventoryService } from '../../src/main/model-inventory';
import { clearModelCapabilitiesCache } from '../../src/main/ollama';
import { IntelligentResourceController } from '../../src/main/resource-controller';
import { ResourceScheduler } from '../../src/main/resource-scheduler';
import { HardwareTelemetryService } from '../../src/main/resources';
import { Runtime } from '../../src/main/runtime';
import { allocateTaskBudget, computeInitialTaskBudget, planCallAllowance } from '../../src/main/task-budget';
import { pickWorkspace } from '../../src/main/workspaces';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function sampleHardware(dedicatedBytes: number | null, totalRamBytes = 32 * 1024 ** 3): HardwareProfile {
  const gpus = dedicatedBytes !== null
    ? [{
        id: 'gpu-0-rx6750xt',
        name: 'AMD Radeon RX 6750 XT',
        vendor: 'amd' as const,
        kind: 'discrete' as const,
        vramDedicatedBytes: dedicatedBytes,
        vramSharedBytes: 16 * 1024 ** 3,
        vramSource: 'measured' as const,
        driverVersion: '31.0',
        backendHint: 'vulkan' as const,
      }]
    : [];
  return {
    fingerprint: computeHardwareFingerprint({
      osPlatform: 'win32',
      arch: 'x64',
      cpuModel: 'AMD Ryzen 7',
      cpuCoresLogical: 16,
      totalRamBytes,
      gpus,
    }),
    osPlatform: 'win32',
    osRelease: '10.0',
    arch: 'x64',
    cpuModel: 'AMD Ryzen 7',
    cpuCoresLogical: 16,
    cpuCoresPhysical: 8,
    totalRamBytes,
    gpus,
    primaryGpuId: gpus[0]?.id ?? null,
    totalDedicatedVramBytes: dedicatedBytes,
    totalSharedVramBytes: gpus[0]?.vramSharedBytes ?? null,
    gpuDetectionStatus: gpus.length ? 'measured' : 'unavailable',
    ollamaVersion: '0.6.0',
    detectedAt: Date.now(),
    notes: [],
  };
}

function sampleModel(overrides: Partial<ModelInventoryItem> = {}): ModelInventoryItem {
  return {
    name: 'qwen3.5:9b',
    digest: 'sha256:abc123',
    sizeBytes: 6.2 * 1024 ** 3,
    parameterSize: '9.7B',
    quantization: 'Q4_K_M',
    family: 'qwen35',
    architecture: 'qwen35',
    isMoE: false,
    maxContextLength: 32768,
    capabilities: {
      chat: true,
      tools: true,
      vision: false,
      thinking: true,
      embedding: false,
      raw: ['completion', 'tools', 'thinking'],
      source: 'ollama_show',
    },
    chatEligible: true,
    loaded: false,
    loadedVramBytes: null,
    loadedContextLength: null,
    inspectedAt: Date.now(),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  clearModelCapabilitiesCache();
});

describe('Intelligent Resource Management — Deterministic Suite', () => {
  it('розпізнає AMD/NVIDIA/Intel/multi-GPU, ігнорує 32-бітне переповнення WMI і не вигадує невідомий VRAM', async () => {
    const parsed = parseWindowsGpuEntries([
      {
        name: 'Intel(R) UHD Graphics 770',
        compatibility: 'Intel Corporation',
        adapterRam: 1024 * 1024 * 1024,
        qwMemorySize: 128 * 1024 * 1024,
      },
      {
        name: 'AMD Radeon RX 6750 XT',
        compatibility: 'Advanced Micro Devices, Inc.',
        adapterRam: 4293918720,
        qwMemorySize: 12 * 1024 ** 3,
      },
      {
        name: 'NVIDIA GeForce RTX 4090',
        compatibility: 'NVIDIA',
        adapterRam: 4293918720,
        qwMemorySize: null,
      },
      {
        name: 'Microsoft Basic Display Adapter',
        adapterRam: 0,
      },
    ]);

    expect(parsed.gpus).toHaveLength(3);
    expect(parsed.gpus.find(g => g.vendor === 'amd')?.vramDedicatedBytes).toBe(12 * 1024 ** 3);
    expect(parsed.gpus.find(g => g.vendor === 'amd')?.kind).toBe('discrete');
    expect(parsed.gpus.find(g => g.vendor === 'intel')?.kind).toBe('integrated');
    const missingNvidia = parsed.gpus.find(g => g.vendor === 'nvidia');
    expect(missingNvidia?.vramDedicatedBytes).toBeNull();
    expect(missingNvidia?.vramSource).toBe('unknown');
    expect(parsed.notes.some(n => n.includes('AdapterRAM'))).toBe(true);
    expect(selectPrimaryGpu(parsed.gpus)?.vendor).toBe('amd');

    const cpuOnly = new HardwareService(async () => ({ gpus: [] }), async () => null);
    const cpuProfile = await cpuOnly.detect({ force: true });
    expect(cpuProfile.gpus).toEqual([]);
    expect(cpuProfile.totalDedicatedVramBytes).toBeNull();
    expect(cpuProfile.gpuDetectionStatus).toBe('unavailable');
    expect(cpuProfile.notes.some(n => n.includes('CPU'))).toBe(true);
  });

  it('кешує телеметрію, обмежує кільцевий буфер і повертає консервативний fallback при офлайні Ollama', async () => {
    let calls = 0;
    let online = true;
    const telemetry = new HardwareTelemetryService(
      3,
      5000,
      1000,
      async () => {
        calls++;
        if (!online) throw new Error('offline');
        return {
          models: [{ name: 'qwen3.5:9b', size: 7000 * 1024 ** 2, size_vram: 6200 * 1024 ** 2, context_length: 8192 }],
        };
      },
    );

    const hw = sampleHardware(12 * 1024 ** 3);
    const first = await telemetry.collect({ hardware: hw });
    const cached = await telemetry.collect({ hardware: hw });
    expect(calls).toBe(1);
    expect(cached.timestamp).toBe(first.timestamp);
    expect(first.cpuOffloadBytes).toBe(800 * 1024 ** 2);

    online = false;
    const forcedOffline = await telemetry.collect({ force: true, hardware: hw });
    expect(forcedOffline.ollamaOnline).toBe(false);
    expect(forcedOffline.vramUsedBytes).toBeNull();
    expect(forcedOffline.vramSource).toBe('unavailable');

    online = true;
    await telemetry.collect({ force: true, hardware: hw });
    await telemetry.collect({ force: true, hardware: hw });
    expect(telemetry.history()).toHaveLength(3);
  });

  it('виключає embedding-only моделі зі списку чату й не вигадує можливості за назвою', async () => {
    const inventory = new ModelInventoryService({
      listTags: async () => [
        { name: 'qwen3.5:9b', digest: 'd1', sizeBytes: 6_000_000_000, capabilities: ['completion', 'tools'] },
        { name: 'embeddinggemma:latest', digest: 'd2', sizeBytes: 300_000_000, capabilities: ['embedding'] },
        { name: 'gpt4-vision-clone:latest', digest: 'd3', sizeBytes: 4_000_000_000, capabilities: [] },
      ],
      inspectShow: async name => {
        if (name === 'qwen3.5:9b') {
          return {
            metadata: {
              capabilities: ['completion', 'tools', 'thinking'],
              capabilitiesSource: 'ollama_show',
              contextLength: 32768,
              architecture: 'qwen35moe',
              isMoE: true,
              parameterSize: '9.7B',
              quantization: 'Q4_K_M',
              family: 'qwen35',
            },
          };
        }
        if (name === 'embeddinggemma:latest') {
          return {
            metadata: {
              capabilities: ['embedding'],
              capabilitiesSource: 'ollama_show',
              contextLength: 2048,
              architecture: 'gemma',
              isMoE: false,
              parameterSize: '300M',
              quantization: 'F16',
              family: 'gemma',
            },
          };
        }
        return {
          metadata: {
            capabilities: [],
            capabilitiesSource: 'unknown',
            contextLength: null,
            architecture: null,
            isMoE: false,
            parameterSize: null,
            quantization: null,
            family: null,
          },
        };
      },
      listRunning: async () => [],
    });

    const items = await inventory.inspect({ force: true });
    expect(inventory.chatModels(items).map(m => m.name)).toEqual(['qwen3.5:9b', 'gpt4-vision-clone:latest']);
    expect(inventory.embeddingModels(items).map(m => m.name)).toEqual(['embeddinggemma:latest']);
    const qwen = items.find(m => m.name === 'qwen3.5:9b');
    expect(qwen?.isMoE).toBe(true);
    const mystery = items.find(m => m.name === 'gpt4-vision-clone:latest');
    expect(mystery?.capabilities.source).toBe('unknown');
    expect(mystery?.capabilities.vision).toBe(false);
    expect(mystery?.capabilities.tools).toBe(false);
  });

  it('оцінює сумісність моделей для рекомендованих, тісних, CPU offload, несумісних і невідомих конфігурацій', () => {
    const hw12 = sampleHardware(12 * 1024 ** 3, 32 * 1024 ** 3);
    const smallModel = sampleModel({ sizeBytes: 5.5 * 1024 ** 3, maxContextLength: 32768 });
    expect(assessModelCompatibility(smallModel, hw12, { allowCpuOffload: false }).status).toBe('recommended');

    const heavyModel = sampleModel({ name: 'big:32b', sizeBytes: 18 * 1024 ** 3, parameterSize: '32B' });
    expect(assessModelCompatibility(heavyModel, hw12, { allowCpuOffload: false }).status).toBe('not_recommended');
    expect(assessModelCompatibility(heavyModel, hw12, { allowCpuOffload: true }).status).toBe('cpu_offload');

    const hugeModel = sampleModel({ name: 'huge:70b', sizeBytes: 42 * 1024 ** 3, parameterSize: '70B' });
    expect(assessModelCompatibility(hugeModel, hw12, { allowCpuOffload: true }).status).toBe('incompatible');

    const unknownVramHw = { ...sampleHardware(null, 32 * 1024 ** 3), gpuDetectionStatus: 'unknown' as const };
    expect(assessModelCompatibility(smallModel, unknownVramHw, { allowCpuOffload: true }).status).toBe('unknown');
  });

  it('виконує безпечне синтетичне калібрування, поважає скасування та позначає профіль stale після зміни digest/ПК', async () => {
    const hw = sampleHardware(12 * 1024 ** 3);
    const model = sampleModel();
    const compat = assessModelCompatibility(model, hw, { allowCpuOffload: false });
    const seenPrompts: string[] = [];

    const calibration = new ModelCalibrationService({
      runCompletion: async (_s, msgs, _sig, req) => {
        seenPrompts.push(msgs.map(m => m.content).join('\n'));
        if (req.context >= 32768) throw new Error('CUDA out of memory');
        return {
          content: req.tools ? '' : 'ОК',
          calls: req.tools ? [{ function: { name: 'echo_probe', arguments: { value: 'ok' } } }] : [],
          tokens: 30,
          duration: 1_000_000_000,
          promptTokens: 60,
          loadDuration: 500_000_000,
          promptEvalDuration: 200_000_000,
        };
      },
      readTelemetry: async () => ({
        timestamp: Date.now(),
        cpuLoadPercent: 10,
        cpuSource: 'measured',
        ramTotalBytes: 32 * 1024 ** 3,
        ramUsedBytes: 8 * 1024 ** 3,
        ramFreeBytes: 24 * 1024 ** 3,
        ramAvailableBytes: 24 * 1024 ** 3,
        vramUsedBytes: 7 * 1024 ** 3,
        vramTotalBytes: 12 * 1024 ** 3,
        vramSource: 'ollama_ps',
        vramAdvisory: null,
        cpuOffloadBytes: 0,
        processRssBytes: 100 * 1024 ** 2,
        processHeapUsedBytes: 40 * 1024 ** 2,
        activeModels: [],
        ollamaOnline: true,
      }),
    });

    const settings = settingsSchema.parse({ allowCpuOffload: false });
    const profile = await calibration.calibrate({ model, hardware: hw, compatibility: compat, settings, mode: 'standard' });
    expect(profile.state).toBe('calibrated');
    expect(profile.maxVerifiedContext).toBe(16384);
    expect(profile.warmTokensPerSec).toBe(30);
    expect(profile.toolsVerified).toBe(true);
    expect(seenPrompts.every(p => !p.includes('secret'))).toBe(true);
    expect(isProfileStale(profile, model.digest, hw.fingerprint)).toBe(false);
    expect(isProfileStale(profile, 'sha256:new', hw.fingerprint)).toBe(true);
    expect(isProfileStale(profile, model.digest, 'hw:other')).toBe(true);

    const cancelCal = new ModelCalibrationService({
      runCompletion: async (_s, _msgs, sig) => {
        cancelCal.cancel();
        if (sig.aborted) throw new Error('Aborted');
        return { content: 'ok', calls: [], tokens: 5, duration: 1e9 };
      },
    });
    const cancelled = await cancelCal.calibrate({ model, hardware: hw, compatibility: compat, settings, mode: 'quick' });
    expect(cancelled.state).toBe('cancelled');
  });

  it('підбирає параметри в контролері ресурсів, адаптивному бюджеті без росту при no_progress та черзі пріоритетів', async () => {
    const hw = sampleHardware(12 * 1024 ** 3, 16 * 1024 ** 3);
    const model = sampleModel({ capabilities: { chat: true, tools: true, vision: false, thinking: false, embedding: false, raw: ['completion', 'tools'], source: 'ollama_show' } });
    const compat = assessModelCompatibility(model, hw, { allowCpuOffload: false });
    const profile = estimateInitialProfile(model, hw, compat, true);
    const controller = new IntelligentResourceController();

    const eco = controller.decide({
      settings: settingsSchema.parse({ adaptiveMode: 'economy' }),
      modelName: model.name,
      inventoryItem: model,
      compatibility: compat,
      performanceProfile: profile,
      hardware: hw,
    });
    expect(eco.params.contextWindow).toBe(4096);
    expect(eco.params.thinking).toBe(false);
    expect(eco.decision.presetUsed).toBe('estimated');

    const lowRamDecision = controller.decide({
      settings: settingsSchema.parse({ adaptiveMode: 'performance' }),
      modelName: model.name,
      inventoryItem: model,
      compatibility: compat,
      performanceProfile: profile,
      hardware: hw,
      telemetry: {
        timestamp: Date.now(),
        cpuLoadPercent: 40,
        cpuSource: 'measured',
        ramTotalBytes: 16 * 1024 ** 3,
        ramUsedBytes: 15 * 1024 ** 3,
        ramFreeBytes: 1024 ** 3,
        ramAvailableBytes: 1024 ** 3,
        vramUsedBytes: null,
        vramTotalBytes: 12 * 1024 ** 3,
        vramSource: 'unavailable',
        vramAdvisory: null,
        cpuOffloadBytes: null,
        processRssBytes: 100 * 1024 ** 2,
        processHeapUsedBytes: 50 * 1024 ** 2,
        activeModels: [],
        ollamaOnline: true,
      },
    });
    expect(lowRamDecision.decision.hardwareLimited).toBe(true);
    expect(lowRamDecision.params.contextWindow).toBeLessThanOrEqual(8192);

    const initialBudget = computeInitialTaskBudget({
      mode: 'adaptive',
      hardLimit: 48000,
      configuredInitial: 16384,
      stageCount: 4,
      mandatoryCriteriaCount: 5,
      estimatedCallCost: 6000,
      performanceMode: 'auto',
    });
    expect(initialBudget).toBeGreaterThan(16384);
    expect(initialBudget).toBeLessThanOrEqual(48000);

    const plan: ExecutionPlan = {
      id: 'p1', chatId: 'c1', messageId: 'm1', runId: 'r1', workspaceId: 'w1',
      originalPrompt: 'Test', requirements: [], acceptanceCriteria: [], status: 'running',
      stages: [{ id: 's1', index: 0, title: 'S1', objective: 'O1', dependsOn: [], acceptanceCriteria: ['A'], status: 'running', attempts: 1, maxAttempts: 2, verified: false, modifiedFiles: [], errors: [], decisions: [] }],
      checkpoints: [], decisions: [], modifiedFiles: [], irreversibleActions: [],
      metrics: { startedAt: 1, elapsedMs: 0, promptTokens: 8000, outputTokens: 2000, totalTokens: 10000, modelCalls: 2, toolCalls: 2, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 4000 },
      budgets: { mode: 'adaptive', allocatedTokens: 20000, maxTaskSeconds: 120, maxTaskTokens: 40000, maxToolCalls: 20, maxStageRetries: 2, maxModelCalls: 10 },
      updatedAt: 1,
    };
    allocateTaskBudget(plan, 16384, 9000, { noProgress: true });
    expect(plan.budgets.allocatedTokens).toBe(20000);
    const budget = new ContextBudgetManager(settingsSchema.parse({ context: 4096, tokens: 512 }), false);
    planCallAllowance(plan, budget, [{ role: 'user', content: 'next' }], undefined, { context: 4096, tokens: 512, thinking: false }, settingsSchema.parse({}), 'stage', { noProgress: true });
    expect(plan.budgets.allocatedTokens).toBe(20000);

    const scheduler = new ResourceScheduler();
    const order: string[] = [];
    let markStarted!: () => void;
    const startedGate = new Promise<void>(resolveStarted => { markStarted = resolveStarted; });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolveReady => { releaseFirst = resolveReady; });
    let calPreempted = false;
    const calPromise = scheduler.schedule({
      kind: 'calibration',
      label: 'cal',
      cancelPreemptible: () => { calPreempted = true; },
      run: async () => {
        order.push('calibration-start');
        markStarted();
        await firstGate;
      },
    });
    const bgPromise = scheduler.schedule({
      kind: 'background_autonomy',
      label: 'bg',
      run: async () => { order.push('background'); },
    });
    const chatPromise = scheduler.schedule({
      kind: 'interactive_chat',
      label: 'chat',
      run: async () => { order.push('interactive'); },
    });
    expect(calPreempted).toBe(true);
    await startedGate;
    releaseFirst();
    await Promise.all([calPromise, bgPromise, chatPromise]);
    expect(order).toEqual(['calibration-start', 'interactive', 'background']);
  });

  it('підтримує вибір моделі на чат, жорстке блокування під час виконання/плану та збереження digest при відновленні', async () => {
    const dir = tempDir('chat-lock-');
    const wsDir = tempDir('chat-lock-ws-');
    const seenModels: string[] = [];
    let currentDigest = 'digest-v1';
    let hideModelA = false;
    let holdChatResolve: (() => void) | null = null;

    const mockFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === '/api/tags') {
        const list = hideModelA
          ? [{ name: 'model-b:latest', digest: 'digest-b', capabilities: ['completion', 'tools'] }]
          : [
              { name: 'model-a:latest', digest: currentDigest, capabilities: ['completion', 'tools'] },
              { name: 'model-b:latest', digest: 'digest-b', capabilities: ['completion', 'tools', 'vision'] },
            ];
        return Response.json({ models: list });
      }
      if (path === '/api/show') return Response.json({ capabilities: ['completion', 'tools'] });
      if (path === '/api/ps') return Response.json({ models: [] });
      if (path === '/api/chat') {
        const payload = JSON.parse(String(init?.body)) as { model: string };
        seenModels.push(payload.model);
        if (holdChatResolve) {
          await new Promise<void>(r => {
            const done = holdChatResolve!;
            holdChatResolve = r;
            setTimeout(() => { done(); r(); }, 40);
          });
        }
        return new Response(JSON.stringify({ message: { content: 'Готово від ' + payload.model }, done: true }) + '\n');
      }
      return new Response(null, { status: 404 });
    });

    const core = createCore({
      directory: dir,
      publish: () => undefined,
      notify: () => undefined,
      clearNotifications: () => undefined,
      confirm: async () => true,
      pick: async () => [],
      exportFile: async () => true,
    });

    try {
      const baseState = await core.invoke('state', undefined) as { settings: ReturnType<typeof settingsSchema.parse> };
      await core.invoke('settings', { ...baseState.settings, model: 'model-a:latest' });

      const chat1 = await core.invoke('new-chat', '') as { id: string; model?: string };
      const tempChat = await core.invoke('new-temporary-chat', '') as { id: string; model?: string; temporary?: boolean };
      expect(chat1.model).toBe('model-a:latest');
      expect(tempChat.temporary).toBe(true);

      await core.invoke('chat-model', { chat: chat1.id, model: 'model-b:latest' });
      await core.invoke('settings', { ...baseState.settings, model: 'model-a:latest' });
      const refreshedState = await core.invoke('state', undefined) as { chats: Array<{ id: string; model?: string }> };
      expect(refreshedState.chats.find(c => c.id === chat1.id)?.model).toBe('model-b:latest');

      holdChatResolve = () => undefined;
      const sendPromise = core.invoke('send', { chat: chat1.id, text: 'Привіт', attachments: [] }) as Promise<void>;
      await expect(async () => core.invoke('chat-model', { chat: chat1.id, model: 'model-a:latest' })).rejects.toThrow(/Неможливо змінити модель/u);
      await sendPromise;
      expect(seenModels.at(-1)).toBe('model-b:latest');

      const wsStore = new Store(join(dir, 'extra.sqlite'));
      const space = wsStore.put('workspaces', { ...pickWorkspace(wsDir), mode: 'full', permissions: fullWorkspacePermissions() });
      const runtime = new Runtime(wsStore, () => undefined, () => undefined, () => undefined);
      const lockedChat = runtime.chat(space.id, 'Locked plan', false, false, 'model-a:latest');
      wsStore.put('plans', {
        id: 'locked-plan',
        chatId: lockedChat.id,
        messageId: 'm1',
        runId: 'r1',
        workspaceId: space.id,
        originalPrompt: 'Test plan',
        requirements: [],
        acceptanceCriteria: [],
        status: 'paused',
        modelBinding: {
          modelName: 'model-a:latest',
          modelDigest: 'digest-v1',
          chatId: lockedChat.id,
          planId: 'locked-plan',
          selectedAt: Date.now(),
          capabilitySnapshot: { chat: true, tools: true, vision: false, thinking: false, embedding: false, raw: ['completion', 'tools'], source: 'ollama_show' },
        },
        stages: [{ id: 's1', index: 0, title: 'S1', objective: 'O1', dependsOn: [], acceptanceCriteria: [], status: 'pending', attempts: 0, maxAttempts: 1, verified: false, modifiedFiles: [], errors: [], decisions: [] }],
        checkpoints: [],
        decisions: [],
        modifiedFiles: [],
        irreversibleActions: [],
        metrics: { startedAt: 1, elapsedMs: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0, compactions: 0, retries: 0, lastContextWindow: 4096, lastPromptTokens: 0 },
        budgets: { mode: 'adaptive', maxTaskSeconds: 120, maxTaskTokens: 16384, maxToolCalls: 20, maxStageRetries: 1, maxModelCalls: 10 },
        updatedAt: 1,
      });

      expect(runtime.isChatModelLocked(lockedChat.id)).toBe(true);
      expect(() => runtime.setChatModel(lockedChat.id, 'model-b:latest')).toThrow(/Неможливо змінити модель/u);

      currentDigest = 'digest-v2';
      await runtime.resumePlan('locked-plan');
      const digestPaused = wsStore.item('plans', 'locked-plan');
      expect(digestPaused.status).toBe('paused');
      expect(digestPaused.stopReason).toBe('dependency_unavailable');
      expect(digestPaused.error).toMatch(/digest/iu);

      hideModelA = true;
      await runtime.resumePlan('locked-plan');
      const missingPaused = wsStore.item('plans', 'locked-plan');
      expect(missingPaused.status).toBe('paused');
      expect(missingPaused.stopReason).toBe('dependency_unavailable');
      expect(missingPaused.error).toMatch(/недоступна в Ollama/iu);

      runtime.shutdown();
      await runtime.idle();
      wsStore.db.close();
    } finally {
      mockFetch.mockRestore();
      await core.close();
    }
  });

  it('виконує ідемпотентну міграцію SQLite зі збереженням чатів, пам’яті, планів та legacy-налаштувань', () => {
    const dir = tempDir('migration-');
    const dbPath = join(dir, 'continuum.sqlite');
    const raw = new DatabaseSync(dbPath);
    raw.exec(`
      CREATE TABLE preferences (key TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE records (kind TEXT NOT NULL, profile TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,profile,id));
      CREATE TABLE journal (id INTEGER PRIMARY KEY, profile TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE vectors (id TEXT NOT NULL, profile TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(profile,id));
      CREATE TABLE image_artifacts (profile TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(profile,id));
      CREATE TABLE image_attachments (profile TEXT NOT NULL, chat TEXT NOT NULL, id TEXT NOT NULL, artifact TEXT NOT NULL, PRIMARY KEY(profile,id));
      CREATE TABLE chat_cleanup (profile TEXT NOT NULL, chat TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(profile,chat));
      CREATE VIRTUAL TABLE memory_index USING fts5(id UNINDEXED, profile UNINDEXED, body, tokenize='unicode61');
    `);
    raw.prepare('INSERT INTO records VALUES (?,?,?,?)').run('profiles', '', 'prof-1', JSON.stringify({ id: 'prof-1', name: 'Legacy', created: 100 }));
    raw.prepare('INSERT INTO preferences VALUES (?,?)').run('activeProfile', JSON.stringify('prof-1'));
    raw.prepare('INSERT INTO preferences VALUES (?,?)').run('settings:prof-1', JSON.stringify({
      model: 'custom-legacy:7b',
      theme: 'light',
      adaptiveMode: 'manual',
      taskBudgetMode: 'fixed',
      maxTaskTokens: 99999,
      context: 4096,
    }));
    raw.prepare('INSERT INTO records VALUES (?,?,?,?)').run('chats', 'prof-1', 'chat-legacy', JSON.stringify({
      id: 'chat-legacy', title: 'Старий чат', created: 200, autonomous: 0, unread: 0, workspace: '',
    }));
    raw.prepare('INSERT INTO records VALUES (?,?,?,?)').run('memory', 'prof-1', 'mem-legacy', JSON.stringify({
      id: 'mem-legacy', kind: 'Семантична', text: 'Важливий факт', source: 'Користувач', link: '', workspace: '', created: 200, used: 0, importance: 1, confidence: 1, tags: '', related: '[]', changes: '[]',
    }));
    raw.close();

    const store1 = new Store(dbPath);
    const migratedSettings = store1.settings();
    expect(migratedSettings.model).toBe('custom-legacy:7b');
    expect(migratedSettings.theme).toBe('light');
    expect(migratedSettings.adaptiveMode).toBe('manual');
    expect(migratedSettings.developerMode).toBe(true);
    expect(migratedSettings.taskBudgetMode).toBe('fixed');
    expect(migratedSettings.maxTaskTokens).toBe(99999);
    expect(migratedSettings.settingsSchemaVersion).toBe(2);
    expect(store1.item('chats', 'chat-legacy').title).toBe('Старий чат');
    expect(store1.item('memory', 'mem-legacy').text).toBe('Важливий факт');
    store1.db.close();

    const store2 = new Store(dbPath);
    expect(store2.settings().settingsSchemaVersion).toBe(2);
    expect(store2.item('chats', 'chat-legacy').title).toBe('Старий чат');
    store2.db.close();
  });
});
