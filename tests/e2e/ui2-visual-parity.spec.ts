import { chromium, expect, test } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

let protoServer: ViteDevServer | undefined;
let protoUrl = '';

test.beforeAll(async () => {
  protoServer = await createServer({
    configFile: resolve(process.cwd(), 'tools/ui-prototype/vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await protoServer.listen();
  const addr = protoServer.httpServer?.address();
  const port = typeof addr === 'object' && addr ? addr.port : 32170;
  protoUrl = `http://127.0.0.1:${port}/`;
});

test.afterAll(async () => {
  await protoServer?.close();
});

test('Візуальний паритет UI 2.0 (Прототип vs Production): геометрія, токени, теми та ключові стани', async ({}, info) => {
  const dir = tempDir('ui2-parity-');
  const folder = join(dir, 'parity-repo');
  mkdirSync(join(folder, 'src'), { recursive: true });
  writeFileSync(join(folder, 'src', 'app.ts'), 'export const parity = true;\n');

  const seeded = new Store(join(dir, 'continuum.sqlite'));
  const ws = seeded.put('workspaces', {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'parity-repo',
    root: folder,
    directory: 1,
    mode: 'read',
    background: 0,
    origin: 'folder',
  });
  seeded.put('chats', {
    id: '66666666-6666-4666-8666-666666666666',
    title: 'Паритет проєктного чату',
    created: Date.now(),
    autonomous: 0,
    unread: 0,
    workspace: ws.id,
  });
  seeded.db.close();

  const web = await startWeb(dir, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const protoPage = await browser.newPage({ viewport: { width: 1466, height: 913 } });
    const prodPage = await browser.newPage({ viewport: { width: 1466, height: 913 } });

    await protoPage.goto(`${protoUrl}?scenario=project-chat&demo=hidden`, { waitUntil: 'domcontentloaded' });
    await expect(protoPage.getByTestId('c2-shell')).toBeVisible();

    await prodPage.goto(web.url);
    await expect(prodPage.getByTestId('c2-shell')).toBeVisible();
    await prodPage.locator('.chat-history__title', { hasText: 'Паритет проєктного чату' }).click();
    await prodPage.locator('[data-toggle-right-panel]').click();
    await expect(prodPage.getByTestId('right-workspace')).toBeVisible();

    const protoHeader = await protoPage.getByTestId('chat-header').boundingBox();
    const prodHeader = await prodPage.getByTestId('chat-header').boundingBox();
    expect(Math.abs((protoHeader?.height ?? 0) - (prodHeader?.height ?? 0))).toBeLessThanOrEqual(4);

    const protoStatus = await protoPage.getByTestId('status-bar').boundingBox();
    const prodStatus = await prodPage.getByTestId('status-bar').boundingBox();
    expect(Math.abs((protoStatus?.height ?? 0) - (prodStatus?.height ?? 0))).toBeLessThanOrEqual(4);

    const protoDarkBg = await protoPage.getByTestId('c2-shell').evaluate(el => getComputedStyle(el).backgroundColor);
    const prodDarkBg = await prodPage.getByTestId('c2-shell').evaluate(el => getComputedStyle(el).backgroundColor);
    expect(prodDarkBg).toBe(protoDarkBg);

    await protoPage.screenshot({ path: info.outputPath('01-prototype-dark-1466.png') });
    await prodPage.screenshot({ path: info.outputPath('02-production-dark-1466.png') });

    await prodPage.getByRole('button', { name: 'Інтегрований термінал', exact: true }).click();
    await expect(prodPage.getByTestId('integrated-terminal')).toBeVisible();
    await prodPage.screenshot({ path: info.outputPath('03-production-dark-with-terminal.png') });

    await prodPage.setViewportSize({ width: 1366, height: 768 });
    expect(await prodPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await prodPage.screenshot({ path: info.outputPath('04-production-dark-1366.png') });

    await prodPage.setViewportSize({ width: 1466, height: 913 });
    await prodPage.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
    await prodPage.getByRole('combobox', { name: 'Тема' }).selectOption('light');
    await expect(prodPage.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'light');
    await prodPage.locator('.chat-history__title', { hasText: 'Паритет проєктного чату' }).click();

    await protoPage.goto(`${protoUrl}?scenario=project-chat&theme=light&demo=hidden`, { waitUntil: 'domcontentloaded' });
    await expect(protoPage.getByTestId('c2-shell')).toHaveAttribute('data-theme', 'light');

    const protoLightBg = await protoPage.getByTestId('c2-shell').evaluate(el => getComputedStyle(el).backgroundColor);
    const prodLightBg = await prodPage.getByTestId('c2-shell').evaluate(el => getComputedStyle(el).backgroundColor);
    expect(prodLightBg).toBe(protoLightBg);

    await protoPage.screenshot({ path: info.outputPath('05-prototype-light-1466.png') });
    await prodPage.screenshot({ path: info.outputPath('06-production-light-1466.png') });
  } finally {
    await browser.close();
    await web.close();
  }
});
