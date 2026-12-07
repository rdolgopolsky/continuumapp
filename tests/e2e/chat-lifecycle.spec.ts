import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, chromium, expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { Store } from '../../src/main/database';
import { addMemory } from '../../src/main/memory';
import { startWeb } from '../../src/main/web-server';

function seed() {
  const directory = mkdtempSync(join(tmpdir(), 'continuum-chat-ui-'));
  const store = new Store(join(directory, 'continuum.sqlite'));
  const first = store.put('chats', { id: randomUUID(), title: 'Робоча розмова', workspace: '', autonomous: 0, unread: 0, created: 1 });
  store.put('chats', { id: randomUUID(), title: 'Друга розмова', workspace: '', autonomous: 0, unread: 0, created: 2 });
  store.put('messages', { id: randomUUID(), chat: first.id, role: 'assistant', content: 'Історія доступна для перегляду', created: 3 });
  const record = addMemory(store, 'Семантична', 'Статичні сторінки збираємо через Vite', 'Тест', '', first.id);
  store.db.close();
  return { directory, chat: first.id, memory: record.id };
}

function chatMenu(page: Page, title: string) {
  return page.getByRole('button', { name: 'Дії чату ' + title, exact: true });
}

test('Web SSE: меню, закріплення, архів, два формати експорту та вибіркове видалення', async () => {
  const fixture = seed();
  const server = await startWeb(fixture.directory, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(server.url);
    await expect(chatMenu(page, 'Робоча розмова')).toBeVisible();
    const observer = await context.newPage();
    const subscription = observer.waitForResponse(response => response.url().endsWith('/api/events') && response.status() === 200);
    await observer.goto(server.origin);
    await subscription;
    await expect(chatMenu(observer, 'Робоча розмова')).toBeVisible();
    await page.bringToFront();

    await chatMenu(page, 'Робоча розмова').press('Enter');
    await page.getByRole('button', { name: 'Перейменувати', exact: true }).click();
    await page.getByRole('textbox', { name: 'Назва чату' }).fill('Розмова Vite');
    await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
    await expect(chatMenu(observer, 'Розмова Vite')).toBeVisible();

    await chatMenu(page, 'Розмова Vite').click();
    await page.getByRole('button', { name: 'Закріпити', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Закріплені' })).toBeVisible();
    await expect(page.locator('.chat-history__title').first()).toContainText('Розмова Vite');
    await chatMenu(page, 'Розмова Vite').click();
    await page.getByRole('button', { name: 'Архівувати', exact: true }).click();
    await expect(chatMenu(observer, 'Розмова Vite')).toHaveCount(0);
    await page.getByRole('button', { name: 'Архів чатів' }).click();
    await page.getByRole('button', { name: 'Розмова Vite', exact: true }).click();
    await expect(page.getByText('Історія доступна для перегляду')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Повідомлення', exact: true })).toHaveCount(0);
    for (const [label, extension] of [['Markdown', '.md'], ['JSON', '.json']]) {
      await chatMenu(page, 'Розмова Vite').click();
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Експорт ' + label, exact: true }).click();
      expect((await downloading).suggestedFilename()).toBe('continuum-chat-' + fixture.chat + extension);
    }
    await chatMenu(page, 'Розмова Vite').click();
    await page.getByRole('button', { name: 'Відновити з архіву' }).click();
    await expect(chatMenu(observer, 'Розмова Vite')).toBeVisible();
    await page.getByRole('button', { name: 'Повернутися до історії' }).click();

    await chatMenu(page, 'Розмова Vite').click();
    await page.getByRole('button', { name: 'Видалити', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Скасувати' })).toBeFocused();
    await dialog.getByRole('radio', { name: 'Вибрати, що залишити в пам’яті' }).check();
    await expect(dialog.getByText('Статичні сторінки збираємо через Vite')).toBeVisible();
    await dialog.getByRole('button', { name: 'Вибрати всі' }).click();
    await expect(dialog.getByRole('status')).toContainText('Залишиться 1');
    await dialog.getByRole('button', { name: 'Зняти вибір' }).click();
    await expect(dialog.getByRole('status')).toContainText('Залишиться 0');
    await dialog.getByRole('button', { name: 'Підтвердити видалення' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(chatMenu(observer, 'Розмова Vite')).toHaveCount(0);
    const store = new Store(join(fixture.directory, 'continuum.sqlite'));
    try { expect(() => store.item('memory', fixture.memory)).toThrow(); } finally { store.db.close(); }
  } finally {
    await browser.close();
    await server.close();
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test('Electron: тимчасовий чат, політика читання, перезапуск, перетворення та ручне завершення', async () => {
  const fixture = seed();
  const launch = () => _electron.launch({ args: ['.'], env: { ...process.env, CONTINUUM_DATA_DIR: fixture.directory }, timeout: 35000 });
  let app = await launch();
  try {
    let page = await app.firstWindow();
    const policies = () => page.getByRole('combobox', { name: 'Довгострокова пам’ять', exact: true });
    await page.getByRole('button', { name: 'Робоча розмова', exact: true }).click();
    await page.locator('[data-chat-settings-trigger]').click();
    await expect(policies()).toHaveCount(1);
    await expect(policies()).toHaveValue('normal');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Тимчасовий чат', exact: true }).click();
    await page.locator('[data-chat-settings-trigger]').click();
    await expect(policies()).toHaveCount(1);
    await expect(policies()).toHaveValue('isolated');
    await page.getByRole('combobox', { name: 'Довгострокова пам’ять', exact: true }).selectOption('read-only');
    await expect(page.getByRole('combobox', { name: 'Довгострокова пам’ять', exact: true })).toHaveValue('read-only');
    await page.getByRole('combobox', { name: 'Зберігання', exact: true }).selectOption('week');
    await expect(page.getByRole('combobox', { name: 'Зберігання', exact: true })).toBeEnabled();
    await expect(page.getByRole('combobox', { name: 'Зберігання', exact: true })).toHaveValue('week');
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    await page.locator('.chat-history__title').filter({ hasText: 'Тимчасовий' }).click();
    await page.locator('[data-chat-settings-trigger]').click();
    await expect(policies()).toHaveCount(1);
    await expect(page.getByRole('combobox', { name: 'Довгострокова пам’ять', exact: true })).toHaveValue('read-only');
    await expect(page.getByRole('combobox', { name: 'Зберігання', exact: true })).toHaveValue('week');
    await page.keyboard.press('Escape');
    await chatMenu(page, 'Новий чат').click();
    await page.getByRole('button', { name: 'Перетворити на звичайний чат' }).click();
    await page.getByRole('radio', { name: 'Зберегти історію та дозволити подальший запис' }).check();
    await page.getByRole('dialog').getByRole('button', { name: 'Зберегти' }).click();
    await page.locator('[data-chat-settings-trigger]').click();
    await expect(page.getByRole('combobox', { name: 'Довгострокова пам’ять', exact: true })).toHaveValue('normal');
    await expect(page.getByRole('combobox', { name: 'Зберігання', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await chatMenu(page, 'Новий чат').click();
    await page.getByRole('button', { name: 'Перейменувати', exact: true }).click();
    await page.getByRole('textbox', { name: 'Назва чату' }).fill('Перетворений');
    await page.getByRole('dialog').getByRole('button', { name: 'Зберегти' }).click();
    await page.getByRole('button', { name: 'Тимчасовий чат', exact: true }).click();
    await chatMenu(page, 'Новий чат').click();
    await page.getByRole('button', { name: 'Завершити тимчасовий чат', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Підтвердити видалення' }).click();
    await expect(chatMenu(page, 'Новий чат')).toHaveCount(0);
    await expect(chatMenu(page, 'Перетворений')).toBeVisible();
  } finally {
    await app.close();
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});
