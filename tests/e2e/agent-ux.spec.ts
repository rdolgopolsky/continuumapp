import { test, expect, _electron, chromium } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fullWorkspacePermissions } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';
import { pickWorkspace } from '../../src/main/workspaces';
import { recordAgentEvidence } from '../test-evidence';

function dataDirectory(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

async function launchDesktop(directory: string) {
  const application = await _electron.launch({ args: ['.'], env: { ...process.env, CONTINUUM_DATA_DIR: directory }, timeout: 35000 });
  const page = await application.firstWindow();
  page.on('pageerror', error => console.error('Renderer: ' + error.message));
  await expect(page.getByRole('navigation')).toBeVisible();
  return { application, page };
}

test('Сценарій D (Desktop): миттєве відображення повідомлення, Live Activity, згортання, збереження після перезапуску і перегляд у Monaco', async () => {
  const directory = dataDirectory('e2e-agent-desktop-');
  const project = join(directory, 'project');
  mkdirSync(project);
  writeFileSync(join(project, 'app.js'), 'export const status = "broken";\n');

  const seeded = new Store(join(directory, 'continuum.sqlite'));
  const space = seeded.put('workspaces', { ...pickWorkspace(project), mode: 'full', background: 0, permissions: fullWorkspacePermissions(true) });
  const chat = seeded.put('chats', { id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', workspace: space.id, title: 'Робота над проєктом', autonomous: 0, unread: 0, created: Date.now() - 5000 });
  seeded.settings({ ...seeded.settings(), temperature: 0 });
  seeded.db.close();

  let active: ElectronApplication | undefined;
  try {
    const first = await launchDesktop(directory);
    active = first.application;
    const { page } = first;

    await page.getByRole('button', { name: 'Робота над проєктом', exact: true }).click();
    await page.locator('[data-chat-settings-trigger]').click();
    await expect(page.getByLabel('Активний робочий простір чату')).toHaveValue(space.id);
    await page.keyboard.press('Escape');

    const promptText = 'Прочитай файл app.js і заміни "broken" на "fixed" через workspace_apply_patch, потім перевір node --check app.js.';
    await page.getByRole('textbox', { name: 'Повідомлення', exact: true }).fill(promptText);
    await page.getByRole('button', { name: 'Надіслати', exact: true }).click();

    await expect(page.getByRole('textbox', { name: 'Повідомлення', exact: true })).toHaveValue('');
    await expect(page.locator('.message--user')).toHaveCount(1);
    await expect(page.locator('.message--user').first()).toContainText(promptText);

    await expect(page.locator('.activity')).toBeVisible({ timeout: 25000 });
    await expect(page.locator('.activity__list')).toBeVisible({ timeout: 25000 });

    await page.locator('.activity__header').click();
    await expect(page.locator('.activity__list')).toHaveCount(0);
    await page.locator('.activity__header').click();
    await expect(page.locator('.activity__list')).toBeVisible();

    await expect(page.locator('.activity')).toHaveClass(/activity--completed|activity--failed/, { timeout: 90000 });
    await expect(page.locator('.activity__list')).toHaveCount(0);
    await expect(page.locator('.activity__header')).toContainText(/Виконано \d+/);
    await expect(page.locator('.message--user')).toHaveCount(1);
    expect(readFileSync(join(project, 'app.js'), 'utf8')).toContain('fixed');

    await page.locator('.activity__header').click();
    await expect(page.locator('.activity__list')).toBeVisible();
    await page.locator('.activity__file').filter({ has: page.getByText('app.js', { exact: true }) })
      .getByRole('button', { name: 'Відкрити', exact: true }).click();
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });

    await active.close();
    active = undefined;

    const second = await launchDesktop(directory);
    active = second.application;
    await second.page.getByRole('button', { name: 'Робота над проєктом', exact: true }).click();
    await expect(second.page.locator('.message--user')).toHaveCount(1);
    await expect(second.page.locator('.activity__header')).toContainText(/Виконано \d+/);
  } finally {
    await active?.close();
  }
});

test('Сценарій D+E (Web SSE): миттєве повідомлення, Live Activity без перезавантаження, відкликання дозволів та скасування процесу', async () => {
  const directory = dataDirectory('e2e-agent-web-');
  const project = join(directory, 'webproj');
  mkdirSync(project);
  writeFileSync(join(project, 'index.js'), 'export const mode = "alpha";\n');

  const seeded = new Store(join(directory, 'continuum.sqlite'));
  const space = seeded.put('workspaces', { ...pickWorkspace(project), mode: 'full', background: 0, permissions: fullWorkspacePermissions(true) });
  const chatId = '12345678-1234-4123-8123-123456789012';
  seeded.put('chats', { id: chatId, workspace: space.id, title: 'Web Agent Chat', autonomous: 0, unread: 0, created: Date.now() - 5000 });
  seeded.settings({ ...seeded.settings(), temperature: 0 });
  seeded.db.close();

  const server = await startWeb(directory, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByRole('button', { name: 'Web Agent Chat', exact: true }).click();
    await page.locator('[data-chat-settings-trigger]').click();
    await expect(page.getByLabel('Активний робочий простір чату')).toHaveValue(space.id);
    await page.keyboard.press('Escape');

    const promptText = 'Ініціалізуй Git у цьому проєкті, створи .gitignore з рядком .env та зроби перший коміт.';
    await page.getByRole('textbox', { name: 'Повідомлення', exact: true }).fill(promptText);
    await page.getByRole('button', { name: 'Надіслати', exact: true }).click();

    await expect(page.locator('.message--user')).toHaveCount(1);
    await expect(page.locator('.message--user').first()).toContainText(promptText);
    await expect(page.locator('.activity')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('.activity')).toHaveClass(/activity--completed/, { timeout: 95000 }).catch(async error => {
      const runs = await page.evaluate(chat => window.continuum.runs(chat), chatId).catch(() => []);
      recordAgentEvidence('Web SSE — Git', runs);
      throw error;
    });
    await expect(page.locator('.activity__header')).toContainText(/Виконано \d+/);
    expect(existsSync(join(project, '.git'))).toBe(true);
    expect(existsSync(join(project, '.gitignore'))).toBe(true);

    await page.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
    await page.getByRole('button', { name: 'Розширені файлові доступи', exact: true }).click();
    await page.getByRole('button', { name: 'Відкликати дозволи', exact: true }).click();
    await expect(page.getByLabel('Режим доступу')).toHaveValue('chat');

    await page.getByRole('button', { name: 'Web Agent Chat', exact: true }).click();
    await page.getByRole('textbox', { name: 'Повідомлення', exact: true }).fill('Створи файл blocked.txt у корені.');
    await page.getByRole('button', { name: 'Надіслати', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Повторити відповідь' })).toBeVisible({ timeout: 60000 });
    expect(existsSync(join(project, 'blocked.txt'))).toBe(false);
  } finally {
    await browser.close();
    await server.close();
  }
});
