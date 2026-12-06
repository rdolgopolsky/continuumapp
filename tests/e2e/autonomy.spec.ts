import { randomUUID } from 'node:crypto';
import { test, expect, _electron, chromium } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';

function dataDirectory(prefix = 'auto-e2e-') {
  const parent = resolve('continuum-test-data');
  mkdirSync(parent, { recursive: true });
  return mkdtempSync(join(parent, prefix));
}

async function launchDesktop(directory: string, deliveries: string[] = []) {
  const application = await _electron.launch({ args: ['.'], env: { ...process.env, CONTINUUM_DATA_DIR: directory }, timeout: 35000 });
  if (deliveries.length) {
    await application.evaluate((_electron, messages) => {
      const original = globalThis.fetch;
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        if (url.origin !== 'http://127.0.0.1:11434') return original(input, init);
        if (url.pathname === '/api/ps') return Response.json({ models: [] });
        if (url.pathname === '/api/tags') return Response.json({ models: [{ name: 'qwen3.5:9b', digest: 'desktop-delivery-fixture' }] });
        if (url.pathname === '/api/show') return Response.json({ capabilities: ['completion'] });
        if (url.pathname !== '/api/chat') return new Response(null, { status: 404 });
        const text = messages.shift();
        const message = text ? { action: 'SEND_MESSAGE', reason: 'Запланована доставка', text } : { action: 'WAIT', reason: 'Черга порожня' };
        return new Response(JSON.stringify({ message: { content: JSON.stringify(message) }, done: true, eval_count: 24, prompt_eval_count: 120 }) + '\n');
      };
    }, deliveries);
  }
  const page = await application.firstWindow();
  page.on('pageerror', error => console.error('Renderer: ' + error.message));
  await expect(page.getByRole('navigation')).toBeVisible();
  return { application, page };
}

test('Доставка SEND_MESSAGE в іншому розділі та згорнутому вікні, лічильник непрочитаних, сповіщення, журнал і перезапуск', async () => {
  const directory = dataDirectory('desktop-delivery-');
  const seeded = new Store(join(directory, 'continuum.sqlite'));
  seeded.settings({ ...seeded.settings(), autonomous: true, interval: 1, notifications: true, quietStart: 0, quietEnd: 0, temperature: 0 });
  const task1Id = randomUUID();
  seeded.put('tasks', {
    id: task1Id,
    title: 'Контрольований тест доставки. Одноразово обери дію SEND_MESSAGE і в полі text передай лише точний рядок DESKTOP MINIMIZED 410. Це заплановане повідомлення, яке користувач явно попросив доставити зараз.',
    status: 'open',
    created: Date.now(),
  });
  seeded.set('next:' + seeded.profile, Date.now() + 5000);
  seeded.db.close();

  let active: ElectronApplication | undefined;
  try {
    const first = await launchDesktop(directory, ['DESKTOP MINIMIZED 410', 'DESKTOP SECOND 411']);
    active = first.application;
    const { page } = first;

    await page.getByRole('navigation').getByRole('button', { name: 'Автономність', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Автономність' })).toBeVisible();
    await active.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].minimize();
    });
    await expect.poll(() => active!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);

    await expect(page.getByRole('navigation').getByRole('button', { name: /Вхідні.*1/ })).toBeVisible({ timeout: 85000 });

    await active.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.restore();
      win.show();
    });

    await expect(page.locator('.cycle-card').first()).toContainText('SEND_MESSAGE');
    await expect(page.locator('.cycle-card').first()).toContainText('Причина запуску');
    await expect(page.locator('.cycle-card').first()).toContainText('Завантажено спогадів');
    await expect(page.locator('.cycle-card').first()).toContainText('Витрачені токени');

    const auditAfterFirst = await page.evaluate(async () => (await window.continuum.state()).audit.map(item => item.kind));
    expect(auditAfterFirst).toContain('notification.requested');

    await page.getByRole('navigation').getByRole('button', { name: 'Завдання', exact: true }).click();
    await page.evaluate(async id => {
      await window.continuum.taskStatus({ id, status: 'done' });
      const { settings } = await window.continuum.state();
      await window.continuum.settings({ ...settings, notifications: false, interval: 1 });
      await window.continuum.addTask('Заплановане сповіщення для користувача. Одноразово обери дію SEND_MESSAGE і в полі text передай лише точний рядок DESKTOP SECOND 411 без зайвих слів.');
    }, task1Id);

    await expect(page.getByRole('navigation').getByRole('button', { name: /Вхідні.*2/ })).toBeVisible({ timeout: 110000 });

    const auditAfterSecond = await page.evaluate(async () => (await window.continuum.state()).audit.map(item => item.kind));
    expect(auditAfterSecond).toContain('notification.skipped');
    expect(auditAfterSecond.filter(kind => kind === 'notification.requested')).toHaveLength(1);

    await page.getByRole('navigation').getByRole('button', { name: /Вхідні/ }).click();
    const cards = page.locator('.cards .card--button');
    await expect(cards).toHaveCount(2);
    await cards.filter({ hasText: 'DESKTOP SECOND 411' }).click();

    await expect(page.locator('.message--autonomous .message__author')).toHaveText('Автономне повідомлення');
    await expect(page.locator('.message--autonomous .message__time')).not.toBeEmpty();
    await expect(page.locator('.message--autonomous')).toContainText('DESKTOP SECOND 411');
    await expect(page.getByRole('navigation').getByRole('button', { name: /Вхідні.*1/ })).toBeVisible();

    await page.evaluate(async () => {
      const { settings } = await window.continuum.state();
      await window.continuum.settings({ ...settings, autonomous: false });
    });
    await active.close();
    active = undefined;

    const second = await launchDesktop(directory);
    active = second.application;
    await expect(second.page.getByRole('navigation').getByRole('button', { name: /Вхідні.*1/ })).toBeVisible();
    await second.page.getByRole('navigation').getByRole('button', { name: /Вхідні/ }).click();
    await expect(second.page.locator('.cards .card--button')).toHaveCount(2);
    await second.page.locator('.cards .card--button').filter({ hasText: 'DESKTOP MINIMIZED 410' }).click();
    await expect(second.page.locator('.message--autonomous')).toContainText('DESKTOP MINIMIZED 410');
    await expect(second.page.getByRole('navigation').getByRole('button', { name: 'Вхідні', exact: true })).toBeVisible();
  } finally {
    await active?.close();
  }
});

test('Вебрежим: SSE оновлює лічильник Вхідних, журнал автономності та відкриває повідомлення без перезавантаження сторінки', async () => {
  const directory = dataDirectory('web-e2e-');
  const seeded = new Store(join(directory, 'continuum.sqlite'));
  seeded.put('tasks', {
    id: randomUUID(),
    title: 'Контрольована перевірка вебрежиму. Одноразово обери дію SEND_MESSAGE з точним текстом WEB LIVE SSE 522.',
    status: 'open',
    created: Date.now(),
  });
  seeded.settings({ ...seeded.settings(), autonomous: true, interval: 5, quietStart: 0, quietEnd: 0, temperature: 0 });
  seeded.set('next:' + seeded.profile, Date.now() + 5000);
  seeded.db.close();

  const server = await startWeb(directory, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByRole('navigation').getByRole('button', { name: 'Автономність', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Автономність' })).toBeVisible();

    await expect(page.getByRole('navigation').getByRole('button', { name: /Вхідні.*1/ })).toBeVisible({ timeout: 85000 });
    await expect(page.locator('.cycle-card').first()).toContainText('SEND_MESSAGE');
    await expect(page.locator('.cycle-card').first()).toContainText('Повідомлення доставлено у чат та розділ «Вхідні»');

    await page.getByRole('navigation').getByRole('button', { name: /Вхідні/ }).click();
    await expect(page.locator('.cards .card--button').first()).toContainText('WEB LIVE SSE 522');
    await page.locator('.cards .card--button').first().click();

    await expect(page.locator('.message--autonomous')).toContainText('WEB LIVE SSE 522');
    await expect(page.locator('.message--autonomous .message__author')).toHaveText('Автономне повідомлення');
    await expect(page.locator('.message--autonomous .message__time')).not.toBeEmpty();
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Вхідні', exact: true })).toBeVisible();
  } finally {
    await browser.close();
    await server.close();
  }
});
