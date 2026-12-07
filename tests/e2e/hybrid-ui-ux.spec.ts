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

function createSlowMockOllama() {
  let releaseStream: (() => void) | null = null;
  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    if (url === '/api/version') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ version: '0.6.0-mock' }));
      return;
    }
    if (url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        models: [
          { name: 'qwen3.5:9b-q4_K_M', digest: 'd1', size: 5_000_000_000 },
          { name: 'qwen3.5:9b-q8_0', digest: 'd2', size: 9_500_000_000 },
          { name: 'qwen3.6:35b-a3b-q4_K_M', digest: 'd3', size: 22_000_000_000 },
          { name: 'llama3.2:3b', digest: 'd4', size: 2_000_000_000 },
          { name: 'gemma3:4b', digest: 'd5', size: 3_000_000_000 },
          { name: 'mistral:7b', digest: 'd6', size: 4_500_000_000 },
          { name: 'embeddinggemma:latest', digest: 'd7', size: 600_000_000 },
        ],
      }));
      return;
    }
    if (url === '/api/ps') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ models: [] }));
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', part => chunks.push(Buffer.from(part)));
    req.on('end', () => {
      if (url === '/api/show') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { model?: string };
        const name = body.model ?? '';
        if (name.includes('embeddinggemma')) {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ capabilities: ['embedding'] }));
          return;
        }
        const caps = ['completion', 'tools'];
        if (name.includes('qwen3.5')) caps.push('vision');
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          capabilities: caps,
          model_info: { 'qwen.context_length': 32768 },
          details: { parameter_size: name.includes('35b') ? '35B' : name.includes('3b') ? '3B' : name.includes('4b') ? '4B' : name.includes('7b') ? '7B' : '9B', quantization_level: name.includes('q8_0') ? 'Q8_0' : 'Q4_K_M' },
        }));
        return;
      }
      if (url === '/api/chat') {
        void new Promise<void>(resolveDelay => {
          releaseStream = resolveDelay;
          setTimeout(resolveDelay, 250);
        }).then(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            message: { content: 'Відповідь мок-моделі готова.' },
            done: true,
            eval_count: 14,
            prompt_eval_count: 24,
            eval_duration: 100_000_000,
          }) + '\n');
        });
        return;
      }
      res.writeHead(404).end();
    });
  });

  return {
    server,
    release: () => releaseStream?.(),
  };
}

test.describe('Hybrid UI/UX Consolidation — Deterministic E2E (Mocked Ollama)', () => {
  test('Chat Header, Composer, Model Selector, Chat Settings, Permission Selector та Overlay геометрія', async () => {
    const dir = tempDir('hybrid-ui-main-');
    const folderA = join(dir, 'repo-alpha');
    mkdirSync(folderA, { recursive: true });
    writeFileSync(join(folderA, 'app.ts'), 'export const app = 1;\n');

    const seeded = new Store(join(dir, 'continuum.sqlite'));
    seeded.settings({ ...seeded.settings(), model: 'qwen3.5:9b-q4_K_M', adaptiveMode: 'auto' });
    const wsA = seeded.put('workspaces', {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'repo-alpha',
      root: folderA,
      directory: 1,
      mode: 'read',
      background: 0,
      origin: 'folder',
    });
    const project = seeded.put('projects', {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      profileId: seeded.profile,
      name: 'Дуже довга назва тестового проєкту для перевірки скорочення без переповнення',
      description: 'Опис',
      instructions: '',
      workspaceIds: [wsA.id],
      defaultModel: 'qwen3.5:9b-q4_K_M',
      memoryScope: 'project_only',
      defaultMemoryPolicy: 'read-only',
      defaultPermissionPreset: 'read_only',
      skillIds: [],
      resources: [],
      createdAt: Date.now() - 2000,
      updatedAt: Date.now() - 1000,
      pinned: false,
      collapsed: false,
    });
    seeded.put('chats', {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      title: 'Чат проєкту з дуже довгою назвою для перевірки breadcrumbs',
      created: Date.now() - 1000,
      autonomous: 0,
      unread: 0,
      workspace: wsA.id,
      projectId: project.id,
      permissionPolicy: { preset: 'read_only', updatedAt: Date.now() },
      model: 'qwen3.5:9b-q4_K_M',
    });
    seeded.db.close();

    const originalFetch = globalThis.fetch;
    const mock = createSlowMockOllama();
    await new Promise<void>(r => mock.server.listen(0, '127.0.0.1', r));
    const mockPort = (mock.server.address() as { port: number }).port;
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
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.goto(web.url);

      await expect(page.locator('.topbar')).toBeVisible();
      const topbarBox = await page.locator('.topbar').boundingBox();
      expect((topbarBox?.height ?? 999)).toBeLessThanOrEqual(56);
      await expect(page.locator('.conversation__workspace')).toHaveCount(0);
      await expect(page.locator('.chat-privacy')).toHaveCount(0);
      await expect(page.locator('.skills__picker')).toHaveCount(0);

      await page.locator('.chat-history__title', { hasText: 'Чат проєкту' }).click();
      await expect(page.locator('.topbar__crumb')).toHaveText(project.name);
      await expect(page.locator('.welcome__context')).toContainText('repo-alpha');
      await expect(page.locator('.welcome').getByRole('button', { name: 'Відкрити папку' })).toHaveCount(0);

      await expect(page.locator('.model-picker__badge, .model-picker__mode, .model-picker__state')).toHaveCount(0);
      const attachBox = await page.locator('[data-composer-attach]').boundingBox();
      const modelBox = await page.locator('[data-model-selector-trigger]').boundingBox();
      const permBox = await page.locator('[data-chat-permissions-trigger]').boundingBox();
      const sendBox = await page.locator('.composer__send').boundingBox();
      expect(attachBox && modelBox && permBox && sendBox).toBeTruthy();
      expect(attachBox!.x).toBeLessThan(modelBox!.x);
      expect(modelBox!.x).toBeLessThan(permBox!.x);
      expect(permBox!.x).toBeLessThan(sendBox!.x);

      const textarea = page.getByRole('textbox', { name: 'Повідомлення' });
      await textarea.fill(Array.from({ length: 12 }, (_, idx) => `Рядок тексту ${idx}`).join('\n'));
      const taBox = await textarea.boundingBox();
      expect((taBox?.height ?? 999)).toBeLessThanOrEqual(190);
      await textarea.fill('');

      await page.evaluate(() => {
        const area = document.querySelector('textarea[aria-label="Повідомлення"]');
        const dt = new DataTransfer();
        const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
        dt.items.add(new File([bytes], 'paste-shot.png', { type: 'image/png' }));
        area?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
      });
      await expect(page.locator('.composer__attachments .composer__chip')).toHaveCount(1);
      await page.locator('.composer__attachments .composer__chip').click();
      await expect(page.locator('.composer__attachments')).toHaveCount(0);

      const scrollBeforeMenu = await page.locator('.conversation__scroll').boundingBox();
      const settingsBtn = page.locator('[data-chat-settings-trigger]');
      await settingsBtn.click();
      const settingsOverlay = page.locator('#continuum-overlay-root .chat-settings');
      await expect(settingsOverlay).toBeVisible();
      const settingsBox = await settingsOverlay.boundingBox();
      expect(settingsBox!.x).toBeGreaterThanOrEqual(0);
      expect(settingsBox!.y).toBeGreaterThanOrEqual(0);
      expect(settingsBox!.x + settingsBox!.width).toBeLessThanOrEqual(1280);
      expect(settingsBox!.y + settingsBox!.height).toBeLessThanOrEqual(720);
      const scrollWhileMenu = await page.locator('.conversation__scroll').boundingBox();
      expect(Math.abs((scrollWhileMenu?.y ?? 0) - (scrollBeforeMenu?.y ?? 0))).toBeLessThanOrEqual(1);
      await expect(settingsOverlay).toContainText('Лише пам’ять проєкту');
      await page.keyboard.press('Escape');
      await expect(settingsOverlay).toHaveCount(0);
      await expect(settingsBtn).toBeFocused();

      const modelTrigger = page.locator('[data-model-selector-trigger]');
      await expect.poll(async () => {
        await modelTrigger.click();
        const count = await page.locator('#continuum-overlay-root [data-model-option]').count();
        await page.keyboard.press('Escape');
        return count;
      }, { timeout: 15000 }).toBeGreaterThanOrEqual(6);

      await modelTrigger.click();
      const modelMenu = page.locator('#continuum-overlay-root .model-selector__menu');
      await expect(modelMenu).toBeVisible();
      const modelMenuBox = await modelMenu.boundingBox();
      expect(modelMenuBox!.y).toBeGreaterThanOrEqual(0);
      expect(modelMenuBox!.y + modelMenuBox!.height).toBeLessThanOrEqual(720);
      await expect(modelMenu.locator('[data-model-option="embeddinggemma:latest"]')).toHaveCount(0);
      await expect(modelMenu.locator('[data-model-option="qwen3.5:9b-q4_K_M"]')).toContainText('Qwen 3.5 · 9B');
      await expect(modelMenu.locator('[data-model-option="qwen3.5:9b-q8_0"]')).toContainText('Q8_0');
      await page.getByLabel('Пошук моделі').fill('Mistral');
      await expect(modelMenu.locator('[role="option"]')).toHaveCount(1);
      await page.getByLabel('Пошук моделі').fill('');
      await modelMenu.locator('[role="option"]').first().focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Escape');
      await expect(modelMenu).toHaveCount(0);

      const permTrigger = page.locator('[data-chat-permissions-trigger]');
      await expect(permTrigger).toContainText('Тільки читання');
      await permTrigger.click();
      const permMenu = page.locator('#continuum-overlay-root .permission-picker__menu');
      await expect(permMenu).toBeVisible();
      const permMenuBox = await permMenu.boundingBox();
      expect(permMenuBox!.y).toBeGreaterThanOrEqual(0);
      expect(permMenuBox!.y + permMenuBox!.height).toBeLessThanOrEqual(720);
      await permMenu.locator('[data-permission-preset="full"]').click();
      await expect(permMenu.locator('.permission-picker__confirm')).toBeVisible();
      await permMenu.getByRole('button', { name: 'Скасувати' }).click();
      await permMenu.locator('[data-permission-preset="none"]').click();
      await expect(permTrigger).toContainText('Без доступу');
    } finally {
      globalThis.fetch = originalFetch;
      await browser.close();
      await web.close();
      mock.server.close();
    }
  });

  test('Workspace Inspector (3 вкладки, resize min/max, персистентність, браузер) та параметризований Responsive', async () => {
    const dir = tempDir('hybrid-ui-inspector-');
    const folderA = join(dir, 'repo-inspector');
    mkdirSync(folderA, { recursive: true });
    writeFileSync(join(folderA, 'index.ts'), 'export const ok = 1;\n');

    const seeded = new Store(join(dir, 'continuum.sqlite'));
    const ws = seeded.put('workspaces', {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      name: 'repo-inspector',
      root: folderA,
      directory: 1,
      mode: 'read',
      background: 0,
      origin: 'folder',
    });
    seeded.put('chats', {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      title: 'Інспектор чат',
      created: Date.now(),
      autonomous: 0,
      unread: 0,
      workspace: ws.id,
    });
    seeded.db.close();

    const web = await startWeb(dir, resolve('dist/renderer'), 0);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(web.url);
      await page.locator('.chat-history__title', { hasText: 'Інспектор чат' }).click();

      const inspector = page.locator('aside.inspector');
      await expect(inspector).toHaveAttribute('aria-hidden', 'true');

      await page.locator('[data-toggle-right-panel]').click();
      await expect(inspector).toHaveAttribute('aria-hidden', 'false');
      await expect(inspector.getByRole('tab', { name: 'Файли' })).toHaveAttribute('aria-selected', 'true');
      await expect(inspector).toContainText('index.ts');

      await inspector.getByRole('tab', { name: 'Активність' }).click();
      await expect(inspector).toContainText('Стан агента');

      await inspector.getByRole('tab', { name: 'Ресурси' }).click();
      await expect(inspector).toContainText('Dedicated VRAM');
      await expect(inspector).toContainText('Shared GPU пам’ять');

      const separator = inspector.getByRole('separator', { name: 'Змінити ширину правої панелі' });
      const boxBeforeResize = await inspector.boundingBox();
      await separator.focus();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(100);
      const boxAfterResize = await inspector.boundingBox();
      expect(boxAfterResize!.width).toBeGreaterThanOrEqual(boxBeforeResize!.width);
      expect(boxAfterResize!.width).toBeLessThanOrEqual(480);

      await page.reload();
      await expect(page.locator('aside.inspector')).toHaveAttribute('aria-hidden', 'false');
      await expect(inspector.getByRole('tab', { name: 'Файли' })).toHaveAttribute('aria-selected', 'true');
      await page.locator('.chat-history__title', { hasText: 'Інспектор чат' }).click();
      await expect(page.locator('aside.inspector').getByRole('tab', { name: 'Ресурси' })).toHaveAttribute('aria-selected', 'true');
      expect((await inspector.boundingBox())!.width).toBeCloseTo(boxAfterResize!.width);

      for (const [vw, vh] of [
        [2560, 1440],
        [1920, 1080],
        [1600, 900],
        [1366, 768],
        [1280, 720],
        [1024, 768],
        [900, 700],
      ]) {
        await page.setViewportSize({ width: vw, height: vh });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        expect(overflow).toBe(true);
        const sendBox = await page.locator('.composer__send').boundingBox();
        const modelBox = await page.locator('[data-model-selector-trigger]').boundingBox();
        const permBox = await page.locator('[data-chat-permissions-trigger]').boundingBox();
        expect(sendBox && modelBox && permBox).toBeTruthy();
        expect(sendBox!.x + sendBox!.width).toBeLessThanOrEqual(vw);
        expect(modelBox!.width).toBeGreaterThan(24);
        if (vw < 1100) {
          await expect(page.locator('aside.inspector')).toHaveAttribute('aria-hidden', 'true');
        }
      }

      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.locator('aside.inspector')).toHaveAttribute('aria-hidden', 'false');
    } finally {
      await browser.close();
      await web.close();
    }
  });
});
