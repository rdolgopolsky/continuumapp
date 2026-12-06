import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, chromium } from '@playwright/test';
import { createServer } from 'vite';
import { fullWorkspacePermissions } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';
import { pickWorkspace } from '../../src/main/workspaces';

test('qwen3.5:9b створює Block Puzzle із чистого Vite-проєкту в адаптивному бюджеті', async () => {
  test.skip(process.env.CONTINUUM_LIVE_TESTS !== '1', 'Потрібна локальна qwen3.5:9b.');
  test.setTimeout(1_260_000);
  const parent = resolve('continuum-test-data');
  mkdirSync(parent, { recursive: true });
  const data = mkdtempSync(join(parent, 'block-puzzle-db-'));
  const project = mkdtempSync(join(parent, 'block-puzzle-vite-'));
  mkdirSync(join(project, 'src'));
  mkdirSync(join(project, 'tests'));
  writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'block-puzzle', type: 'module', scripts: { dev: 'vite', build: 'vite build', test: 'node --test' }, devDependencies: { vite: '8.4.1' } }));
  writeFileSync(join(project, 'index.html'), '<!doctype html><html lang="uk"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Block Puzzle</title><div id="app"></div><script type="module" src="/src/main.js"></script></html>');
  writeFileSync(join(project, 'src/main.js'), "import './style.css';\ndocument.querySelector('#app').textContent = 'Vite';\n");
  writeFileSync(join(project, 'src/style.css'), 'body { margin: 0; }\n');
  writeFileSync(join(project, 'AGENTS.md'), [
    '# Block Puzzle',
    'Vite і npm-скрипти вже налаштовані. Використовуй наявний src/main.js, CSS і node:test, без нових залежностей.',
    'У JS, HTML і CSS не додавай коментарів. Імена нових класів формуй за BEM.',
  ].join('\n'));
  const vite = await createServer({ root: project, configFile: false, server: { host: '127.0.0.1', port: 0 } });
  await vite.listen();
  const origin = new URL(vite.resolvedUrls?.local[0] ?? '').origin;
  let web: Awaited<ReturnType<typeof startWeb>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const seeded = new Store(join(data, 'continuum.sqlite'));
    const space = seeded.put('workspaces', { ...pickWorkspace(project), mode: 'full', permissions: fullWorkspacePermissions() });
    const chat = seeded.put('chats', {
      id: '67e4b000-2d33-47a0-9cc8-000000000001', workspace: space.id, title: 'Block Puzzle',
      autonomous: 0, unread: 0, created: Date.now(), browserOrigins: [origin],
    });
    const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
    seeded.settings({ ...seeded.settings(), model: testModel, taskBudgetMode: 'adaptive', taskInitialTokens: 16384, maxTaskTokens: 240000,
      maxTaskSeconds: 1_140, maxIterations: 56, maxToolCalls: 140, maxContext: 12288, maxOutputPerCall: 4096, thinkingMode: 'off' });
    seeded.db.close();
    web = await startWeb(data, resolve('dist/renderer'), 0);
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(web.url);
    await expect(page.getByRole('button', { name: 'Block Puzzle', exact: true })).toBeVisible();
    const prompt = [
      'Зроби повноцінну браузерну гру Block Puzzle в підготовленому Vite-проєкті. Почни з ігрової логіки та використай наявні точку входу й npm-скрипти.',
      'Потрібні поле 8×8, набір фігур, перетягування мишею і пальцем, очищення повних рядків та стовпців, очки, рекорд у localStorage, перезапуск і завершення гри, коли жодна фігура не поміщається.',
      'Додай автоматизовані тести правил через node:test у tests, запусти npm test і npm run build.',
      'Потрібна адаптивність на 390 і 1280 px. Dev-сервер уже працює на ' + origin + '. Перевір гру там через браузер, включно з DOM і горизонтальним переповненням.',
      'Для незалежної перевірки UI використай data-cell на кожній клітинці, data-piece на кожній доступній фігурі та data-score на числовому рахунку.',
    ].join('\n');
    await page.evaluate(({ id, prompt }) => window.continuum.send({ chat: id, text: prompt, attachments: [], forcePlan: true }), { id: chat.id, prompt });
    const [plan] = await page.evaluate(id => window.continuum.plans(id), chat.id);
    const elapsed = plan.metrics.elapsedMs;
    console.info('BLOCK_PUZZLE_RESULT', JSON.stringify({
      status: plan.status, reason: plan.error, elapsed, tokens: plan.metrics.totalTokens,
      allocation: plan.budgets.allocatedTokens, modelCalls: plan.metrics.modelCalls, tools: plan.metrics.toolCalls,
      files: plan.modifiedFiles, checkpoints: plan.checkpoints.length,
    }));
    expect(plan.budgets.allocatedTokens).toBeGreaterThan(16384);
    expect(plan.metrics.totalTokens).toBeLessThanOrEqual(plan.budgets.maxTaskTokens);
    expect(readdirSync(join(project, 'tests')).some(file => /\.(?:js|mjs|cjs)$/u.test(file))).toBeTruthy();
    expect(execFileSync(process.execPath, ['--test'], { cwd: project, encoding: 'utf8' })).toMatch(/pass\s+[1-9]/u);
    execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build'], { cwd: project });
    expect(existsSync(join(project, 'dist/index.html'))).toBe(true);
    const game = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors: string[] = [];
    game.on('pageerror', error => errors.push(error.message));
    await game.goto(origin);
    await expect(game.locator('[data-cell]')).toHaveCount(64);
    const piece = game.locator('[data-piece]').first();
    await expect(piece).toBeVisible();
    for (const width of [390, 1280]) {
      await game.setViewportSize({ width, height: 844 });
      expect(await game.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    const startScore = await game.locator('[data-score]').textContent();
    const source = await piece.boundingBox();
    const target = await game.locator('[data-cell]').nth(18).boundingBox();
    if (!source || !target) throw new Error('Відсутня фігура або клітинка.');
    await game.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await game.mouse.down();
    await game.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
    await game.mouse.up();
    await expect(game.locator('[data-score]')).not.toHaveText(startScore ?? '');
    expect(errors).toEqual([]);
    expect(plan.status).toBe('completed');
    expect(plan.finalVerification?.passed).toBe(true);
  } finally {
    await browser?.close();
    await web?.close();
    await vite.close();
  }
});
