import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCore } from '../../src/main/core';
import type { Host } from '../../src/main/core';
import { models } from '../../src/main/ollama';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function liveHost(directory: string): Host {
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

describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Background Autonomy — A/B Comparison Live', () => {
  it('порівнює інтерактивну відповідь із вимкненою та увімкненою фоновою автономністю без накладання інференсу', async () => {
    const targetModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
    const available = await models();
    const installed = available.find(m => m.name === targetModel || m.name === targetModel + ':latest');
    expect(installed).toBeDefined();

    const dir = tempDir('ab-live-');
    const core = createCore(liveHost(dir));
    try {
      const s0 = core.invoke('state', undefined) as { settings: Record<string, unknown> };
      core.invoke('settings', { ...s0.settings, model: installed!.name, autonomous: false });
      const chatA = core.invoke('new-chat', '') as { id: string };
      const t0 = Date.now();
      await core.invoke('send', { chat: chatA.id, text: 'Напиши одним коротким реченням число 42.', attachments: [] });
      const durationA = Date.now() - t0;
      const msgsA = core.invoke('messages', chatA.id) as Array<{ role: string; content: string }>;
      expect(msgsA.some(m => m.role === 'assistant' && m.content.trim().length > 0)).toBe(true);

      core.invoke('settings', { ...s0.settings, model: installed!.name, autonomous: true, interval: 1 });
      const chatB = core.invoke('new-chat', '') as { id: string };
      const t1 = Date.now();
      await core.invoke('send', { chat: chatB.id, text: 'Напиши одним коротким реченням число 84.', attachments: [] });
      const durationB = Date.now() - t1;
      const msgsB = core.invoke('messages', chatB.id) as Array<{ role: string; content: string }>;
      expect(msgsB.some(m => m.role === 'assistant' && m.content.trim().length > 0)).toBe(true);

      const metricsData = await (core.invoke('metrics', undefined) as Promise<{
        inferenceTelemetry?: Array<{ overlapDetected: boolean }>;
      }>);
      expect(metricsData.inferenceTelemetry?.every(e => !e.overlapDetected)).toBe(true);
      expect(durationA).toBeGreaterThan(0);
      expect(durationB).toBeGreaterThan(0);
    } finally {
      await core.close();
    }
  }, 180_000);
});
