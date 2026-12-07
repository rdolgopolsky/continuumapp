import { chromium, expect, test } from '@playwright/test';
import type { Page, Request } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function createMockOllama() {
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
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          capabilities: ['completion', 'tools', 'vision'],
          model_info: { 'qwen.context_length': 32768 },
          details: { parameter_size: '9B', quantization_level: name.includes('q8_0') ? 'Q8_0' : 'Q4_K_M' },
        }));
        return;
      }
      if (url === '/api/chat') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          message: { content: 'Аналіз виконано в режимі UI 2.0.' },
          done: true,
          eval_count: 16,
          prompt_eval_count: 32,
          eval_duration: 120_000_000,
        }) + '\n');
        return;
      }
      res.writeHead(404).end();
    });
  });

  return server;
}

async function createProjectWithFolder(page: Page, name: string, folderPath: string) {
  await page.getByRole('button', { name: 'Новий проєкт', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Створити проєкт' });
  await dialog.getByLabel('Вибрати папку на комп’ютері').check();
  await dialog.getByLabel('Шлях до папки проєкту').fill(folderPath);
  await dialog.getByRole('button', { name: 'Перевірити папку' }).click();
  await expect(dialog.getByLabel('Назва проєкту')).not.toHaveValue('');
  await dialog.getByLabel('Назва проєкту').fill(name);
  await dialog.getByLabel('Початковий доступ до папки').selectOption('ask');
  await dialog.getByRole('button', { name: 'Створити', exact: true }).click();
  await page.getByRole('button', { name: `Новий чат у проєкті ${name}`, exact: true }).click();
  await expect(page.locator('.topbar__crumb')).toHaveText(name);
}

test('Сценарій A (Core UI 2.0): проєкт, File Explorer, редактор Monaco, автозбереження при втраті фокуса та Git Diff', async () => {
  const dir = tempDir('ui2-core-a-');
  const folder = join(dir, 'repo-core');
  mkdirSync(join(folder, 'src'), { recursive: true });
  writeFileSync(join(folder, 'src', 'index.ts'), 'export const core = 1;\r\n');
  execFileSync('git', ['init', '--quiet', folder], { windowsHide: true });

  const web = await startWeb(dir, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1466, height: 913 } });
    await page.goto(web.url);
    await expect(page.getByTestId('c2-shell')).toBeVisible();
    await createProjectWithFolder(page, 'CoreProject', folder);

    await page.locator('[data-toggle-right-panel]').click();
    await page.getByRole('tab', { name: 'Файли', exact: true }).click();
    await expect(page.getByTestId('file-explorer')).toBeVisible();
    await expect(page.getByRole('button', { name: 'На рівень вище' })).toHaveCount(0);

    await page.getByRole('button', { name: 'src', exact: true }).click();
    await expect(page.getByRole('button', { name: 'index.ts', exact: true })).toBeVisible();

    await page.getByRole('searchbox', { name: 'Пошук файлів' }).fill('index');
    await expect(page.getByRole('button', { name: 'index.ts', exact: true })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Пошук файлів' }).fill('');

    await page.getByRole('button', { name: 'index.ts', exact: true }).click();
    const editor = page.locator('.monaco-editor');
    await expect(editor).toBeVisible();
    await editor.locator('.view-line').first().click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('End');
    await page.keyboard.type(' _saved');
    const [saveRes] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/save-chat-file'), { timeout: 10_000 }),
      page.getByRole('tab', { name: 'Файли', exact: true }).click(),
    ]);
    expect(saveRes.ok()).toBe(true);
    await expect.poll(() => readFileSync(join(folder, 'src', 'index.ts'), 'utf8')).toContain('_saved');

    await page.getByRole('tab', { name: 'Зміни', exact: true }).click();
    await page.getByRole('button', { name: 'Зміни Git', exact: true }).click();
    await page.getByRole('button', { name: /index\.ts/u }).click();
    await expect(page.locator('.monaco-diff-editor')).toBeVisible();
  } finally {
    await browser.close();
    await web.close();
  }
});

test('Сценарій B (Core UI 2.0): сувора контекстна ізоляція між проєктами та незалежним чатом', async () => {
  const dir = tempDir('ui2-core-b-');
  const folderA = join(dir, 'folder-a');
  const folderB = join(dir, 'folder-b');
  mkdirSync(folderA, { recursive: true });
  mkdirSync(folderB, { recursive: true });
  writeFileSync(join(folderA, 'alpha.txt'), 'alpha\r\n');
  writeFileSync(join(folderB, 'beta.txt'), 'beta\r\n');

  const web = await startWeb(dir, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1466, height: 913 } });
    await page.goto(web.url);

    const firstTree = page.waitForResponse(res => res.url().endsWith('/api/chat-tree'), { timeout: 10_000 });
    await createProjectWithFolder(page, 'Alpha', folderA);
    const chatA = (await firstTree).request().postDataJSON().chat;

    await createProjectWithFolder(page, 'Beta', folderB);
    await page.locator('[data-toggle-right-panel]').click();
    await page.getByRole('tab', { name: 'Файли', exact: true }).click();
    await expect(page.getByRole('button', { name: 'beta.txt', exact: true })).toBeVisible();

    let release: () => void = () => undefined;
    const gate = new Promise<void>(resolveGate => { release = resolveGate; });
    const isTreeA = (req: Request) => req.url().endsWith('/api/chat-tree') && req.postDataJSON()?.chat === chatA;
    let intercept = true;
    await page.route('**/api/chat-tree', async route => {
      if (!intercept || !isTreeA(route.request())) return route.continue();
      intercept = false;
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response });
    });

    const waitA = page.waitForRequest(isTreeA, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Alpha', exact: true }).click();
    await waitA;
    await page.getByRole('button', { name: 'Beta', exact: true }).click();
    const waitDone = page.waitForResponse(res => isTreeA(res.request()), { timeout: 10_000 });
    release();
    await (await waitDone).finished();

    await expect(page.getByRole('button', { name: 'beta.txt', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'alpha.txt', exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Новий чат', exact: true }).first().click();
    await expect(page.locator('.topbar__crumb')).toHaveCount(0);
    await expect(page.getByText('Робочу папку до цього чату ще не прив’язано.')).toBeVisible();
  } finally {
    await browser.close();
    await web.close();
  }
});

test('Сценарій C (Core UI 2.0): живий запуск, Composer, ModelSelector, PermissionSelector, ActivityBlock і миттєве відкликання прав', async () => {
  const dir = tempDir('ui2-core-c-');
  const folder = join(dir, 'repo-chat');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'readme.md'), '# Core\n');

  const seeded = new Store(join(dir, 'continuum.sqlite'));
  seeded.settings({ ...seeded.settings(), model: 'qwen3.5:9b-q4_K_M', adaptiveMode: 'auto' });
  const ws = seeded.put('workspaces', {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'repo-chat',
    root: folder,
    directory: 1,
    mode: 'write',
    background: 0,
    origin: 'folder',
  });
  seeded.put('chats', {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Робочий чат UI 2.0',
    created: Date.now(),
    autonomous: 0,
    unread: 0,
    workspace: ws.id,
    permissionPolicy: { preset: 'read_only', updatedAt: Date.now() },
    model: 'qwen3.5:9b-q4_K_M',
  });
  seeded.db.close();

  const originalFetch = globalThis.fetch;
  const mock = createMockOllama();
  await new Promise<void>(r => mock.listen(0, '127.0.0.1', r));
  const mockPort = (mock.address() as { port: number }).port;
  globalThis.fetch = async (input, init) => {
    const parsed = new URL(input instanceof Request ? input.url : input.toString());
    if (parsed.origin === 'http://127.0.0.1:11434') {
      parsed.port = String(mockPort);
      return originalFetch(parsed.toString(), init);
    }
    return originalFetch(input, init);
  };

  const web = await startWeb(dir, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1466, height: 913 } });
    await page.goto(web.url);
    await page.locator('.chat-history__title', { hasText: 'Робочий чат UI 2.0' }).click();

    await expect(page.getByTestId('status-bar')).toContainText('repo-chat');
    await page.locator('[data-model-selector-trigger]').click();
    const modelMenu = page.locator('#continuum-overlay-root .model-selector__menu');
    await expect(modelMenu).toBeVisible();
    await expect(modelMenu.locator('[data-model-option="embeddinggemma:latest"]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    const permTrigger = page.locator('[data-chat-permissions-trigger]');
    await expect(permTrigger).toContainText('Тільки читання');
    await permTrigger.click();
    const permMenu = page.locator('#continuum-overlay-root .permission-picker__menu');
    await permMenu.locator('[data-permission-preset="none"]').click();
    await expect(permTrigger).toContainText('Без доступу');

    const input = page.getByRole('textbox', { name: 'Повідомлення', exact: true });
    await input.fill('Привіт Continuum UI 2.0');
    await page.locator('.composer__send').click();
    await expect(page.locator('.c2-msg--user').last()).toContainText('Привіт Continuum UI 2.0');
    await expect(page.locator('.c2-msg--agent').last()).toContainText('Аналіз виконано в режимі UI 2.0.', { timeout: 15_000 });
  } finally {
    globalThis.fetch = originalFetch;
    await browser.close();
    await web.close();
    mock.close();
  }
});

test('Сценарій D (Core UI 2.0): одночасні панелі, Splitters без range-повзунків, теми dark/light, responsive та екрани Phase 3', async () => {
  const dir = tempDir('ui2-core-d-');
  const folder = join(dir, 'repo-layout');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'main.ts'), 'export const ready = true;\n');

  const seeded = new Store(join(dir, 'continuum.sqlite'));
  const ws = seeded.put('workspaces', {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'repo-layout',
    root: folder,
    directory: 1,
    mode: 'read',
    background: 0,
    origin: 'folder',
  });
  seeded.put('chats', {
    id: '44444444-4444-4444-8444-444444444444',
    title: 'Макет панелей UI 2.0',
    created: Date.now(),
    autonomous: 0,
    unread: 0,
    workspace: ws.id,
  });
  seeded.db.close();

  const web = await startWeb(dir, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1466, height: 913 } });
    await page.goto(web.url);
    await page.locator('.chat-history__title', { hasText: 'Макет панелей UI 2.0' }).click();

    await page.locator('[data-toggle-right-panel]').click();
    await page.getByRole('button', { name: 'Інтегрований термінал', exact: true }).click();
    await expect(page.getByTestId('sidebar')).toBeVisible();
    await expect(page.getByTestId('right-workspace')).toBeVisible();
    await expect(page.getByTestId('integrated-terminal')).toBeVisible();
    await expect(page.getByTestId('status-bar')).toBeVisible();
    await expect(page.locator('input[type=range]')).toHaveCount(0);

    const leftBefore = await page.getByTestId('sidebar').boundingBox();
    const leftSep = page.getByRole('separator', { name: 'Розділювач ширини лівої панелі' });
    await leftSep.focus();
    await page.keyboard.press('ArrowRight');
    const leftAfter = await page.getByTestId('sidebar').boundingBox();
    expect(leftAfter!.width).toBeGreaterThan(leftBefore!.width);

    const rightBefore = await page.getByTestId('right-workspace').boundingBox();
    const rightSep = page.getByRole('separator', { name: 'Змінити ширину правої панелі' });
    await rightSep.focus();
    await page.keyboard.press('ArrowLeft');
    const rightAfter = await page.getByTestId('right-workspace').boundingBox();
    expect(rightAfter!.width).toBeGreaterThan(rightBefore!.width);

    const termBefore = await page.getByTestId('integrated-terminal').boundingBox();
    const termSep = page.getByRole('separator', { name: 'Розділювач висоти термінала' });
    await termSep.focus();
    await page.keyboard.press('ArrowUp');
    const termAfter = await page.getByTestId('integrated-terminal').boundingBox();
    expect(termAfter!.height).toBeGreaterThan(termBefore!.height);

    for (const [label, expected] of [
      ['Вхідні', 'Вхідні'],
      ['Навички', 'Навички'],
      ['Завдання', 'Завдання'],
      ['Пам’ять', 'Пам’ять'],
      ['Автономність', 'Автономність'],
      ['Експеримент', 'Експеримент'],
      ['Журнал активності', 'Журнал активності'],
      ['Налаштування', 'Налаштування'],
    ]) {
      await page.getByRole('navigation').getByRole('button', { name: label, exact: true }).click();
      await expect(page.locator('.page h1')).toHaveText(expected);
    }

    await page.getByRole('combobox', { name: 'Тема' }).selectOption('light');
    await expect(page.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'light');
    const lightBg = await page.getByTestId('c2-shell').evaluate(el => getComputedStyle(el).backgroundColor);
    expect(lightBg).not.toBe('rgb(18, 19, 24)');

    for (const vp of [
      { width: 1466, height: 913 },
      { width: 1366, height: 768 },
      { width: 900, height: 680 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(overflow).toBe(true);
    }
  } finally {
    await browser.close();
    await web.close();
  }
});
