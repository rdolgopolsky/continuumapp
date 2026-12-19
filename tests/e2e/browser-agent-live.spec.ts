import { recordAgentEvidence } from '../test-evidence';
import { createServer } from 'node:net';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium,expect,test } from '@playwright/test';
import { fullWorkspacePermissions } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { Runtime } from '../../src/main/runtime';
import { startWeb } from '../../src/main/web-server';
import { pickWorkspace } from '../../src/main/workspaces';

test('qwen3.5:9b запускає і виправляє локальну сторінку, використовуючи DOM і скриншоти',async () => {
  test.skip(process.env.CONTINUUM_WINDOWS_BROWSER_TESTS !== '1','Потрібен звичайний сеанс Windows із Chromium sandbox.');
  test.setTimeout(360_000);
  const listener = createServer();
  await new Promise<void>((resolve,reject) => {
    listener.once('error',reject);
    listener.listen(0,'127.0.0.1',resolve);
  });
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('Не вдалося зарезервувати порт.');
  await new Promise<void>(resolve => listener.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const root = resolve('continuum-test-data');
  mkdirSync(root,{recursive:true});
  const data = mkdtempSync(resolve(root,'browser-agent-db-'));
  const project = mkdtempSync(resolve(root,'browser-agent-site-'));
  const css = resolve(project,'style.css');
  writeFileSync(css,'body{margin:0} main{padding:20px} .card{width:900px;min-height:220px;background:#f05b62}');
  writeFileSync(resolve(project,'index.html'),'<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><title>Continuum layout fixture</title><main><article class="card">Панель огляду</article></main>');
  writeFileSync(resolve(project,'server.cjs'),[
    "const { createServer } = require('node:http');",
    "const { readFileSync } = require('node:fs');",
    "const { join } = require('node:path');",
    "createServer((req,res) => {",
    "  const css = req.url === '/style.css';",
    "  res.setHeader('Content-Type',css ? 'text/css' : 'text/html; charset=utf-8');",
    "  res.end(readFileSync(join(__dirname,css ? 'style.css' : 'index.html')));",
    "}).listen(Number(process.argv[2]),'127.0.0.1');",
  ].join('\n'));
  const store = new Store(resolve(data,'continuum.sqlite'));
  const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined);
  const space = store.put('workspaces',{...pickWorkspace(project),mode:'full',permissions:fullWorkspacePermissions()});
  const chat = runtime.chat(space.id,'Перевірка адаптивності');
  store.put('chats',{...chat,browserOrigins:[origin]});
  const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
  store.settings({...store.settings(),model:testModel,adaptiveMode:'manual',context:8192,maxTaskSeconds:300,maxIterations:15,maxTaskTokens:120_000});
  runtime.shutdown();
  store.db.close();

  const web = await startWeb(data,resolve('dist/renderer'),0);
  try {
    const harness = await chromium.launch();
    try {
      const page = await harness.newPage();
      await page.goto(web.url);
      await expect(page.getByRole('button',{name:'Перевірка адаптивності',exact:true})).toBeVisible();
      await page.evaluate(async ({chat,origin,port}) => {
        await window.continuum.send({chat,attachments:[],text:[
          'Запусти dev-сервер цього тестового проєкту через process_start, executable=node, args=["server.cjs","' + port + '"].',
          'Відкрий ' + origin + ' через browser_tab. На ширині 390 і висоті 844 перевір DOM, стилі .card і зроби скриншот.',
          'Усунь горизонтальне переповнення в style.css. Після правки онови сторінку і зроби новий скриншот.',
          'Перевір повторно на ширині 390 та 1280. Звітуй лише про факти і не зупиняй сервер до завершення перевірки.',
        ].join(' ')});
      },{chat:chat.id,origin,port:address.port});
      const runs = await page.evaluate(chat => window.continuum.runs(chat),chat.id);
      const plans = await page.evaluate(chat => window.continuum.plans(chat),chat.id);
      recordAgentEvidence('Виправлення CSS', runs, plans);
      const operations = runs.flatMap(run => run.operations);
      expect(operations.some(op => op.tool === 'terminal_run' && /^(?:npm|pnpm|yarn) (?:run )?test\b/iu.test(op.target ?? ''))).toBe(false);
      expect(operations.some(op => op.tool === 'process_start' && op.status === 'completed')).toBe(true);
      expect(operations.some(op => op.tool === 'browser_tab' && op.target === 'inspect' && op.status === 'completed')).toBe(true);
      expect(operations.filter(op => op.imageAttachment).length).toBeGreaterThanOrEqual(2);
      expect(readFileSync(css,'utf8')).not.toBe('body{margin:0} main{padding:20px} .card{width:900px;min-height:220px;background:#f05b62}');
      for (const width of [390,1280]) {
        const independent = await harness.newPage({viewport:{width,height:844}});
        try {
          await independent.goto(origin);
          expect(await independent.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          await expect(independent.locator('.card')).toBeVisible();
        } finally {
          await independent.close();
        }
      }
      expect(plans.at(-1)?.criteria?.filter(c => c.mandatory && c.status !== 'verified')).toEqual([]);
      expect(plans.at(-1)?.finalVerification?.passed, 'План підтвердив браузерну перевірку після правок').toBe(true);
    } finally {
      await harness.close();
    }
  } finally {
    await web.close();
  }
});
