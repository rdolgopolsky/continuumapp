import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settingsSchema } from '../../src/contracts';
import type { ExecutionPlan, ModelCompatibility, ModelInventoryItem, ModelPerformanceProfile, Project, State, Workspace } from '../../src/contracts';
import { createCore } from '../../src/main/core';
import type { Host } from '../../src/main/core';
import { Store } from '../../src/main/database';
import { disambiguateModelLabels, formatShortModelName, resolveModelCompatibilityPresentation } from '../../src/ui/model-presentation';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function headlessHost(directory: string): Host {
  return {
    directory,
    publish: () => undefined,
    notify: () => undefined,
    clearNotifications: () => undefined,
    confirm: async () => true,
    pick: async () => [],
    exportFile: async () => true,
    directPaths: true,
  };
}

function makeInv(overrides: Partial<ModelInventoryItem>): ModelInventoryItem {
  return {
    name: 'qwen3.5:9b',
    digest: 'sha256:aaa',
    sizeBytes: 5_000_000_000,
    parameterSize: '9B',
    quantization: 'Q4_K_M',
    family: 'qwen35',
    architecture: 'qwen35',
    isMoE: false,
    maxContextLength: 32768,
    capabilities: { chat: true, tools: true, vision: false, thinking: false, embedding: false, raw: ['completion', 'tools'], source: 'ollama_show' },
    chatEligible: true,
    loaded: false,
    loadedVramBytes: null,
    loadedContextLength: null,
    inspectedAt: Date.now(),
    ...overrides,
  };
}

function makeCompat(overrides: Partial<ModelCompatibility>): ModelCompatibility {
  return {
    modelName: 'qwen3.5:9b',
    modelDigest: 'sha256:aaa',
    hardwareFingerprint: 'hw-1',
    status: 'compatible',
    statusLabel: 'Сумісна',
    estimatedWeightBytes: 5_000_000_000,
    estimatedKvBytesByContext: { 8192: 500_000_000 },
    recommendedMaxContext: 16384,
    fitsInVram: true,
    requiresCpuOffload: false,
    offloadAllowed: false,
    reasons: [],
    warnings: [],
    ...overrides,
  };
}

function makeProfile(overrides: Partial<ModelPerformanceProfile>): ModelPerformanceProfile {
  return {
    modelName: 'qwen3.5:9b',
    modelDigest: 'sha256:aaa',
    hardwareFingerprint: 'hw-1',
    state: 'calibrated',
    updatedAt: Date.now(),
    calibratedAt: Date.now(),
    coldLoadMs: 800,
    warmTokensPerSec: 45,
    maxVerifiedContext: 16384,
    toolsVerified: true,
    visionVerified: null,
    testedConfigurations: [],
    recommendedConfigurations: {},
    ...overrides,
  };
}

describe('Hybrid UI Presentation, Model Status Mapping, UI Preferences & Backend Workspace Guards', () => {
  it('форматує короткі назви моделей та однозначно розрізняє однакові короткі назви', () => {
    expect(formatShortModelName('qwen3.5:9b', '9.0B')).toBe('Qwen 3.5 · 9B');
    expect(formatShortModelName('qwen3.6:35b-a3b-q4_K_M', null)).toBe('Qwen 3.6 · 35B');
    expect(formatShortModelName('inkling-2-mini:latest', null)).toBe('Inkling-2-Mini');

    const labels = disambiguateModelLabels([
      { name: 'qwen3.5:9b-q4_K_M', parameterSize: '9B', quantization: 'Q4_K_M' },
      { name: 'qwen3.5:9b-q8_0', parameterSize: '9B', quantization: 'Q8_0' },
      { name: 'gemma3:12b', parameterSize: '12B', quantization: 'Q4_K_M' },
    ]);
    expect(labels['qwen3.5:9b-q4_K_M']).toBe('Qwen 3.5 · 9B (Q4_K_M)');
    expect(labels['qwen3.5:9b-q8_0']).toBe('Qwen 3.5 · 9B (Q8_0)');
    expect(labels['gemma3:12b']).toBe('Gemma 3 · 12B');
  });

  it('відображає 8 єдиних статусів сумісності без суперечливих дублів і блокує недоступні/несумісні моделі', () => {
    const inv = makeInv({});

    const compatOk = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
      compatibility: makeCompat({ status: 'recommended' }),
      profile: makeProfile({ state: 'calibrated' }),
    });
    expect(compatOk.status).toBe('compatible');
    expect(compatOk.selectable).toBe(true);

    const compatWarn = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
      compatibility: makeCompat({ status: 'tight' }),
    });
    expect(compatWarn.status).toBe('compatible_warning');
    expect(compatWarn.severity).toBe('warning');
    expect(compatWarn.selectable).toBe(true);

    const offload = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
      compatibility: makeCompat({ status: 'cpu_offload', requiresCpuOffload: true, offloadAllowed: true }),
    });
    expect(offload.status).toBe('cpu_offload');
    expect(offload.runnable).toBe(true);

    const needsCal = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
      compatibility: makeCompat({ status: 'compatible' }),
      profile: makeProfile({ state: 'stale' }),
    });
    expect(needsCal.status).toBe('needs_calibration');
    expect(needsCal.label).toBe('Потребує калібрування');

    const unknown = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
    });
    expect(unknown.status).toBe('unknown');
    expect(unknown.selectable).toBe(true);

    const lowResBlocked = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
      compatibility: makeCompat({ status: 'not_recommended', fitsInVram: false, offloadAllowed: false }),
    });
    expect(lowResBlocked.status).toBe('insufficient_resources');
    expect(lowResBlocked.selectable).toBe(false);

    const incompatible = resolveModelCompatibilityPresentation({
      modelName: 'qwen3.5:9b',
      online: true,
      installed: true,
      inventoryItem: inv,
      compatibility: makeCompat({ status: 'incompatible', fitsInVram: false, offloadAllowed: false }),
    });
    expect(incompatible.status).toBe('incompatible');
    expect(incompatible.selectable).toBe(false);

    const unavailable = resolveModelCompatibilityPresentation({
      modelName: 'missing:7b',
      online: true,
      installed: false,
    });
    expect(unavailable.status).toBe('unavailable');
    expect(unavailable.selectable).toBe(false);
  });

  it('зберігає початково згорнуту праву панель для нового профілю та не перезаписує існуючу перевагу', () => {
    const fresh = settingsSchema.parse({});
    expect(fresh.right).toBe(0);
    expect(fresh.rightPreferredWidth).toBe(310);
    expect(fresh.inspectorTab).toBe('files');

    const existing = settingsSchema.parse({ right: 340, rightPreferredWidth: 360, inspectorTab: 'resources', settingsSchemaVersion: 2 });
    expect(existing.right).toBe(340);
    expect(existing.rightPreferredWidth).toBe(360);
    expect(existing.inspectorTab).toBe('resources');

    const dir = tempDir('ui-prefs-');
    const dbPath = join(dir, 'continuum.sqlite');
    const store1 = new Store(dbPath);
    expect(store1.settings().right).toBe(0);
    store1.settings({ ...store1.settings(), right: 380, rightPreferredWidth: 380, inspectorTab: 'activity' });
    store1.db.close();

    const store2 = new Store(dbPath);
    expect(store2.settings().right).toBe(380);
    expect(store2.settings().rightPreferredWidth).toBe(380);
    expect(store2.settings().inspectorTab).toBe('activity');
    store2.db.close();
  });

  it('блокує зміну робочого простору чату при активному/призупиненому ExecutionPlan та відхиляє непапки й чужі папки проєкту', async () => {
    const dir = tempDir('chat-ws-guard-');
    const folderA = join(dir, 'folder-a');
    const folderB = join(dir, 'folder-b');
    const fileOnly = join(dir, 'only-file.txt');
    mkdirSync(folderA, { recursive: true });
    mkdirSync(folderB, { recursive: true });
    writeFileSync(fileOnly, 'file content');

    const dbPath = join(dir, 'continuum.sqlite');
    const core = createCore(headlessHost(dir));
    try {
      const wsA = (core.invoke('pick-path', { kind: 'folder', paths: [folderA] }) as Workspace[])[0];
      const wsB = (core.invoke('pick-path', { kind: 'folder', paths: [folderB] }) as Workspace[])[0];
      const fileWs = (core.invoke('pick-path', { kind: 'files', paths: [fileOnly] }) as Workspace[])[0];

      const project = core.invoke('create-project', { name: 'Обмеження просторів', workspaceId: wsA.id }) as Project;
      const chat = await (core.invoke('new-chat', { workspace: wsA.id, projectId: project.id }) as Promise<{ id: string }>);

      expect(() => core.invoke('chat-workspace', { chat: chat.id, workspace: fileWs.id })).toThrow();
      expect(() => core.invoke('chat-workspace', { chat: chat.id, workspace: wsB.id })).toThrow();

      const independentChat = await (core.invoke('new-chat', wsA.id) as Promise<{ id: string }>);
      const now = Date.now();
      const seed = new Store(dbPath);
      const activePlan: ExecutionPlan = {
        id: '99999999-9999-4999-8999-999999999999',
        chatId: independentChat.id,
        messageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        runId: 'run-lock-test',
        workspaceId: wsA.id,
        originalPrompt: 'План у папці А',
        requirements: [],
        acceptanceCriteria: [],
        status: 'paused',
        stages: [],
        checkpoints: [],
        decisions: [],
        modifiedFiles: [],
        irreversibleActions: [],
        metrics: {
          startedAt: now - 500,
          elapsedMs: 500,
          promptTokens: 10,
          outputTokens: 10,
          totalTokens: 20,
          modelCalls: 1,
          toolCalls: 0,
          compactions: 0,
          retries: 0,
          lastContextWindow: 4096,
          lastPromptTokens: 10,
        },
        budgets: {
          maxTaskSeconds: 60,
          maxTaskTokens: 4096,
          maxToolCalls: 4,
          maxStageRetries: 1,
          maxModelCalls: 4,
        },
        updatedAt: now,
      };
      seed.put('plans', activePlan);
      seed.db.close();

      expect(() => core.invoke('chat-workspace', { chat: independentChat.id, workspace: wsB.id })).toThrow();
      const afterBlocked = core.invoke('state', undefined) as State;
      expect(afterBlocked.chats.find(c => c.id === independentChat.id)?.workspace).toBe(wsA.id);
    } finally {
      await core.close();
    }
  });
});
