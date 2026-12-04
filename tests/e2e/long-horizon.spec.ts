import { test, expect, _electron, chromium } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fullWorkspacePermissions } from '../../src/contracts';
import type { ExecutionPlan } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';
import { pickWorkspace } from '../../src/main/workspaces';

function dataDirectory(prefix: string) {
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

function seedInterruptedPlan(directory: string, project: string): { spaceId: string; chatId: string; planId: string } {
  const seeded = new Store(join(directory, 'continuum.sqlite'));
  const space = seeded.put('workspaces', { ...pickWorkspace(project), mode: 'full', background: 0, permissions: fullWorkspacePermissions(true) });
  const chatId = '44444444-1111-4111-8111-444444444444';
  const msgId = '55555555-1111-4111-8111-555555555555';
  const planId = '66666666-1111-4111-8111-666666666666';

  seeded.put('chats', { id: chatId, workspace: space.id, title: 'Довготривалий проєкт', autonomous: 0, unread: 0, created: Date.now() - 6000 });
  seeded.put('messages', { id: msgId, chat: chatId, role: 'user', content: '1. Створи a.js\n2. Створи b.js і протестуй', created: Date.now() - 5000, status: 'sent' });
  seeded.settings({ ...seeded.settings(), context: 4096, tokens: 768, temperature: 0, thinking: false });

  const plan: ExecutionPlan = {
    id: planId,
    chatId,
    messageId: msgId,
    runId: 'run-seed',
    workspaceId: space.id,
    originalPrompt: '1. Створити src/calc.js з функцією add(a, b)\n2. Створити tests/calc.test.js на node:test і запустити npm test',
    requirements: ['Модуль src/calc.js', 'Тест tests/calc.test.js'],
    acceptanceCriteria: ['npm test проходить'],
    status: 'running',
    currentStageId: 's2',
    stages: [
      {
        id: 's1',
        index: 0,
        title: 'Створення src/calc.js',
        objective: 'Створити базовий модуль',
        dependsOn: [],
        acceptanceCriteria: ['src/calc.js існує'],
        status: 'completed',
        attempts: 1,
        maxAttempts: 3,
        verified: true,
        modifiedFiles: ['src/calc.js'],
        errors: [],
        decisions: [],
        resultSummary: 'Створено src/calc.js',
      },
      {
        id: 's2',
        index: 1,
        title: 'Тести та перевірка',
        objective: 'Створити файл tests/calc.test.js з тестом add(2, 3) === 5 і запустити npm test',
        dependsOn: ['s1'],
        acceptanceCriteria: ['tests/calc.test.js існує', 'npm test проходить'],
        status: 'pending',
        attempts: 0,
        maxAttempts: 3,
        verified: false,
        modifiedFiles: [],
        errors: [],
        decisions: [],
      },
    ],
    checkpoints: [],
    decisions: [],
    modifiedFiles: ['src/calc.js'],
    irreversibleActions: [],
    metrics: {
      startedAt: Date.now() - 5000,
      elapsedMs: 5000,
      promptTokens: 450,
      outputTokens: 150,
      totalTokens: 600,
      modelCalls: 1,
      toolCalls: 1,
      compactions: 0,
      retries: 0,
      lastContextWindow: 4096,
      lastPromptTokens: 450,
    },
    budgets: { maxTaskSeconds: 180, maxTaskTokens: 64000, maxToolCalls: 40, maxStageRetries: 2, maxModelCalls: 24 },
    updatedAt: Date.now() - 5000,
  };
  seeded.put('plans', plan);
  seeded.db.close();
  return { spaceId: space.id, chatId, planId };
}

test('Desktop E2E: відновлення плану після перезапуску, згортання/розгортання, Продовжити і живе виконання', async () => {
  const directory = dataDirectory('e2e-lh-desktop-');
  const project = join(directory, 'proj');
  mkdirSync(join(project, 'src'), { recursive: true });
  mkdirSync(join(project, 'tests'), { recursive: true });
  writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'desktop-lh', type: 'module', scripts: { test: 'node --test' } }, null, 2));
  writeFileSync(join(project, 'src/calc.js'), 'export function add(a, b) { return a + b; }\n');

  seedInterruptedPlan(directory, project);

  let active: ElectronApplication | undefined;
  try {
    const first = await launchDesktop(directory);
    active = first.application;
    const { page } = first;

    await page.getByRole('button', { name: 'Довготривалий проєкт' }).click();
    await expect(page.locator('.plan')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.plan')).toHaveClass(/plan--paused/);
    await expect(page.locator('.plan__stage')).toHaveCount(2);

    await page.locator('.plan__header').click();
    await expect(page.locator('.plan__body')).toHaveCount(0);
    await page.locator('.plan__header').click();
    await expect(page.locator('.plan__body')).toBeVisible();

    await page.getByRole('button', { name: 'Продовжити', exact: true }).click();
    await expect(page.locator('.plan')).toHaveClass(/plan--completed/, { timeout: 120000 });
    await expect(page.locator('.plan__body')).toHaveCount(0);
    await page.locator('.plan__header').click();
    await expect(page.locator('.plan__verification--passed')).toBeVisible({ timeout: 15000 });
    expect(existsSync(join(project, 'tests/calc.test.js'))).toBe(true);
  } finally {
    await active?.close();
  }
});

test('Web SSE E2E: план виконання відображається, згортається та коректно скасовується без перезавантаження', async () => {
  const directory = dataDirectory('e2e-lh-web-');
  const project = join(directory, 'web-proj');
  mkdirSync(join(project, 'src'), { recursive: true });
  writeFileSync(join(project, 'src/calc.js'), 'export function add(a, b) { return a + b; }\n');

  seedInterruptedPlan(directory, project);
  const server = await startWeb(directory, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(server.url);
    await page.getByRole('button', { name: 'Довготривалий проєкт' }).click();

    await expect(page.locator('.plan')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.plan')).toHaveClass(/plan--paused/);
    await expect(page.locator('.plan__metrics')).toContainText('600 / 64000');

    await page.getByRole('button', { name: 'Скасувати', exact: true }).click();
    await expect(page.locator('.plan')).toHaveClass(/plan--cancelled/, { timeout: 15000 });

    await page.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
    await expect(page.getByText('Ліміт викликів інструментів')).toBeVisible();
    await expect(page.getByText('Повторні спроби етапу')).toBeVisible();
  } finally {
    await browser.close();
    await server.close();
  }
});
