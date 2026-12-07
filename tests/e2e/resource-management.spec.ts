import { expect, test, chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

test.describe('Intelligent Resource Management & Chat Model Selector E2E (Mocked Ollama)', () => {
  test('Web SSE: вибір моделі на чат, приховування embedding, попередження Vision, блокування під час генерації та спрощені налаштування', async () => {
    const dir = tempDir('resource-e2e-');
    const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pngPath = join(dir, 'sample.png');
    writeFileSync(pngPath, Buffer.from(tinyPngBase64, 'base64'));

    const seeded = new Store(join(dir, 'continuum.sqlite'));
    seeded.settings({ ...seeded.settings(), model: 'alpha:latest', embeddingModel: 'embeddinggemma:latest' });
    seeded.db.close();

    const originalFetch = globalThis.fetch;
    const slowGate: { release?: () => void } = {};
    const seenChatModels: string[] = [];

    const ollamaMock = createServer((req, res) => {
      const url = req.url ?? '/';
      if (url === '/api/version') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ version: '0.6.0-mock' }));
        return;
      }
      if (url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          models: [
            { name: 'alpha:latest', digest: 'alpha-1', size: 4_500_000_000, details: { parameter_size: '7B', quantization_level: 'Q4_K_M', family: 'qwen' } },
            { name: 'beta:latest', digest: 'beta-1', size: 6_200_000_000, details: { parameter_size: '9B', quantization_level: 'Q4_K_M', family: 'qwen' } },
            { name: 'embeddinggemma:latest', digest: 'embed-1', size: 300_000_000, capabilities: ['embedding'], details: { parameter_size: '300M', quantization_level: 'F16', family: 'gemma' } },
          ],
        }));
        return;
      }
      if (url === '/api/ps') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ models: [] }));
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', part => chunks.push(Buffer.from(part)));
      req.on('end', () => {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) as { model?: string } : {};
        if (url === '/api/show') {
          if (body.model === 'beta:latest') {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ capabilities: ['completion', 'tools', 'vision'], model_info: { 'qwen.context_length': 32768 } }));
          } else if (body.model === 'embeddinggemma:latest') {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ capabilities: ['embedding'], model_info: { 'gemma.context_length': 2048 } }));
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ capabilities: ['completion', 'tools'], model_info: { 'qwen.context_length': 16384 } }));
          }
          return;
        }
        if (url === '/api/chat') {
          seenChatModels.push(body.model ?? '');
          const respond = () => {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: { content: 'Відповідь від ' + body.model }, done: true, eval_count: 12, prompt_eval_count: 24, eval_duration: 500_000_000 }) + '\n');
          };
          if (seenChatModels.length === 1) {
            slowGate.release = respond;
          } else {
            respond();
          }
          return;
        }
        res.writeHead(404).end();
      });
    });

    await new Promise<void>(resolveReady => ollamaMock.listen(0, '127.0.0.1', resolveReady));
    const mockPort = (ollamaMock.address() as { port: number }).port;
    globalThis.fetch = async (input, init) => {
      const parsed = new URL(input instanceof Request ? input.url : input.toString());
      if (parsed.origin === 'http://127.0.0.1:11434') {
        parsed.port = String(mockPort);
        return originalFetch(parsed.toString(), init);
      }
      return originalFetch(input, init);
    };

    const web = await startWeb(dir, resolve('dist/renderer'), 0);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(web.url);
      await expect(page.getByRole('navigation')).toBeVisible();

      const selector = page.locator('[data-model-selector-trigger]');
      await expect(selector).toBeVisible();
      await expect.poll(async () => {
        await selector.click();
        const count = await page.locator('#continuum-overlay-root [data-model-option="beta:latest"]').count();
        await page.keyboard.press('Escape');
        return count;
      }, { timeout: 15000 }).toBe(1);
      await selector.click();
      const optionTexts = await page.locator('#continuum-overlay-root [role="option"]').allTextContents();
      expect(optionTexts.some(t => t.includes('embeddinggemma'))).toBe(false);
      expect(optionTexts.some(t => t.includes('alpha:latest'))).toBe(true);
      expect(optionTexts.some(t => t.includes('beta:latest'))).toBe(true);
      await page.keyboard.press('Escape');

      await page.getByRole('textbox', { name: 'Повідомлення' }).fill('Перший чат');
      await page.getByRole('button', { name: 'Надіслати' }).click();
      await expect(selector).toBeDisabled({ timeout: 5000 });
      await expect(page.locator('.model-picker__lock')).toBeVisible();
      slowGate.release?.();
      await expect(selector).toBeEnabled({ timeout: 10000 });
      expect(seenChatModels[0]).toBe('alpha:latest');

      await page.getByRole('button', { name: 'Новий чат' }).click();
      await selector.click();
      await page.locator('#continuum-overlay-root [data-model-option="beta:latest"]').click();
      await expect(selector).toHaveAttribute('data-model-value', 'beta:latest');

      await page.getByRole('button', { name: 'Перший чат', exact: true }).click();
      await expect(selector).toHaveAttribute('data-model-value', 'alpha:latest');

      await page.evaluate(() => {
        const area = document.querySelector('textarea[aria-label="Повідомлення"]');
        const dt = new DataTransfer();
        const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
        dt.items.add(new File([bytes], 'screen.png', { type: 'image/png' }));
        area?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
      });
      await expect(page.locator('.capability-warning')).toBeVisible({ timeout: 5000 });
      await expect(selector).toHaveAttribute('data-model-value', 'alpha:latest');

      await page.getByRole('navigation').getByRole('button', { name: 'Налаштування', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Основні налаштування' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Система та продуктивність' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Обмеження завдань' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Локальні моделі' })).toBeVisible();
      await expect(page.getByLabel('Ліміт часу, год')).toBeVisible();
      await expect(page.getByLabel('Ліміт часу, хв')).toBeVisible();

      const devSummary = page.getByText('Налаштування для розробників');
      await expect(devSummary).toBeVisible();
      await expect(page.getByRole('button', { name: 'Скинути до автоматичного режиму' })).not.toBeVisible();
      await devSummary.click();
      await expect(page.getByRole('button', { name: 'Скинути до автоматичного режиму' })).toBeVisible();
    } finally {
      globalThis.fetch = originalFetch;
      await browser.close();
      await web.close();
      ollamaMock.close();
    }
  });
});
