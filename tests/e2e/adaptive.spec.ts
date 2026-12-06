import { test, expect, _electron, chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fullWorkspacePermissions } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';
import { pickWorkspace } from '../../src/main/workspaces';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

async function launchDesktop(directory: string) {
  const application = await _electron.launch({ args: ['.'], env: { ...process.env, CONTINUUM_DATA_DIR: directory }, timeout: 35000 });
  const page = await application.firstWindow();
  await expect(page.getByRole('navigation')).toBeVisible();
  return { application, page };
}

test.describe('Adaptive Model Parameter Management E2E (Electron + Web)', () => {
  test('Electron: налаштування адаптивного режиму, орієнтир VRAM, збереження після перезапуску і жива телеметрія в ActivityBlock', async () => {
    const dataDir = tempDir('adaptive-e2e-electron-');
    const wsDir = tempDir('adaptive-e2e-ws-');
    writeFileSync(join(wsDir, 'info.txt'), 'ADAPTIVE_E2E_CODE=9090\n');

    const seeded = new Store(join(dataDir, 'continuum.sqlite'));
    const ws = seeded.put('workspaces', { ...pickWorkspace(wsDir), mode: 'full', background: 0, permissions: fullWorkspacePermissions(true) });
    seeded.put('chats', {
      id: 'aaaa1111-2222-4333-8444-555566667777',
      workspace: ws.id,
      title: 'Адаптивний чат',
      autonomous: 0,
      unread: 0,
      created: Date.now(),
    });
    const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
    seeded.settings({ ...seeded.settings(), model: testModel });
    seeded.db.close();

    let session = await launchDesktop(dataDir);
    try {
      const { page } = session;
      await page.getByRole('button', { name: 'Налаштування', exact: true }).click();
      await expect(page.getByText(/програмним орієнтиром/u)).toBeVisible();

      const modeSelect = page.getByLabel('Режим управління ресурсами');
      await expect(modeSelect).toHaveValue('auto');
      await modeSelect.selectOption('manual');

      const vramField = page.getByLabel('Програмний орієнтир VRAM, МБ');
      await vramField.fill('12288');
      await vramField.blur();
      await page.waitForTimeout(300);
    } finally {
      await session.application.close();
    }

    session = await launchDesktop(dataDir);
    try {
      const { page } = session;
      await page.getByRole('button', { name: 'Налаштування', exact: true }).click();
      await expect(page.getByLabel('Режим управління ресурсами')).toHaveValue('manual');
      await expect(page.getByLabel('Програмний орієнтир VRAM, МБ')).toHaveValue('12288');

      await page.getByLabel('Режим управління ресурсами').selectOption('auto');
      await page.waitForTimeout(300);

      await page.getByRole('button', { name: 'Адаптивний чат', exact: true }).click();
      await page.getByRole('textbox', { name: 'Повідомлення', exact: true }).fill('Прочитай info.txt і назви ADAPTIVE_E2E_CODE.');
      await page.getByRole('button', { name: 'Надіслати', exact: true }).click();

      await expect(page.locator('.activity')).toBeVisible({ timeout: 25000 });
      await expect(page.locator('.activity')).toHaveClass(/activity--completed|activity--failed/, { timeout: 90000 });
      await page.locator('.activity__header').first().click();
      await expect(page.locator('.activity__adaptive')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('article').last()).toContainText('9090', { timeout: 90000 });
    } finally {
      await session.application.close();
    }
  });

  test('Web: налаштування адаптивного режиму і відображення профілю виконання через браузер', async () => {
    const dataDir = tempDir('adaptive-e2e-web-');
    const web = await startWeb(dataDir, resolve('dist/renderer'), 0);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(web.url);
      await expect(page.getByRole('navigation')).toBeVisible();

      await page.getByRole('button', { name: 'Налаштування', exact: true }).click();
      await expect(page.getByLabel('Режим управління ресурсами')).toHaveValue('auto');
      await page.getByText('Розширені параметри', { exact: true }).click();
      await page.getByLabel('Режим Thinking').selectOption('off');
      await expect(page.getByLabel('Режим Thinking')).toHaveValue('off');
      await expect(page.getByText(/програмним орієнтиром/u)).toBeVisible();

      await page.getByRole('button', { name: 'Новий чат', exact: true }).click();
      await page.getByRole('textbox', { name: 'Повідомлення', exact: true }).fill('Відповідай одним словом: УКРАЇНА');
      await page.getByRole('button', { name: 'Надіслати', exact: true }).click();

      await expect(page.locator('.activity')).toBeVisible({ timeout: 25000 });
      await expect(page.locator('.activity')).toHaveClass(/activity--completed|activity--failed/, { timeout: 90000 });
      await page.locator('.activity__header').first().click();
      await expect(page.locator('.activity__adaptive')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('article').last()).toContainText(/УКРАЇНА/iu, { timeout: 90000 });
    } finally {
      await browser.close();
      await web.close();
    }
  });
});
