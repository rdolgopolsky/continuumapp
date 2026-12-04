import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fullWorkspacePermissions } from '../../../src/contracts';
import { Store } from '../../../src/main/database';
import { startWeb } from '../../../src/main/web-server';
import { pickWorkspace } from '../../../src/main/workspaces';
import type { BenchmarkCheckResult, BenchmarkScenario } from '../shared/types';

function resolveSafePath(projectDir: string, relPath: string): string {
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/u, '');
  const target = resolve(projectDir, cleaned);
  const rel = relative(projectDir, target);
  if (!rel || rel.startsWith('..') || rel.includes(':')) {
    throw new Error(`Некоректний шлях у стартовому проєкті: ${relPath}`);
  }
  return target;
}

async function runIndependentChecks(
  rootDir: string,
  projectDir: string,
  origin: string,
  scenario: BenchmarkScenario,
  pageErrors: string[]
): Promise<BenchmarkCheckResult[]> {
  const results: BenchmarkCheckResult[] = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    let navigated = false;

    const ensureNavigated = async () => {
      if (!navigated) {
        await page.goto(origin, { waitUntil: 'networkidle' });
        navigated = true;
      }
    };

    for (const check of scenario.checks) {
      try {
        if (check.type === 'files-exist') {
          const dir = String(check.config.directory ?? 'tests');
          const pattern = new RegExp(String(check.config.pattern ?? '\\.(?:js|mjs|cjs)$'), 'u');
          const targetDir = resolveSafePath(projectDir, dir);
          const matched = existsSync(targetDir)
            ? readdirSync(targetDir).filter((name) => pattern.test(name))
            : [];
          results.push({
            id: check.id,
            title: check.title,
            passed: matched.length > 0,
            details:
              matched.length > 0
                ? `Знайдено файли: ${matched.join(', ')}`
                : `У каталозі ${dir} не знайдено файлів за шаблоном ${pattern.source}.`,
          });
        } else if (check.type === 'node-test') {
          const output = execFileSync(process.execPath, ['--test'], {
            cwd: projectDir,
            encoding: 'utf8',
            timeout: 60_000,
          });
          const passedMatch = /pass\s+([1-9]\d*)/u.test(output);
          results.push({
            id: check.id,
            title: check.title,
            passed: passedMatch,
            details: output.slice(0, 500),
          });
        } else if (check.type === 'vite-build') {
          execFileSync(process.execPath, [resolve(rootDir, 'node_modules/vite/bin/vite.js'), 'build'], {
            cwd: projectDir,
            encoding: 'utf8',
            timeout: 60_000,
          });
          const built = existsSync(join(projectDir, 'dist/index.html'));
          results.push({
            id: check.id,
            title: check.title,
            passed: built,
            details: built ? 'dist/index.html зібрано успішно.' : 'dist/index.html не створено.',
          });
        } else if (check.type === 'playwright-dom') {
          await ensureNavigated();
          const cellSelector = String(check.config.cellSelector ?? '[data-cell]');
          const expectedCells = Number(check.config.expectedCells ?? 64);
          const pieceSelector = String(check.config.pieceSelector ?? '[data-piece]');
          const scoreSelector = String(check.config.scoreSelector ?? '[data-score]');
          const cellCount = await page.locator(cellSelector).count();
          const pieceCount = await page.locator(pieceSelector).count();
          const scoreVisible = await page.locator(scoreSelector).first().isVisible().catch(() => false);
          const ok = cellCount === expectedCells && pieceCount > 0 && scoreVisible;
          results.push({
            id: check.id,
            title: check.title,
            passed: ok,
            details: `cells=${cellCount}/${expectedCells}, pieces=${pieceCount}, scoreVisible=${scoreVisible}`,
          });
        } else if (check.type === 'playwright-responsive') {
          await ensureNavigated();
          const widths = Array.isArray(check.config.widths)
            ? check.config.widths.map(Number)
            : [390, 1280];
          const reports: string[] = [];
          let allOk = true;
          for (const width of widths) {
            await page.setViewportSize({ width, height: 844 });
            const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
            if (scrollWidth > width) allOk = false;
            reports.push(`${width}px->scrollWidth=${scrollWidth}`);
          }
          results.push({
            id: check.id,
            title: check.title,
            passed: allOk,
            details: reports.join(', '),
          });
        } else if (check.type === 'playwright-drag-score') {
          await ensureNavigated();
          await page.setViewportSize({ width: 390, height: 844 });
          const pieceSelector = String(check.config.pieceSelector ?? '[data-piece]');
          const cellSelector = String(check.config.cellSelector ?? '[data-cell]');
          const scoreSelector = String(check.config.scoreSelector ?? '[data-score]');
          const cellIndex = Number(check.config.cellIndex ?? 18);
          const startScore = (await page.locator(scoreSelector).first().textContent()) ?? '';
          const pieceBox = await page.locator(pieceSelector).first().boundingBox();
          const targetBox = await page.locator(cellSelector).nth(cellIndex).boundingBox();
          if (!pieceBox || !targetBox) {
            results.push({
              id: check.id,
              title: check.title,
              passed: false,
              details: 'Відсутня видима фігура або цільова клітинка для перетягування.',
            });
          } else {
            await page.mouse.move(pieceBox.x + pieceBox.width / 2, pieceBox.y + pieceBox.height / 2);
            await page.mouse.down();
            await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, {
              steps: 12,
            });
            await page.mouse.up();
            const afterScore = (await page.locator(scoreSelector).first().textContent()) ?? '';
            const changed = afterScore.trim() !== startScore.trim();
            results.push({
              id: check.id,
              title: check.title,
              passed: changed,
              details: `Рахунок до="${startScore.trim()}", після="${afterScore.trim()}"`,
            });
          }
        } else if (check.type === 'playwright-no-errors') {
          await ensureNavigated();
          results.push({
            id: check.id,
            title: check.title,
            passed: pageErrors.length === 0,
            details:
              pageErrors.length === 0
                ? 'Помилки сторінки відсутні.'
                : pageErrors.join(' | '),
          });
        }
      } catch (error) {
        results.push({
          id: check.id,
          title: check.title,
          passed: false,
          details: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } finally {
    await browser.close();
  }
  return results;
}

async function main(): Promise<void> {
  const scenarioPath = process.argv[2];
  const rootDir = process.argv[3];
  const dataDir = process.argv[4];
  const tmpDir = process.argv[5];
  if (!scenarioPath || !rootDir || !dataDir || !tmpDir) {
    throw new Error('Недостатньо аргументів для запуску benchmark-worker.');
  }

  const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8')) as BenchmarkScenario;
  const projectDir = mkdtempSync(join(tmpDir, `bench-${scenario.id}-`));
  for (const file of scenario.starterFiles) {
    const abs = resolveSafePath(projectDir, file.path);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, file.content, 'utf8');
  }

  const vite = await createServer({
    root: projectDir,
    configFile: false,
    server: { host: '127.0.0.1', port: 0 },
  });
  await vite.listen();
  const origin = new URL(vite.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5173').origin;

  let web: Awaited<ReturnType<typeof startWeb>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const seeded = new Store(join(dataDir, 'continuum.sqlite'));
    const space = seeded.put('workspaces', {
      ...pickWorkspace(projectDir),
      mode: 'full',
      permissions: fullWorkspacePermissions(),
    });
    const chat = seeded.put('chats', {
      id: '67e4b000-2d33-47a0-9cc8-000000000001',
      workspace: space.id,
      title: scenario.name,
      autonomous: 0,
      unread: 0,
      created: Date.now(),
      browserOrigins: [origin],
    });
    seeded.settings({
      ...seeded.settings(),
      model: scenario.model,
      taskBudgetMode: 'adaptive',
      taskInitialTokens: 16384,
      maxTaskTokens: scenario.limits.maxTaskTokens,
      maxTaskSeconds: scenario.limits.maxTaskSeconds,
      maxIterations: scenario.limits.maxIterations,
      maxToolCalls: scenario.limits.maxToolCalls,
      maxContext: scenario.limits.maxContext,
      maxOutputPerCall: scenario.limits.maxOutputPerCall,
      thinkingMode: scenario.limits.thinkingMode,
    });
    seeded.db.close();

    web = await startWeb(dataDir, resolve(rootDir, 'dist/renderer'), 0);
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(web.url, { waitUntil: 'networkidle' });

    const promptText = `${scenario.prompt}\nDev-сервер уже працює на ${origin}. Перевір результат там через браузер.`;
    await page.evaluate(
      async ({ id, text }) => {
        const api = (window as unknown as {
          continuum: {
            send: (payload: { chat: string; text: string; attachments: string[]; forcePlan: boolean }) => Promise<void>;
          };
        }).continuum;
        await api.send({ chat: id, text, attachments: [], forcePlan: true });
      },
      { id: chat.id, text: promptText }
    );

    const plans = await page.evaluate(async (id) => {
      const api = (window as unknown as {
        continuum: {
          plans: (chatId: string) => Promise<Array<{
            status: string;
            error?: string;
            metrics: {
              promptTokens: number;
              outputTokens: number;
              totalTokens: number;
              modelCalls: number;
              toolCalls: number;
              compactions: number;
            };
            checkpoints: unknown[];
            finalVerification?: { passed: boolean };
          }>>;
        };
      }).continuum;
      return api.plans(id);
    }, chat.id);

    const plan = plans[0];
    await browser.close();
    browser = undefined;

    const pageErrors: string[] = [];
    const checks = await runIndependentChecks(rootDir, projectDir, origin, scenario, pageErrors);
    const allChecksPassed = checks.every((c) => c.passed);
    const planCompleted = plan?.status === 'completed' && plan?.finalVerification?.passed === true;

    console.log(
      'CONTINUUM_TELEMETRY ' +
        JSON.stringify({
          promptTokens: plan?.metrics.promptTokens ?? null,
          outputTokens: plan?.metrics.outputTokens ?? null,
          totalTokens: plan?.metrics.totalTokens ?? null,
          modelCalls: plan?.metrics.modelCalls ?? null,
          toolCalls: plan?.metrics.toolCalls ?? null,
          compactions: plan?.metrics.compactions ?? null,
          checkpoints: plan?.checkpoints.length ?? null,
        })
    );
    console.log(
      'CONTINUUM_BENCHMARK_RESULT ' +
        JSON.stringify({
          planStatus: plan?.status ?? 'missing',
          planError: plan?.error ?? null,
          finalVerificationPassed: Boolean(plan?.finalVerification?.passed),
          checks,
          passed: allChecksPassed && planCompleted,
        })
    );

    if (!allChecksPassed || !planCompleted) {
      process.exitCode = 1;
    }
  } finally {
    await browser?.close();
    await web?.close();
    await vite.close();
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
