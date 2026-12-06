import { recordTestEvidence } from '../test-evidence';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { Store } from '../../src/main/database';

function dataDirectory() {
  const parent = resolve('continuum-test-data');
  mkdirSync(parent, { recursive: true });
  return mkdtempSync(join(parent, 'desktop-ux-'));
}

test('Desktop UX: буфер обміну, копіювання коду, окремі чернетки чатів, налаштування та перехід зі сповіщення', async () => {
  test.setTimeout(120_000);
  const directory = dataDirectory();
  const store = new Store(join(directory, 'continuum.sqlite'));
  const chatAId = randomUUID();
  const chatBId = randomUUID();
  const autoChatId = randomUUID();
  const now = Date.now();
  store.put('chats', { id: chatAId, workspace: '', title: 'Чат А', autonomous: 0, unread: 0, created: now - 3000 });
  store.put('messages', {
    id: randomUUID(),
    chat: chatAId,
    role: 'assistant',
    content: 'Ось приклад:\n\n```js\nconsole.log("CONTINUUM_COPY_42");\n```',
    created: now - 2500,
    status: 'sent',
  });
  store.put('chats', { id: chatBId, workspace: '', title: 'Чат Б', autonomous: 0, unread: 0, created: now - 2000 });
  store.put('messages', {
    id: randomUUID(),
    chat: chatBId,
    role: 'assistant',
    content: 'Чат Б готовий до роботи.',
    created: now - 1500,
    status: 'sent',
  });
  store.put('chats', {
    id: autoChatId,
    workspace: '',
    title: 'Сигнал від агента',
    autonomous: 1,
    unread: 1,
    created: now - 1000,
    autonomousAt: now - 1000,
    preview: 'Перевірка переходу зі сповіщення',
  });
  store.put('messages', {
    id: randomUUID(),
    chat: autoChatId,
    role: 'assistant',
    content: 'Перевірка переходу зі сповіщення успішна.',
    created: now - 900,
    autonomous: true,
    status: 'sent',
  });
  store.settings({ ...store.settings(), notifications: true });
  store.db.close();

  let active: ElectronApplication | undefined;
  try {
    active = await _electron.launch({ args: ['.'], env: { ...process.env, CONTINUUM_DATA_DIR: directory }, timeout: 35_000 });
    const page = await active.firstWindow();
    page.on('pageerror', error => console.error('Renderer: ' + error.message));

    await page.getByRole('button', { name: 'Чат А', exact: true }).click();
    await expect(page.getByText('CONTINUUM_COPY_42')).toBeVisible();
    await page.getByRole('button', { name: 'Скопіювати код', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Скопійовано', exact: true })).toBeVisible();
    const copied = await active.evaluate(({ clipboard }) => clipboard.readText());
    expect(copied.trim()).toBe('console.log("CONTINUUM_COPY_42");');

    const input = page.getByRole('textbox', { name: 'Повідомлення', exact: true });
    await input.fill('Чернетка для чату А');
    await page.getByRole('button', { name: 'Чат Б', exact: true }).click();
    await expect(page.getByText('Чат Б готовий до роботи.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Повідомлення', exact: true })).toHaveValue('');
    await page.getByRole('textbox', { name: 'Повідомлення', exact: true }).fill('Чернетка для чату Б');

    await page.getByRole('button', { name: 'Чат А', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Повідомлення', exact: true })).toHaveValue('Чернетка для чату А');
    await page.getByRole('button', { name: 'Чат Б', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Повідомлення', exact: true })).toHaveValue('Чернетка для чату Б');

    const fixtureBytes = Array.from(readFileSync(resolve('tests/fixtures/vision-red.png')));
    await active.evaluate(async ({ clipboard, ClipboardItem }, bytes) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
      await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    }, fixtureBytes);
    const boxB = page.getByRole('textbox', { name: 'Повідомлення', exact: true });
    await boxB.fill('');
    await boxB.click();
    await page.keyboard.press('Control+v');
    await expect(page.locator('.composer__attachments img.composer__thumb')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Надіслати', exact: true })).toBeEnabled();

    await boxB.fill('Що на цьому зображенні?');
    await page.getByRole('button', { name: 'Надіслати', exact: true }).click();
    await expect(page.locator('.message--user').filter({ hasText: 'Що на цьому зображенні?' }).locator('.message__images img')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Повторити відповідь' })).toBeVisible({ timeout: 90_000 });
    recordTestEvidence({ label: 'Desktop UX — сповіщення після зображення', alerts: (await page.getByRole('alert').allTextContents()).slice(0, 5).map(text => text.slice(0, 240)) });
    await expect(page.getByRole('alert')).toHaveCount(0);

    await page.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Автозапуск при вході у Windows' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Створити ярлик на робочому столі' })).toHaveCount(0);

    await active.evaluate(({ BrowserWindow }, targetChatId) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.webContents.send('open-chat', targetChatId);
    }, autoChatId);

    await expect(page.getByText('Перевірка переходу зі сповіщення успішна.')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.topbar__title')).toContainText('Сигнал від агента');
    await expect.poll(async () => {
      const state = await page.evaluate(() => window.continuum.state());
      return state.chats.find(c => c.id === autoChatId)?.unread ?? -1;
    }).toBe(0);
  } finally {
    await active?.close();
  }
});
