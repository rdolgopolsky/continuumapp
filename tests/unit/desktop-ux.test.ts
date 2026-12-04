import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {},
  shell: {},
}));

import { fullWorkspacePermissions } from '../../src/contracts';
import { createCore } from '../../src/main/core';
import { Store } from '../../src/main/database';
import * as ollama from '../../src/main/ollama';
import { Runtime } from '../../src/main/runtime';
import { buildAutoStartConfig } from '../../src/main/windows-launch';
import { pickWorkspace } from '../../src/main/workspaces';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const parent = resolve('continuum-test-data');
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Desktop UX, автозапуск, буфер обміну та сповіщення', () => {
  it('buildAutoStartConfig використовує wscript.exe + start-continuum.vbs без зайвих лапок або powershell.exe з -ExecutionPolicy Bypass', () => {
    const withVbs = makeTempDir('autostart-vbs-');
    writeFileSync(join(withVbs, 'start-continuum.vbs'), 'WScript.Quit 0\n', 'utf8');
    writeFileSync(join(withVbs, 'start-continuum.ps1'), 'Write-Output ok\n', 'utf8');
    const vbsConfig = buildAutoStartConfig(withVbs, 'C:\\Windows');
    expect(vbsConfig.path).toBe('C:\\Windows\\System32\\wscript.exe');
    expect(vbsConfig.args).toEqual([join(withVbs, 'start-continuum.vbs')]);

    const psOnly = makeTempDir('autostart-ps1-');
    writeFileSync(join(psOnly, 'start-continuum.ps1'), 'Write-Output ok\n', 'utf8');
    const psConfig = buildAutoStartConfig(psOnly, 'C:\\Windows');
    expect(psConfig.path).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(psConfig.args).toContain('-ExecutionPolicy');
    expect(psConfig.args).toContain('Bypass');
    expect(psConfig.args.at(-1)).toBe(join(psOnly, 'start-continuum.ps1'));
    expect(psConfig.args.some(arg => arg.startsWith('"') || arg.endsWith('"'))).toBe(false);
  });

  it('core.invoke(send) перевіряє pasted images за magic bytes і передає валідний PNG моделі', async () => {
    const dir = makeTempDir('core-paste-');
    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'fixture' }]);
    const showSpy = vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
      name: 'qwen3.5:9b',
      capabilities: ['completion', 'tools', 'vision'],
      thinkingSupported: true,
      toolsSupported: true,
      contextLength: 8192,
      parameterSize: '9B',
      quantization: 'Q4_K_M',
      family: 'qwen',
    });
    const embedSpy = vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    const seenImages: string[][] = [];
    const completeSpy = vi.spyOn(ollama, 'complete').mockImplementation(async (_settings, messages) => {
      for (const m of messages) {
        if (m.images?.length) seenImages.push(m.images);
      }
      return { content: 'Отримано PNG з буфера.', calls: [], tokens: 12, promptTokens: 40, duration: 50 };
    });

    const core = createCore({
      directory: dir,
      publish: () => undefined,
      notify: () => undefined,
      clearNotifications: () => undefined,
      confirm: async () => false,
      pick: async () => [],
      exportFile: async () => true,
    });

    try {
      const chat = core.invoke('new-chat', '') as { id: string };
      await expect(
        core.invoke('send', {
          chat: chat.id,
          text: 'Перевірка некоректного файлу',
          attachments: [],
          images: [Buffer.from('not-an-image-payload-at-all').toString('base64')],
        }),
      ).rejects.toThrow('Непідтримуваний формат зображення з буфера обміну.');

      const validPngBase64 = readFileSync(resolve('tests/fixtures/vision-red.png')).toString('base64');
      await core.invoke('send', {
        chat: chat.id,
        text: '',
        attachments: [],
        images: [`data:image/png;base64,${validPngBase64}`],
      });

      expect(seenImages.flat()).toContain(validPngBase64);
      const savedMessages = core.invoke('messages', chat.id) as Array<{ role: string; images?: string[] }>;
      expect(savedMessages[0]?.images?.[0]).toBe(validPngBase64);
      expect(modelsSpy).toHaveBeenCalled();
      expect(showSpy).toHaveBeenCalled();
      expect(completeSpy).toHaveBeenCalled();
    } finally {
      await core.close();
      expect(embedSpy).toBeDefined();
    }
  });

  it('Runtime передає chatId у notify під час автономного SEND_MESSAGE', async () => {
    const dir = makeTempDir('runtime-notify-');
    const store = new Store(join(dir, 'continuum.sqlite'));
    const deliveredNotices: Array<{ text: string; chatId?: string }> = [];
    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'fixture' }]);
    const embedSpy = vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    const completeSpy = vi.spyOn(ollama, 'complete').mockResolvedValue({
      content: JSON.stringify({
        action: 'SEND_MESSAGE',
        reason: 'Важливе оновлення',
        text: 'У просторі варто перевірити конфігурацію тестів.',
      }),
      calls: [],
      tokens: 24,
      promptTokens: 120,
      duration: 80,
    });

    const runtime = new Runtime(
      store,
      () => undefined,
      () => undefined,
      (text, chatId) => deliveredNotices.push({ text, chatId }),
    );
    try {
      store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', background: 1, permissions: fullWorkspacePermissions() });
      store.settings({ ...store.settings(), autonomous: true, interval: 1, notifications: true, quietStart: 0, quietEnd: 0 });
      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => deliveredNotices.length, { timeout: 6000 }).toBe(1);
      expect(deliveredNotices).toHaveLength(1);
      expect(deliveredNotices[0]?.chatId).toBeTruthy();
      const targetChat = store.item('chats', deliveredNotices[0]!.chatId!);
      expect(targetChat.unread).toBe(1);
      expect(modelsSpy).toHaveBeenCalled();
      expect(completeSpy).toHaveBeenCalled();
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      expect(embedSpy).toBeDefined();
    }
  });
});
