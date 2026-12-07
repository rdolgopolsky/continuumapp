import { chromium, expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

test.describe('Hybrid UI/UX — Visual Acceptance Screenshots (Mocked Ollama)', () => {
  test('формує 13 скриншотів ключових станів інтерфейсу в темній, світлій і компактній темах', async ({}, testInfo) => {
    const dir = tempDir('hybrid-ui-visual-');
    const folder = join(dir, 'chrome_game');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'game.ts'), 'export const score = 100;\n');
    writeFileSync(join(dir, 'design-note.md'), '# Notes');

    const seeded = new Store(join(dir, 'continuum.sqlite'));
    seeded.settings({ ...seeded.settings(), model: 'qwen3.5:9b', adaptiveMode: 'auto' });
    const ws = seeded.put('workspaces', {
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      name: 'chrome_game',
      root: folder,
      directory: 1,
      mode: 'read',
      background: 0,
      origin: 'folder',
    });
    const project = seeded.put('projects', {
      id: '11111111-2222-4333-8444-555555555555',
      profileId: seeded.profile,
      name: 'Android_game',
      description: 'Ігровий проєкт',
      instructions: '',
      workspaceIds: [ws.id],
      defaultModel: 'qwen3.5:9b',
      memoryScope: 'global_and_project',
      defaultMemoryPolicy: 'normal',
      defaultPermissionPreset: 'read_only',
      skillIds: [],
      resources: [],
      createdAt: Date.now() - 5000,
      updatedAt: Date.now() - 1000,
      pinned: false,
      collapsed: false,
    });
    const projChat = seeded.put('chats', {
      id: '22222222-3333-4444-8555-666666666666',
      title: 'Оптимізація рендеру',
      created: Date.now() - 2000,
      autonomous: 0,
      unread: 0,
      workspace: ws.id,
      projectId: project.id,
      permissionPolicy: { preset: 'read_only', updatedAt: Date.now() },
      model: 'qwen3.5:9b',
    });
    const activeChat = seeded.put('chats', {
      id: '33333333-4444-4555-8666-777777777777',
      title: 'Активне завдання',
      created: Date.now() - 1000,
      autonomous: 0,
      unread: 0,
      workspace: ws.id,
      projectId: project.id,
      permissionPolicy: { preset: 'ask', updatedAt: Date.now() },
      model: 'qwen3.5:9b',
    });
    seeded.put('messages', {
      id: '44444444-5555-4666-8777-888888888888',
      chat: activeChat.id,
      role: 'user',
      content: 'Перевір продуктивність головного циклу',
      created: Date.now() - 900,
    });
    seeded.put('runs', {
      id: '55555555-6666-4777-8888-999999999999',
      taskId: 'task-visual-1',
      chatId: activeChat.id,
      messageId: '44444444-5555-4666-8777-888888888888',
      correlationId: 'corr-1',
      workspaceId: ws.id,
      status: 'running',
      startedAt: Date.now() - 500,
      iterations: 1,
      tokens: 42,
      operations: [{
        operationId: 'op-1',
        taskId: 'task-visual-1',
        messageId: '44444444-5555-4666-8777-888888888888',
        correlationId: 'corr-1',
        tool: 'workspace_read_file',
        label: 'Читання game.ts',
        target: 'game.ts',
        status: 'running',
        startedAt: Date.now() - 200,
      }],
      changes: [],
    });
    seeded.db.close();

    const originalFetch = globalThis.fetch;
    const ollamaMock = createServer((req, res) => {
      const url = req.url ?? '/';
      if (url === '/api/version') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ version: '0.6.0-mock' }));
        return;
      }
      if (url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          models: [
            { name: 'qwen3.5:9b', digest: 'd1', size: 5_000_000_000 },
            { name: 'qwen3.6:35b', digest: 'd2', size: 22_000_000_000 },
          ],
        }));
        return;
      }
      if (url === '/api/ps') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ models: [] }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ capabilities: ['completion', 'tools', 'vision'] }));
    });
    await new Promise<void>(r => ollamaMock.listen(0, '127.0.0.1', r));
    const mockPort = (ollamaMock.address() as { port: number }).port;
    globalThis.fetch = async (input, init) => {
      const parsed = new URL(input instanceof Request ? input.url : input.toString());
      if (parsed.origin === 'http://127.0.0.1:11434') {
        parsed.port = String(mockPort);
        return originalFetch(parsed.toString(), init);
      }
      return originalFetch(input, init);
    };

    const web = await startWeb(dir, resolve('dist/renderer'), 0);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(web.url);

      const attachShot = async (name: string) => {
        const buf = await page.screenshot({ fullPage: false });
        await testInfo.attach(name, { body: buf, contentType: 'image/png' });
      };

      await expect(page.locator('.welcome')).toBeVisible();
      await attachShot('01-new-independent-chat.png');

      await page.locator('.chat-history__title', { hasText: projChat.title }).click();
      await expect(page.locator('.welcome__context')).toContainText('Android_game / chrome_game');
      await attachShot('02-project-chat-with-workspace.png');

      await page.locator('[data-model-selector-trigger]').click();
      await expect(page.locator('#continuum-overlay-root .model-selector__menu')).toBeVisible();
      await attachShot('03-model-selector-open.png');
      await page.keyboard.press('Escape');

      await page.locator('[data-chat-permissions-trigger]').click();
      await expect(page.locator('#continuum-overlay-root .permission-picker__menu')).toBeVisible();
      await attachShot('04-permission-selector-open.png');
      await page.keyboard.press('Escape');

      await page.locator('[data-chat-settings-trigger]').click();
      await expect(page.locator('#continuum-overlay-root .chat-settings')).toBeVisible();
      await attachShot('05-chat-settings-open.png');
      await page.keyboard.press('Escape');

      await page.locator('[data-toggle-right-panel]').click();
      await expect(page.locator('aside.inspector')).toHaveAttribute('aria-hidden', 'false');
      await attachShot('06-inspector-files.png');

      await page.locator('aside.inspector').getByRole('tab', { name: 'Активність' }).click();
      await attachShot('07-inspector-activity.png');

      await page.locator('aside.inspector').getByRole('tab', { name: 'Ресурси' }).click();
      await attachShot('08-inspector-resources.png');

      await page.locator('.chat-history__title', { hasText: 'Активне завдання' }).click();
      await expect(page.locator('.activity')).toBeVisible();
      await attachShot('09-active-agent-task.png');

      await page.evaluate(() => {
        const area = document.querySelector('textarea[aria-label="Повідомлення"]');
        const dt = new DataTransfer();
        const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
        dt.items.add(new File([bytes], 'screen-1.png', { type: 'image/png' }));
        dt.items.add(new File([bytes], 'screen-2.png', { type: 'image/png' }));
        area?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
      });
      await expect(page.locator('.composer__attachments .composer__chip')).toHaveCount(2);
      await attachShot('10-composer-attachments.png');

      await page.setViewportSize({ width: 1024, height: 768 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await attachShot('11-compact-window.png');

      await page.setViewportSize({ width: 1440, height: 900 });
      await attachShot('13-dark-theme.png');

      await page.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
      await page.getByRole('combobox', { name: 'Тема' }).selectOption('light');
      await expect(page.locator('.shell')).toHaveAttribute('data-theme', 'light');
      await page.locator('.chat-history__title', { hasText: projChat.title }).click();
      await attachShot('12-light-theme.png');
    } finally {
      globalThis.fetch = originalFetch;
      await browser.close();
      await web.close();
      ollamaMock.close();
    }
  });
});
