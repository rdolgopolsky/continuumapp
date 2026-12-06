import { test, expect, _electron, chromium } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

test.describe('Agent Skills Engine E2E (Electron + Web)', () => {
  test('Electron: навички, пошук, створення, редагування, версії, імпорт папки, активація в чаті й збереження після перезапуску', async () => {
    const dataDir = tempDir('skills-e2e-electron-');
    const wsDir = tempDir('skills-e2e-ws-');
    const importDir = tempDir('skills-e2e-ext-');

    writeFileSync(
      join(importDir, 'SKILL.md'),
      [
        '---',
        'name: external-qa-helper',
        'description: Зовнішня тестова навичка для E2E перевірки.',
        '---',
        '',
        '# External QA Helper',
        '',
        'Допомагає перевіряти інтерфейс крок за кроком у робочому просторі.',
      ].join('\n'),
    );

    const seeded = new Store(join(dataDir, 'continuum.sqlite'));
    const ws = seeded.put('workspaces', { ...pickWorkspace(wsDir), mode: 'full', background: 0, permissions: fullWorkspacePermissions(true) });
    seeded.put('chats', {
      id: '99999999-1111-4111-8111-999999999999',
      workspace: ws.id,
      title: 'Чат із навичками',
      autonomous: 0,
      unread: 0,
      created: Date.now(),
    });
    seeded.settings({ ...seeded.settings(), context: 4096, tokens: 512, temperature: 0, thinking: false });
    seeded.db.close();

    let session = await launchDesktop(dataDir);
    try {
      const { page } = session;
      await page.getByRole('button', { name: 'Навички', exact: true }).click();
      await expect(page.locator('.skills__card')).toHaveCount(17);

      await page.getByLabel('Пошук навичок').fill('bem-methodology');
      await expect(page.locator('.skills__card')).toHaveCount(1);
      await expect(page.locator('.skills__card').first()).toContainText('bem-methodology');
      await page.getByLabel('Пошук навичок').fill('');

      await page.getByRole('button', { name: 'Створити навичку' }).click();
      await page.getByPlaceholder('slug-назва (наприклад, api-validation)').fill('custom-e2e-skill');
      await page.getByPlaceholder('Короткий опис призначення (до 1024 символів)').fill('Створена у E2E навичка для тестування.');
      await page.getByRole('button', { name: 'Зберегти навичку' }).click();
      await expect(page.locator('.skills__detail-header')).toContainText('$custom-e2e-skill');

      await page.getByRole('button', { name: 'Редактор SKILL.md' }).click();
      const editor = page.getByLabel('Вміст SKILL.md');
      const currentText = await editor.inputValue();
      await editor.fill(currentText + '\n\nДодано у версії 2.');
      await page.getByRole('button', { name: 'Зберегти SKILL.md' }).click();

      await page.getByRole('button', { name: /Версії/u }).click();
      await expect(page.locator('.skills__revision')).toHaveCount(2);

      await page.getByRole('button', { name: 'Локальні скіли Codex' }).click();
      await page.getByPlaceholder('Або вставте шлях конкретної папки з SKILL.md').fill(importDir);
      await page.getByRole('button', { name: 'Імпортувати за шляхом' }).click();
      await expect(page.locator('.skills__detail-header')).toContainText('$external-qa-helper');
      await expect(page.getByRole('button', { name: 'Підтвердити довіру' })).toBeVisible();
      await page.getByRole('button', { name: 'Підтвердити довіру' }).click();
      await expect(page.getByRole('button', { name: 'Підтвердити довіру' })).toHaveCount(0);

      await page.getByRole('button', { name: 'Чат із навичками', exact: true }).click();
      await page.getByRole('button', { name: /Навички \(0\)/u }).click();
      await page.getByRole('button', { name: 'Вставити $bem-methodology' }).click();
      await expect(page.getByLabel('Повідомлення')).toHaveValue(/\$bem-methodology/u);

      await page.getByLabel('Повідомлення').fill('Використай $bem-methodology: створи файл badge.html з одним елементом badge__text.');
      await page.getByRole('button', { name: 'Надіслати' }).click();

      await expect(page.locator('.activity')).toBeVisible({ timeout: 60000 });
      await expect(page.locator('.activity--completed, .activity--failed')).toBeVisible({ timeout: 90000 });
      await page.locator('.activity__header').first().click();
      await expect(page.locator('.activity__skill-chip')).toContainText('$bem-methodology');
    } finally {
      await session.application.close();
    }

    session = await launchDesktop(dataDir);
    try {
      const { page } = session;
      await page.getByRole('button', { name: 'Навички', exact: true }).click();
      await expect(page.locator('.skills__list')).toContainText('custom-e2e-skill');
      await expect(page.locator('.skills__list')).toContainText('external-qa-helper');
      if (existsSync(join(wsDir, 'badge.html'))) {
        expect(readFileSync(join(wsDir, 'badge.html'), 'utf8').length).toBeGreaterThan(0);
      }
    } finally {
      await session.application.close();
    }
  });

  test('Web SSE: розділ Навички, пошук, створення та відображення без помилок у веб-режимі', async () => {
    const dataDir = tempDir('skills-e2e-web-');
    const server = await startWeb(dataDir, resolve('dist/renderer'), 0);
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(server.url);
      await expect(page.getByRole('navigation')).toBeVisible();
      await page.getByRole('button', { name: 'Навички', exact: true }).click();
      await expect(page.locator('.skills__card')).toHaveCount(17);

      await page.getByLabel('Пошук навичок').fill('scss-architecture');
      await expect(page.locator('.skills__card')).toHaveCount(1);
      await page.getByLabel('Пошук навичок').fill('');

      await page.getByRole('button', { name: 'Створити навичку' }).click();
      await page.getByPlaceholder('slug-назва (наприклад, api-validation)').fill('web-e2e-skill');
      await page.getByPlaceholder('Короткий опис призначення (до 1024 символів)').fill('Навичка перевірена у Web-режимі.');
      await page.getByRole('button', { name: 'Зберегти навичку' }).click();
      await expect(page.locator('.skills__detail-header')).toContainText('$web-e2e-skill');
    } finally {
      await browser.close();
      await server.close();
    }
  });
});
