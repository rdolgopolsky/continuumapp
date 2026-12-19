import { chromium, expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { pickWorkspace } from '../../src/main/workspaces';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../../src/main/database';
import { startWeb } from '../../src/main/web-server';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

type StreamScenario = {
  chunks: Array<{ content: string; delayMs: number }>;
};

function startStreamingMockOllama() {
  let chatCalls = 0;
  const originalFetch = globalThis.fetch;
  let nextScenario: StreamScenario = {
    chunks: [{ content: 'Повна відповідь.', delayMs: 40 }],
  };
  const queue: StreamScenario[] = [];

  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    if (url === '/api/version') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ version: '0.6.5-mock' }));
      return;
    }
    if (url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        models: [
          { name: 'qwen3.6:35b-a3b-q4_K_M', digest: 'd35b', size: 22_000_000_000, details: { parameter_size: '35B', quantization_level: 'Q4_K_M', family: 'qwen35' } },
        ],
      }));
      return;
    }
    if (url === '/api/ps') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ models: [] }));
      return;
    }
    const raw: Buffer[] = [];
    req.on('data', part => raw.push(Buffer.from(part)));
    req.on('end', () => {
      if (url === '/api/show') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          capabilities: ['completion'],
          model_info: { 'qwen.context_length': 32768 },
          details: { parameter_size: '35B', quantization_level: 'Q4_K_M', family: 'qwen35' },
        }));
        return;
      }
      if (url === '/api/chat') {
        chatCalls++;
        const scenario = queue.shift() ?? nextScenario;
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.flushHeaders();
        let closed = false;
        res.on('close', () => {
          closed = true;
        });
        void (async () => {
          for (const item of scenario.chunks) {
            await new Promise(resolveWait => setTimeout(resolveWait, item.delayMs));
            if (closed || res.writableEnded) return;
            res.write(JSON.stringify({ message: { content: item.content }, done: false }) + '\n');
          }
          if (!closed && !res.writableEnded) {
            res.write(JSON.stringify({
              done: true,
              done_reason: 'stop',
              prompt_eval_count: 40,
              eval_count: scenario.chunks.length * 5,
              load_duration: 10_000_000,
              prompt_eval_duration: 20_000_000,
              eval_duration: 40_000_000,
            }) + '\n');
            res.end();
          }
        })();
        return;
      }
      res.writeHead(404).end();
    });
  });

  return {
    chatCalls: () => chatCalls,
    setDefault(scenario: StreamScenario) {
      nextScenario = scenario;
    },
    enqueue(scenario: StreamScenario) {
      queue.push(scenario);
    },
    async start() {
      await new Promise<void>(resolveReady => server.listen(0, '127.0.0.1', resolveReady));
      const port = (server.address() as { port: number }).port;
      globalThis.fetch = async (input, init) => {
        const parsed = new URL(input instanceof Request ? input.url : input.toString());
        if (parsed.origin === 'http://127.0.0.1:11434') {
          parsed.port = String(port);
          return originalFetch(parsed.toString(), init);
        }
        return originalFetch(input, init);
      };
    },
    async stop() {
      globalThis.fetch = originalFetch;
      server.closeAllConnections();
      await new Promise<void>(resolveClose => server.close(() => resolveClose()));
    },
  };
}

test('C1 приховує непідтверджений потік і зберігає причину неповноти після reload', async () => {
  const dir = tempDir('c1-integrity-');
  const store = new Store(join(dir, 'continuum.sqlite'));
  store.settings({ ...store.settings(), model: 'qwen3.6:35b-a3b-q4_K_M' });
  store.put('chats', { id: '44444444-4444-4444-8444-444444444444', workspace: '', title: 'Джерело C1', autonomous: 0, unread: 0, created: Date.now() });
  store.db.close();
  const mock = startStreamingMockOllama();
  mock.setDefault({ chunks: [{ content: 'FABRICATED_C1', delayMs: 80 }, { content: ' END', delayMs: 200 }] });
  await mock.start();
  const web = await startWeb(dir, resolve('dist/renderer'), 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(web.url);
    const open = () => page.getByTestId('sidebar').getByRole('button', { name: 'Джерело C1', exact: true }).click();
    await open();
    await page.evaluate(() => {
      new MutationObserver(() => {
        if (document.body.textContent?.includes('FABRICATED_C1')) document.body.dataset.leaked = 'true';
      }).observe(document.body, { subtree: true, characterData: true, childList: true });
    });
    await page.getByLabel('Повідомлення').fill('Покажи оригінал STORY_EN.md дослівно');
    await page.getByRole('button', { name: 'Надіслати' }).click();
    const partial = page.locator('[data-partial-message="true"]');
    await expect(partial).toContainText('Повноту оригіналу не підтверджено');
    await expect(page.locator('body')).not.toHaveAttribute('data-leaked', 'true');
    await page.reload();
    await open();
    await expect(partial).toContainText('Повноту оригіналу не підтверджено');
    await expect(page.getByText('FABRICATED_C1', { exact: false })).toHaveCount(0);
  } finally {
    await browser.close();
    await web.close();
    await mock.stop();
  }
});

test('C1.1 показує українську історію повністю та безпечно після перезапуску', async () => {
  const dir = tempDir('c11-document-');
  const root = join(dir, 'library');
  const folder = join(root, 'stories', 'TDR-003');
  for (const other of ['stories/TDR-001', 'stories/TDR-002', 'archive/TDR-003/experimental-v1']) {
    mkdirSync(join(root, other), { recursive: true });
    writeFileSync(join(root, other, 'STORY_UA.md'), 'Інша версія ' + other);
  }
  mkdirSync(folder, { recursive: true });
  mkdirSync(join(root, 'ideas'));
  const prefix = '# Тихе море 🌊\r\n<script>window.untrusted = 1</script>\n<img src="https://invalid.example/leak">\r\n';
  const suffix = '\nКінець історії';
  const lines = Array.from({ length: 368 }, (_, i) => 'Ніч ' + i + '. Над морем засвітився маяк.').join('\r\n');
  const original = (prefix + lines).padEnd(27828 - suffix.length, 'я') + suffix;
  expect(original).toHaveLength(27828);
  expect(original.split('\n')).toHaveLength(372);
  writeFileSync(join(folder, 'STORY_UA.md'), original);
  writeFileSync(join(folder, 'STORY_EN.md'), 'Different original');
  writeFileSync(join(root, 'ideas', 'FIRST_STORY_CONCEPTS.md'), 'Україномовний переклад історії');
  const path = join(dir, 'continuum.sqlite');
  const store = new Store(path);
  const space = store.put('workspaces', pickWorkspace(root));
  store.settings({ ...store.settings(), context: 4096, model: 'qwen3.6:35b-a3b-q4_K_M' });
  store.put('chats', { id: '55555555-5555-4555-8555-555555555555', workspace: space.id, title: 'Читання C1.1',
    customTitle: true, autonomous: 0, unread: 0, created: Date.now(), permissionPolicy: { preset: 'read_only', updatedAt: Date.now() } });
  store.db.close();
  const mock = startStreamingMockOllama();
  await mock.start();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const first of [true, false]) {
      const web = await startWeb(dir, resolve('dist/renderer'), 0);
      const page = await browser.newPage();
      const external: string[] = [];
      await page.route('https://invalid.example/**', route => { external.push(route.request().url()); return route.abort(); });
      try {
        await page.goto(web.url);
        await page.getByTestId('sidebar').getByRole('button', { name: 'Читання C1.1', exact: true }).click();
        if (first) {
          await page.getByLabel('Повідомлення').fill('Знайди Україномовний переклад історії 003 і дай мені його прочитати тут в чаті.');
          await page.getByRole('button', { name: 'Надіслати' }).click();
        }
        const document = page.getByTestId('document-original');
        await expect(document).toBeVisible();
        expect(await document.textContent()).toBe(original);
        await expect(page.getByRole('button', { name: 'Копіювати оригінал' })).toBeVisible();
        await page.getByRole('button', { name: 'Перегляд Markdown' }).click();
        await expect(page.getByRole('heading', { name: /Тихе море/u })).toBeVisible();
        expect(await page.evaluate(() => 'untrusted' in window)).toBe(false);
        expect(external).toEqual([]);
        expect(mock.chatCalls()).toBe(0);
        if (!first) {
          mock.setDefault({ chunks: [{ content: 'Дякую за відгук!', delayMs: 10 }] });
          await page.getByLabel('Повідомлення').fill('фіга ти швидкий');
          await page.getByRole('button', { name: 'Надіслати' }).click();
          await expect(page.getByText('Дякую за відгук!', { exact: true })).toBeVisible();
          await expect(page.getByRole('button', { name: 'Надіслати', exact: true })).toBeVisible();
          expect(mock.chatCalls()).toBe(1);
          await expect(page.getByRole('button', { name: 'Копіювати оригінал' })).toHaveCount(1);
        }
      } finally { await page.close(); await web.close(); }
    }
    const persisted = new Store(path);
    try {
      expect(persisted.list('messages').reverse().filter(m => m.role === 'assistant').map(m => m.content)).toEqual([original, 'Дякую за відгук!']);
      expect(persisted.list('runs').flatMap(run => run.operations).filter(op => op.tool === 'workspace_read')).toHaveLength(1);
      expect(persisted.journal().some(entry => entry.kind === 'turn.dialogue')).toBe(true);
    } finally { persisted.db.close(); }
  } finally { await browser.close(); await mock.stop(); }
});
