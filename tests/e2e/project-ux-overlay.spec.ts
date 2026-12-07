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

test.describe('Project-Centric UX & Portal OverlayMenu E2E (Mocked Ollama)', () => {
  test('групування проєктів, breadcrumb, перенесення чату, перемикач дозволів та геометрія OverlayMenu в dark і light темах', async () => {
    const dir = tempDir('proj-ux-e2e-');
    const folderA = join(dir, 'repo-a');
    mkdirSync(folderA, { recursive: true });
    writeFileSync(join(folderA, 'index.ts'), 'export const hello = 1;\n');

    const seeded = new Store(join(dir, 'continuum.sqlite'));
    seeded.settings({ ...seeded.settings(), model: 'alpha:latest' });
    seeded.put('workspaces', {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'RepoA',
      root: folderA,
      directory: 1,
      mode: 'read',
      background: 0,
    });
    const chatIds: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      chatIds.push(id);
      seeded.put('chats', {
        id,
        title: `Чат списку ${i}`,
        created: Date.now() - i * 1000,
        autonomous: 0,
        unread: 0,
        workspace: i === 1 ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : '',
      });
    }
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
          models: [{ name: 'alpha:latest', digest: 'a1', size: 4_000_000_000 }],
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
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            capabilities: ['completion', 'tools'],
            model_info: { 'qwen.context_length': 16384 },
          }));
          return;
        }
        if (url === '/api/chat') {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            message: { content: 'Готово' },
            done: true,
            eval_count: 10,
            prompt_eval_count: 20,
            eval_duration: 100_000_000,
          }) + '\n');
          return;
        }
        res.writeHead(404).end();
      });
    });

    await new Promise<void>(resolveReady => ollamaMock.listen(0, '127.0.0.1', resolveReady));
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
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.goto(web.url);
      await expect(page.locator('#continuum-overlay-root')).toBeAttached();

      await page.locator('[data-new-project]').click();
      const createDialog = page.locator('dialog.chat-dialog');
      await expect(createDialog).toBeVisible();
      const dialogScrollMetrics = await createDialog.evaluate(el => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        nameWidth: el.querySelector('input')?.getBoundingClientRect().width ?? 0,
      }));
      expect(dialogScrollMetrics.scrollWidth).toBeLessThanOrEqual(dialogScrollMetrics.clientWidth);
      expect(dialogScrollMetrics.nameWidth).toBeGreaterThanOrEqual(280);
      await page.getByPlaceholder('Напр., Мій веб-застосунок').fill('Проєкт Альфа');
      await page.getByRole('button', { name: 'Створити', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Проєкт Альфа' })).toBeVisible();

      await page.getByRole('button', { name: 'Новий чат у проєкті', exact: true }).click();
      await expect(page.locator('.topbar__crumb')).toHaveText('Проєкт Альфа');
      await page.locator('.topbar__crumb').click();
      await expect(page.getByRole('region', { name: 'Основні налаштування проєкту' })).toBeVisible();
      await page.keyboard.press('Escape');

      const firstMenuBtn = page.locator(`[data-chat-menu="${chatIds[0]}"]`);
      await firstMenuBtn.scrollIntoViewIfNeeded();
      const siblingTitle = page.locator('.chat-history__title', { hasText: 'Чат списку 2' });
      const siblingRowBefore = await siblingTitle.boundingBox();
      const firstRowBefore = await firstMenuBtn.boundingBox();
      const sidebarScrollHeightBefore = await page.locator('.sidebar__history').evaluate(el => el.scrollHeight);
      expect(siblingRowBefore).not.toBeNull();
      expect(firstRowBefore).not.toBeNull();

      await firstMenuBtn.click();
      const overlay = page.locator('#continuum-overlay-root .overlay-menu');
      await expect(overlay).toBeVisible();

      const darkBg = await overlay.evaluate(el => getComputedStyle(el).backgroundColor);
      expect(darkBg).not.toBe('rgba(0, 0, 0, 0)');

      const siblingRowWhileOpen = await siblingTitle.boundingBox();
      const firstRowWhileOpen = await firstMenuBtn.boundingBox();
      const sidebarScrollHeightWhileOpen = await page.locator('.sidebar__history').evaluate(el => el.scrollHeight);
      expect(Math.abs((siblingRowWhileOpen?.y ?? 0) - (siblingRowBefore?.y ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs(((siblingRowWhileOpen?.y ?? 0) - (firstRowWhileOpen?.y ?? 0)) - ((siblingRowBefore?.y ?? 0) - (firstRowBefore?.y ?? 0)))).toBeLessThanOrEqual(1);
      expect(sidebarScrollHeightWhileOpen).toBe(sidebarScrollHeightBefore);

      const box = await overlay.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.x ?? -1)).toBeGreaterThanOrEqual(0);
      expect((box?.y ?? -1)).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1280);
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(720);

      const overflowCheck = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(overflowCheck).toBe(true);

      const secondMenuBtn = page.locator(`[data-chat-menu="${chatIds[1]}"]`);
      await secondMenuBtn.click();
      await expect(page.locator('#continuum-overlay-root .overlay-menu')).toHaveCount(1);

      await page.keyboard.press('Escape');
      await expect(page.locator('#continuum-overlay-root .overlay-menu')).toHaveCount(0);
      const focusedAttr = await page.evaluate(() => document.activeElement?.getAttribute('data-chat-menu'));
      expect(focusedAttr).toBe(chatIds[1]);

      const lastMenuBtn = page.locator(`[data-chat-menu="${chatIds[chatIds.length - 1]}"]`);
      await lastMenuBtn.scrollIntoViewIfNeeded();
      await lastMenuBtn.click();
      await expect(overlay).toBeVisible();
      const bottomMenuBox = await overlay.boundingBox();
      expect((bottomMenuBox?.y ?? 0) + (bottomMenuBox?.height ?? 0)).toBeLessThanOrEqual(720);

      await page.locator('.sidebar').dispatchEvent('pointerdown', { bubbles: true });
      await expect(page.locator('#continuum-overlay-root .overlay-menu')).toHaveCount(0);

      await firstMenuBtn.click();
      await overlay.getByRole('menuitem', { name: 'Перенести в проєкт' }).click();
      await page.getByLabel('Цільовий проєкт').selectOption({ label: 'Проєкт Альфа' });
      await page.getByRole('button', { name: 'Перенести', exact: true }).click();
      await expect(page.locator('dialog.chat-dialog')).toHaveCount(0);

      await page.locator('.chat-history__title[title="Чат списку 1"]').click();
      await expect(page.locator('.topbar__crumb')).toHaveText('Проєкт Альфа');

      const permTrigger = page.locator('[data-chat-permissions-trigger]');
      await expect(permTrigger).toBeVisible();
      await permTrigger.click();
      const permMenu = page.locator('#continuum-overlay-root .permission-picker__menu');
      await expect(permMenu).toBeVisible();
      const permBox = await permMenu.boundingBox();
      expect((permBox?.y ?? -1)).toBeGreaterThanOrEqual(0);
      expect((permBox?.y ?? 0) + (permBox?.height ?? 0)).toBeLessThanOrEqual(720);

      await expect(permTrigger).toContainText('Без доступу');
      await expect(permMenu.getByRole('button',{name:'Вибрати робочу папку'})).toBeVisible();
      await page.keyboard.press('Escape');

      await page.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
      await page.getByRole('combobox', { name: 'Тема' }).selectOption('light');
      await expect(page.locator('.shell')).toHaveAttribute('data-theme', 'light');
      await firstMenuBtn.click();
      await expect(overlay).toBeVisible();
      const lightBg = await overlay.evaluate(el => getComputedStyle(el).backgroundColor);
      expect(lightBg).not.toBe(darkBg);
      await page.keyboard.press('Escape');
    } finally {
      globalThis.fetch = originalFetch;
      await browser.close();
      await web.close();
      ollamaMock.close();
    }
  });

  test('діалог створення проєкту вибирає нову папку з прев’ю та виключає старі зображення і файли зі списку робочих просторів', async () => {
    const dir = tempDir('proj-folder-e2e-');
    const folderExisting = join(dir, 'existing-folder');
    const folderFresh = join(dir, 'fresh-project-dir');
    mkdirSync(folderExisting, { recursive: true });
    mkdirSync(folderFresh, { recursive: true });
    writeFileSync(join(folderFresh, 'index.ts'), 'export const fresh = true;\n');

    const imgBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    const webpBytes = Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64');
    const legacyWebpPath = join(dir, 'cf4f0dcce41099d6de99b7a27e00b48568e4fd295c361567fb5a6c659f8d7900_600.webp');
    const legacyPngPath = join(dir, 'Портрет упевненої моделі в чорному бікіні.png');
    const legacyGamePath = join(dir, 'chrome_game');
    const explicitFilePath = join(dir, 'Упевнена поза в студії.png');
    writeFileSync(legacyWebpPath, webpBytes);
    writeFileSync(legacyPngPath, imgBytes);
    writeFileSync(legacyGamePath, 'saved game');
    writeFileSync(explicitFilePath, imgBytes);

    const seeded = new Store(join(dir, 'continuum.sqlite'));
    seeded.settings({ ...seeded.settings(), model: 'alpha:latest' });
    const legacyChat = seeded.put('chats', {
      id: '12121212-1212-4121-8121-121212121212',
      title: 'Чат зі старими картинками',
      created: Date.now() - 1000,
      autonomous: 0,
      unread: 0,
      workspace: '',
    });
    const refs = seeded.attachImages(legacyChat.id, [webpBytes.toString('base64')]);
    seeded.put('messages', {
      id: '23232323-2323-4232-8232-232323232323',
      chat: legacyChat.id,
      role: 'user',
      content: `Вкладення ${legacyGamePath}\nПереглянь`,
      created: Date.now(),
      images: [imgBytes.toString('base64')],
      attachments: refs,
    });
    seeded.put('workspaces', {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001',
      name: 'cf4f0dcce41099d6de99b7a27e00b48568e4fd295c361567fb5a6c659f8d7900_600.webp',
      root: legacyWebpPath,
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seeded.put('workspaces', {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000002',
      name: 'Портрет упевненої моделі в чорному бікіні.png',
      root: legacyPngPath,
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seeded.put('workspaces', {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000003',
      name: 'chrome_game',
      root: legacyGamePath,
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seeded.put('workspaces', {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000004',
      name: 'Упевнена поза в студії.png',
      root: explicitFilePath,
      directory: 0,
      mode: 'read',
      background: 0,
      origin: 'explicit_file',
    });
    seeded.put('workspaces', {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      name: 'existing-folder',
      root: folderExisting,
      directory: 1,
      mode: 'read',
      background: 0,
      origin: 'folder',
    });
    seeded.db.close();

    const web = await startWeb(dir, resolve('dist/renderer'), 0);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      await page.goto(web.url);

      await page.locator('[data-new-project]').click();
      const createDialog = page.locator('dialog.chat-dialog');
      await expect(createDialog).toBeVisible();

      await expect(createDialog.getByText('Використати наявний робочий простір')).toHaveCount(0);

      await createDialog.getByLabel('Вибрати папку на комп’ютері').check();
      await createDialog.getByLabel('Шлях до папки проєкту').fill(folderFresh);
      await createDialog.getByRole('button', { name: 'Перевірити папку' }).click();
      await expect(createDialog.locator('.create-project__picked')).toContainText('fresh-project-dir');
      await expect(createDialog.locator('.create-project__picked')).toContainText(folderFresh);
      await expect(createDialog.getByLabel('Назва проєкту')).toHaveValue('fresh-project-dir');

      await createDialog.getByLabel('Початковий доступ до папки').selectOption('read_only');
      await page.getByPlaceholder('Напр., Мій веб-застосунок').fill('Проєкт Бета');

      const scrollCheck = await createDialog.evaluate(el => el.scrollWidth <= el.clientWidth);
      expect(scrollCheck).toBe(true);

      await createDialog.getByRole('button', { name: 'Створити' }).click();
      await expect(createDialog).toHaveCount(0);
      await expect(page.getByRole('heading',{name:'Проєкт Бета'})).toBeVisible();
      await page.getByRole('button', { name: 'Новий чат у проєкті', exact: true }).click();
      await expect(page.locator('.topbar__crumb')).toHaveText('Проєкт Бета');
      await page.locator('.topbar__crumb').click();
      await expect(page.getByRole('region', { name: 'Робочі папки проєкту' })).toContainText('fresh-project-dir');
      await expect(page.getByRole('region', { name: 'Робочі папки проєкту' })).toContainText('Лише читання');
    } finally {
      await browser.close();
      await web.close();
    }
  });
});
