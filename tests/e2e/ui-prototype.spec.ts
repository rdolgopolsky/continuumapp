import { chromium, expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { resolve } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let baseUrl: string;
let browser: Browser;

test.beforeAll(async () => {
  server = await createServer({
    configFile: resolve(process.cwd(), 'tools/ui-prototype/vite.config.ts'),
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
    },
  });
  await server.listen();
  const address = server.httpServer?.address();
  const port = typeof address === 'object' && address ? address.port : 32170;
  baseUrl = `http://127.0.0.1:${port}/`;
  browser = await chromium.launch({ headless: true });
});

test.afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function openPrototype(page: Page, query = '') {
  const url = `${baseUrl}${query ? (query.startsWith('?') ? query : `?${query}`) : ''}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('c2-shell')).toBeVisible();
}

test('Layout, відсутність горизонтального скролу та адаптивність на 1920..1024', async () => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', err => consoleErrors.push(err.message));

  await openPrototype(page, '?scenario=project-chat&demo=hidden');

  for (const vp of [
    { width: 1920, height: 1080 },
    { width: 1466, height: 913 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(80);
    const metrics = await page.evaluate(() => {
      const doc = document.documentElement;
      const composer = document.querySelector('[data-testid="message-composer"]')?.getBoundingClientRect();
      const sendBtn = document.querySelector('[aria-label="Надіслати повідомлення"], [aria-label="Зупинити активне завдання"]')?.getBoundingClientRect();
      const rangeCount = document.querySelectorAll('input[type="range"]').length;
      return {
        scrollW: doc.scrollWidth,
        clientW: doc.clientWidth,
        composerWidth: composer?.width ?? 0,
        composerRight: composer?.right ?? 0,
        sendVisible: Boolean(sendBtn && sendBtn.width > 0 && sendBtn.right <= window.innerWidth),
        rangeCount,
      };
    });
    expect(metrics.scrollW).toBeLessThanOrEqual(metrics.clientW);
    expect(metrics.composerWidth).toBeGreaterThan(220);
    expect(metrics.composerRight).toBeLessThanOrEqual(vp.width);
    expect(metrics.sendVisible).toBe(true);
    expect(metrics.rangeCount).toBe(0);
  }

  expect(consoleErrors).toEqual([]);
  await context.close();
});

test('Resize панелей перетягуванням і клавіатурою та збереження буферів', async () => {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=multi-terminal&demo=hidden');
  await expect(page.getByTestId('right-workspace')).toBeVisible();
  await page.getByRole('tab', { name: 'Редактор' }).click();

  const sidebarBefore = (await page.getByTestId('sidebar').boundingBox())!.width;
  const sidebarSep = page.getByRole('separator', { name: 'Розділювач ширини лівої панелі' });
  await sidebarSep.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const sidebarAfter = (await page.getByTestId('sidebar').boundingBox())!.width;
  expect(sidebarAfter).toBeGreaterThan(sidebarBefore);

  const rightSep = page.getByRole('separator', { name: 'Розділювач ширини правої панелі' });
  const rightBox = (await rightSep.boundingBox())!;
  const rightBefore = (await page.getByTestId('right-workspace').boundingBox())!.width;
  await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + rightBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(rightBox.x - 160, rightBox.y + rightBox.height / 2);
  await page.mouse.up();
  const rightAfter = (await page.getByTestId('right-workspace').boundingBox())!.width;
  expect(rightAfter).toBeGreaterThan(rightBefore + 100);

  const termSep = page.getByRole('separator', { name: 'Розділювач висоти термінала' });
  const termBefore = (await page.getByTestId('integrated-terminal').boundingBox())!.height;
  await termSep.focus();
  await page.keyboard.press('ArrowUp');
  const termAfter = (await page.getByTestId('integrated-terminal').boundingBox())!.height;
  expect(termAfter).toBeGreaterThan(termBefore);

  const explorerSep = page.getByRole('separator', { name: 'Розділювач між деревом файлів та редактором' });
  const explorerBefore = (await page.getByTestId('file-explorer').boundingBox())!.width;
  await explorerSep.focus();
  await page.keyboard.press('ArrowRight');
  const explorerAfter = (await page.getByTestId('file-explorer').boundingBox())!.width;
  expect(explorerAfter).toBeGreaterThan(explorerBefore);

  await context.close();
});

test('Портальні контекстні меню без layout shift, клавіатура та фокусування', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=file-explorer&demo=hidden');

  const targetFile = page.locator('[data-vfs-path="src/main.ts"]');
  const neighborFile = page.locator('[data-vfs-path="src/player.ts"]');
  const beforeNeighbor = await neighborFile.boundingBox();
  await targetFile.click({ button: 'right' });

  const menu = page.getByRole('menu', { name: 'Контекстне меню main.ts' });
  await expect(menu).toBeVisible();
  const menuBox = await menu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(1440);
  expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(900);

  const afterNeighbor = await neighborFile.boundingBox();
  expect(afterNeighbor!.y).toBe(beforeNeighbor!.y);
  expect(afterNeighbor!.x).toBe(beforeNeighbor!.x);

  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await context.close();
});

test('File Explorer: вкладене дерево, створення, F2 rename та підтвердження видалення', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=file-explorer&demo=hidden');

  await page.locator('[data-vfs-path="src"]').click();
  await page.locator('[data-vfs-path="src"]').click();
  await page.getByRole('button', { name: 'Створити файл' }).click();
  const createInput = page.getByRole('textbox', { name: 'Назва нового файла' });
  await createInput.fill('demo-item.ts');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tablist', { name: 'Відкриті вкладки редактора' })).toContainText('demo-item.ts');

  await page.getByRole('tab', { name: 'Файли' }).click();
  await expect(page.locator('[data-vfs-path="src/demo-item.ts"]')).toBeVisible();
  const createdItem = page.locator('[data-vfs-path="src/demo-item.ts"]');
  await createdItem.focus();
  await page.keyboard.press('F2');
  const renameInput = page.getByRole('textbox', { name: 'Перейменувати demo-item.ts' });
  await renameInput.fill('renamed-item.ts');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-vfs-path="src/renamed-item.ts"]')).toBeVisible();

  const renamedItem = page.locator('[data-vfs-path="src/renamed-item.ts"]');
  await renamedItem.focus();
  await page.keyboard.press('Delete');
  const confirmDialog = page.getByRole('dialog', { name: 'Підтвердити видалення' });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Видалити' }).click();
  await expect(page.locator('[data-vfs-path="src/renamed-item.ts"]')).toHaveCount(0);

  await context.close();
});

test('Code Editor: вкладки, dirty state, Ctrl+S, автозбереження, read-only та конфлікти', async () => {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=multi-tab-editor&demo=hidden');

  const tabs = page.getByRole('tablist', { name: 'Відкриті вкладки редактора' }).getByRole('tab');
  expect(await tabs.count()).toBeGreaterThanOrEqual(4);

  const monaco = page.getByTestId('monaco-surface');
  await expect(monaco).toBeVisible();
  await monaco.click();
  await page.keyboard.type('// edit');

  const activeTab = page.getByRole('tablist', { name: 'Відкриті вкладки редактора' }).locator('[aria-selected="true"]');
  await expect(activeTab.locator('[aria-label="Незбережені зміни"]')).toBeVisible();

  await page.getByRole('button', { name: 'Зберегти файл (Ctrl+S)' }).click();
  await expect(activeTab.locator('[aria-label="Незбережені зміни"]')).toHaveCount(0);

  await openPrototype(page, '?scenario=file-conflict&demo=hidden');
  await expect(page.getByTestId('file-conflict-banner')).toBeVisible();
  await page.getByRole('button', { name: 'Порівняти версії' }).click();
  await expect(page.getByTestId('diff-viewer')).toBeVisible();

  await context.close();
});

test('Integrated Terminal: 3 незалежні сесії, команди, збереження буферів і контекстне меню', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=multi-terminal&demo=hidden');

  const tablist = page.getByRole('tablist', { name: 'Термінальні сесії' });
  await expect(tablist.getByRole('tab')).toHaveCount(3);
  expect(await page.locator('input[type="range"]').count()).toBe(0);

  const termViewport = page.getByTestId('integrated-terminal').locator('.c2-terminal__xterm');
  await termViewport.click();
  await page.keyboard.type('pwd');
  await page.keyboard.press('Enter');
  await expect(termViewport).toHaveAttribute('data-session-id', 'term-ps-1');
  const linesAfterCmd = Number(await termViewport.getAttribute('data-buffer-lines'));
  expect(linesAfterCmd).toBeGreaterThan(9);

  await tablist.getByRole('tab', { name: 'PowerShell 2' }).click();
  await expect(termViewport).toHaveAttribute('data-session-id', 'term-ps-2');

  await page.keyboard.press('Control+Backquote');
  await expect(page.getByTestId('integrated-terminal')).toHaveCount(0);
  await page.keyboard.press('Control+Backquote');
  await expect(page.getByTestId('integrated-terminal')).toBeVisible();
  await tablist.getByRole('tab', { name: 'PowerShell 1' }).click();
  expect(Number(await termViewport.getAttribute('data-buffer-lines'))).toBe(linesAfterCmd);

  await page.getByRole('button', { name: 'Меню термінала' }).click();
  await expect(page.getByRole('menu', { name: 'Дії термінала' })).toBeVisible();
  await page.keyboard.press('Escape');

  await context.close();
});

test('Composer, Model Selector, Permission Selector, Chat Settings та Project Settings', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=active-run&demo=hidden');

  await expect(page.getByTestId('model-selector-trigger')).toBeDisabled();
  await page.getByRole('button', { name: 'Зупинити активне завдання' }).click();
  await expect(page.getByTestId('model-selector-trigger')).toBeEnabled();

  await page.getByTestId('model-selector-trigger').click();
  const modelList = page.getByRole('listbox', { name: 'Вибір демонстраційної моделі' });
  await expect(modelList).toContainText('Демо-дані (fixture)');
  await page.keyboard.press('Escape');

  await page.getByTestId('permission-selector-trigger').click();
  const permList = page.getByRole('listbox', { name: 'Режим дозволів чату' });
  await permList.getByRole('option', { name: /Тільки читання/ }).click();

  await openPrototype(page, '?scenario=new-independent-chat&demo=hidden');
  await page.getByTestId('chat-settings-trigger').click();
  await expect(page.getByTestId('chat-settings-folder-status')).toHaveText('Без робочої папки');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Створити новий проєкт' }).click();
  const projDialog = page.getByRole('dialog', { name: 'Новий демонстраційний проєкт' });
  await expect(projDialog).toBeVisible();
  await projDialog.getByLabel('Назва проєкту').fill('Тест UI 2.0');
  await projDialog.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByTestId('sidebar')).toContainText('Тест UI 2.0');

  await context.close();
});

test('Теми dark/light, локальне сховище, скидання, додаткові екрани та Component Gallery', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=project-chat');

  const nav = page.getByRole('navigation', { name: 'Розділи Continuum' });
  for (const [label, testId] of [
    ['Вхідні', 'screen-inbox'],
    ['Завдання', 'screen-tasks'],
    ['Пам’ять', 'screen-memory'],
    ['Навички', 'screen-skills'],
    ['Автономність', 'screen-autonomy'],
    ['Експеримент', 'screen-experiment'],
    ['Журнал активності', 'screen-log'],
  ] as const) {
    await nav.getByRole('button', { name: new RegExp(label) }).click();
    await expect(page.getByTestId(testId)).toBeVisible();
  }

  await page.getByRole('button', { name: 'Налаштування' }).click();
  await expect(page.getByTestId('screen-settings')).toBeVisible();

  await page.keyboard.press('Control+Shift+G');
  await expect(page.getByTestId('component-gallery')).toBeVisible();

  await page.getByRole('button', { name: /Тема:/ }).click();
  await expect(page.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'light');

  const keys = await page.evaluate(() => Object.keys(window.localStorage));
  expect(keys).toContain('continuum-ui2-prototype:v1');
  expect(keys.some(k => k.startsWith('continuum-files:') || k.startsWith('continuum-terminal:'))).toBe(false);

  await page.getByRole('button', { name: 'Скинути демонстраційний стан' }).click();
  await expect(page.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'dark');

  await context.close();
});

test('Settings: 7 категорій, обмежена ширина, вертикальні рядки та компактні числові поля', async () => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=project-chat&screen=settings&demo=hidden');

  const tablist = page.getByRole('tablist', { name: 'Категорії налаштувань' });
  await expect(tablist.getByRole('tab')).toHaveCount(7);
  await expect(page.locator('h1', { hasText: 'Налаштування' })).toHaveCount(0);
  await expect(page.getByTestId('chat-header').getByRole('button', { name: /термінал/i })).toHaveCount(0);

  const layoutMetrics = await page.evaluate(() => {
    const shell = document.querySelector('[data-testid="settings-layout"]')?.getBoundingClientRect();
    const content = document.querySelector('[data-testid="settings-content"]')?.getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll('.c2-setting-row')).slice(0, 3).map(el => el.getBoundingClientRect());
    return {
      shellW: shell?.width ?? 0,
      shellLeft: shell?.left ?? 0,
      contentW: content?.width ?? 0,
      row0Bottom: rows[0]?.bottom ?? 0,
      row1Top: rows[1]?.top ?? 0,
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    };
  });

  expect(layoutMetrics.shellW).toBeLessThanOrEqual(1100);
  expect(layoutMetrics.shellLeft).toBeGreaterThan(200);
  expect(layoutMetrics.contentW).toBeLessThanOrEqual(820);
  expect(layoutMetrics.row1Top).toBeGreaterThanOrEqual(layoutMetrics.row0Bottom - 1);
  expect(layoutMetrics.scrollW).toBeLessThanOrEqual(layoutMetrics.clientW);

  await tablist.getByRole('tab', { name: 'Автономність' }).click();
  const numBox = await page.locator('#setting-interval input[type="number"]').boundingBox();
  expect(numBox).not.toBeNull();
  expect(numBox!.width).toBeLessThanOrEqual(140);

  await tablist.getByRole('tab', { name: 'Пам’ять' }).click();
  const selBox = await page.locator('#setting-embedding-model select').boundingBox();
  expect(selBox).not.toBeNull();
  expect(selBox!.width).toBeLessThanOrEqual(260);

  for (const vp of [
    { width: 1466, height: 913 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(80);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  }

  await context.close();
});

test('Settings: пошук, вибір теми, режим продуктивності, CPU offload, ручний режим та валідація', async () => {
  const context = await browser.newContext({ viewport: { width: 1466, height: 913 } });
  const page = await context.newPage();
  await openPrototype(page, '?scenario=project-chat&screen=settings&demo=hidden');

  const tablist = page.getByRole('tablist', { name: 'Категорії налаштувань' });
  await tablist.getByRole('tab', { name: 'Загальні' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(tablist.getByRole('tab', { name: 'Моделі та продуктивність' })).toHaveAttribute('aria-selected', 'true');

  const lightCard = page.getByRole('radiogroup', { name: 'Вибір теми оформлення' });
  await tablist.getByRole('tab', { name: 'Загальні' }).click();
  await lightCard.getByRole('radio', { name: /Світла/ }).click();
  await expect(page.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'light');
  await lightCard.getByRole('radio', { name: /Темна/ }).click();
  await expect(page.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'dark');

  await tablist.getByRole('tab', { name: 'Моделі та продуктивність' }).click();
  const perfGroup = page.getByRole('radiogroup', { name: 'Режим продуктивності' });
  await perfGroup.getByRole('radio', { name: /Економний/ }).click();
  await expect(perfGroup.getByRole('radio', { name: /Економний/ })).toHaveAttribute('aria-checked', 'true');

  const offloadSwitch = page.getByRole('switch', { name: 'Дозволити більші моделі' });
  await offloadSwitch.click();
  await expect(offloadSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('settings-save-status')).toContainText('Збережено');

  const searchInput = page.getByRole('combobox', { name: 'Пошук налаштувань' });
  await searchInput.click();
  await searchInput.fill('vramBudgetMb');
  const results = page.getByTestId('settings-search-results');
  await expect(results).toBeVisible();
  await results.getByRole('option', { name: /Програмний орієнтир VRAM/ }).click();

  await expect(tablist.getByRole('tab', { name: 'Для розробників' })).toHaveAttribute('aria-selected', 'true');
  const vramInput = page.locator('#setting-vram-budget input[type="number"]');
  await expect(vramInput).toBeDisabled();

  const devToggle = page.getByRole('switch', { name: 'Увімкнути ручний режим розробника' });
  await devToggle.click();
  await expect(vramInput).toBeEnabled();

  await vramInput.fill('100');
  await expect(page.locator('#setting-vram-budget [role="alert"]')).toContainText('1024 – 65536');
  await expect(page.getByTestId('settings-save-status')).toContainText('Некоректне значення');

  await vramInput.fill('12288');
  await expect(page.getByTestId('settings-save-status')).toContainText('Збережено');

  const storageKeys = await page.evaluate(() => Object.keys(window.localStorage));
  expect(storageKeys).toContain('continuum-ui2-prototype:v1');

  await context.close();
});
