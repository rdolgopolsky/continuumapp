import { chromium, expect, test } from '@playwright/test';
import type { Browser, Page, TestInfo } from '@playwright/test';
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

async function snap(page: Page, testInfo: TestInfo, name: string) {
  await page.waitForTimeout(120);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  const png = await page.screenshot({ fullPage: false });
  await testInfo.attach(name, { body: png, contentType: 'image/png' });
}

test('Формує повний desktop layout у розмірах 2560x1440, 1920x1080, 1466x913 та 1366x768', async ({}, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();

  for (const vp of [
    { width: 2560, height: 1440, label: '00-desktop-2560x1440' },
    { width: 1920, height: 1080, label: '00-desktop-1920x1080' },
    { width: 1466, height: 913, label: '00-desktop-1466x913' },
    { width: 1366, height: 768, label: '00-desktop-1366x768' },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`${baseUrl}?scenario=project-chat&terminal=open&demo=hidden`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('c2-shell')).toBeVisible();
    await snap(page, testInfo, vp.label);
  }

  await context.close();
});

test('Формує 27 скриншотів усіх ключових станів, екранів, світлої теми та Component Gallery', async ({}, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 1466, height: 913 } });
  const page = await context.newPage();

  const open = async (query: string) => {
    await page.goto(`${baseUrl}?${query}&demo=hidden`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('c2-shell')).toBeVisible();
  };

  await open('scenario=project-chat&terminal=open');
  await snap(page, testInfo, '01-full-desktop-layout');

  await open('scenario=new-independent-chat');
  await snap(page, testInfo, '02-independent-chat-no-folder');

  await open('scenario=project-chat');
  await snap(page, testInfo, '03-project-chat');

  await open('scenario=multi-tab-editor');
  await snap(page, testInfo, '04-chat-with-editor');

  await open('scenario=file-explorer');
  await snap(page, testInfo, '05-chat-with-file-explorer');

  await open('scenario=multi-tab-editor&terminal=open');
  await snap(page, testInfo, '06-chat-with-editor-and-terminal');

  await open('scenario=multi-terminal');
  await snap(page, testInfo, '07-multi-terminal-tabs');

  await open('scenario=file-explorer');
  await page.locator('[data-vfs-path="src/main.ts"]').click({ button: 'right' });
  await snap(page, testInfo, '08-file-context-menu');
  await page.keyboard.press('Escape');

  await open('scenario=project-chat');
  await page.getByTestId('model-selector-trigger').click();
  await snap(page, testInfo, '09-model-selector');
  await page.keyboard.press('Escape');

  await page.getByTestId('permission-selector-trigger').click();
  await snap(page, testInfo, '10-permission-selector');
  await page.keyboard.press('Escape');

  await page.getByTestId('chat-settings-trigger').click();
  await snap(page, testInfo, '11-chat-settings');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Створити новий проєкт' }).click();
  await snap(page, testInfo, '12-project-settings');
  await page.keyboard.press('Escape');

  await open('scenario=diff-viewer');
  await snap(page, testInfo, '13-diff-viewer');

  await open('scenario=execution-plan');
  await snap(page, testInfo, '14-agent-activity');

  await open('scenario=resource-warning');
  await snap(page, testInfo, '15-resources');

  await open('scenario=browser-workspace');
  await snap(page, testInfo, '16-browser');

  for (const [screen, label] of [
    ['inbox', '17-inbox'],
    ['tasks', '18-tasks'],
    ['memory', '19-memory'],
    ['skills', '20-skills'],
    ['autonomy', '21-autonomy'],
    ['experiment', '22-experiment'],
    ['log', '23-activity-log'],
    ['settings', '24-settings'],
    ['gallery', '25-component-gallery'],
  ] as const) {
    await open(`scenario=project-chat&screen=${screen}`);
    await snap(page, testInfo, label);
  }

  await open('scenario=project-chat&theme=light&terminal=open');
  await snap(page, testInfo, '26-light-theme');

  await page.setViewportSize({ width: 1024, height: 768 });
  await open('scenario=project-chat&terminal=open');
  await snap(page, testInfo, '27-compact-viewport');

  await context.close();
});

test('Формує 13 скриншотів глобальних налаштувань UI 2.0 (категорії, теми, пошук, компактний viewport)', async ({}, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 1466, height: 913 } });
  const page = await context.newPage();

  const openSettings = async (query: string) => {
    await page.goto(`${baseUrl}?scenario=project-chat&screen=settings&${query}&demo=hidden`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByTestId('screen-settings')).toBeVisible();
  };

  await openSettings('section=general');
  await snap(page, testInfo, 'settings-01-general');

  await page.locator('#setting-theme').scrollIntoViewIfNeeded();
  await snap(page, testInfo, 'settings-02-theme-cards');

  await openSettings('section=models');
  await snap(page, testInfo, 'settings-03-models-performance');

  await page.locator('#setting-default-model').scrollIntoViewIfNeeded();
  await snap(page, testInfo, 'settings-04-local-models-list');

  await openSettings('section=memory');
  await snap(page, testInfo, 'settings-05-memory');

  await openSettings('section=autonomy');
  await snap(page, testInfo, 'settings-06-autonomy');

  await openSettings('section=workspace');
  await snap(page, testInfo, 'settings-07-workspace');

  await openSettings('section=security');
  await snap(page, testInfo, 'settings-08-security');

  await openSettings('section=developer&dev=off');
  await snap(page, testInfo, 'settings-09-developer-off');

  await openSettings('section=developer&dev=on');
  await snap(page, testInfo, 'settings-10-developer-on');

  await openSettings('section=general');
  const searchInput = page.getByRole('combobox', { name: 'Пошук налаштувань' });
  await searchInput.click();
  await searchInput.fill('vram');
  await expect(page.getByTestId('settings-search-results')).toBeVisible();
  await snap(page, testInfo, 'settings-11-search-results');

  await openSettings('section=general&theme=light');
  await snap(page, testInfo, 'settings-12-light-theme');

  await page.setViewportSize({ width: 1024, height: 768 });
  await openSettings('section=models');
  await snap(page, testInfo, 'settings-13-compact-viewport');

  await context.close();
});
