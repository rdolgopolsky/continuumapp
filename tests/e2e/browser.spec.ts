import { recordAgentEvidence } from '../test-evidence';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { startWeb } from '../../src/main/web-server';
import { Store } from '../../src/main/database';
import { Runtime } from '../../src/main/runtime';

test.describe('Браузер у чаті: контексти, ізоляція, панель і автономні дії', () => {
  test('детерміновано перевіряє контексти, вкладки, панель керування та збереження через DPAPI', async () => {
    test.setTimeout(120_000);
    const fixture = createServer((request,response) => {
      if (request.url === '/probe.css') {
        response.setHeader('Content-Type', 'text/css; charset=utf-8');
        response.end('#probe { min-height: 24px; }');
        return;
      }
      const name = request.url === '/first' ? 'Сторінка A' : request.url === '/second' ? 'Сторінка B' : 'Друга вкладка A';
      const cookie = request.headers.cookie ?? '';
      response.setHeader('Content-Type','text/html; charset=utf-8');
      if (request.url === '/first') response.setHeader('Set-Cookie','scope=chat-a; Path=/');
      response.end(`<!doctype html><title>${name}</title><link rel="stylesheet" href="/probe.css"><h1>${name}</h1><p>${cookie || 'empty'}</p><button id="probe" onclick="document.querySelector('#result').textContent='NOVEN-870'">Показати код</button><p id="result"></p><div style="height:900px"></div><script>if (location.pathname === '/first') localStorage.setItem('scope','chat-a'); document.body.append(localStorage.getItem('scope') || 'no local data');</script>`);
    });
    fixture.listen(0,'127.0.0.1');
    await once(fixture,'listening');
    const address = fixture.address();
    if (!address || typeof address === 'string') throw new Error('Немає адреси тестової сторінки.');
    const target = 'http://127.0.0.1:' + address.port;
    const directory = resolve('continuum-test-data');
    mkdirSync(directory,{recursive:true});
    const data = mkdtempSync(resolve(directory,'browser-e2e-det-'));
    const store = new Store(resolve(data,'continuum.sqlite'));
    const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined);
    const a = runtime.chat('','Браузер A').id;
    const b = runtime.chat('','Браузер B').id;
    runtime.shutdown();
    store.db.close();
    let web = await startWeb(data,resolve('dist/renderer'),0);
    try {
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(web.url);
        await expect(page.getByRole('button',{name:'Відкрити браузер чату'})).toBeVisible();
        const result = await page.evaluate(async ({target,a,b}) => {
          const api = window.continuum;
          const first = await api.browser({chat:a,action:'go',value:target + '/first'});
          const next = await api.browser({chat:a,action:'new-tab',value:target + '/third'});
          const other = await api.browser({chat:b,action:'go',value:target + '/second'});
          const firstTab = first.tabs[0].id;
          const foreignClose = await api.browser({chat:b,action:'close-tab',value:firstTab}).then(() => false,() => true);
          const original = await api.browser({chat:a,action:'switch',value:firstTab});
          const inspected = await api.browser({chat:b,action:'inspect',value:'#probe'});
          const scrolled = await api.browser({chat:b,action:'scroll',value:'320'});
          const viewported = await api.browser({chat:b,action:'viewport',value:'390',second:'844'});
          return {next,other,foreignClose,original,inspected,scrolled,viewported};
        },{target,a,b});
        expect(result.next.tabs).toHaveLength(2);
        expect(result.next.text).toContain('scope=chat-a');
        expect(result.other.tabs).toHaveLength(1);
        expect(result.other.text).toContain('no local data');
        expect(result.other.text).not.toContain('scope=chat-a');
        expect(result.foreignClose).toBe(true);
        expect(result.original.tabs).toHaveLength(2);
        expect(result.inspected.lastInspection).toBeDefined();
        expect(result.inspected.lastInspection?.matchingSelectors).toContainEqual({ source: '/probe.css', selector: '#probe', inline: false });
        expect(result.viewported.layout?.viewportWidth).toBe(390);
        await page.reload();
        await page.getByRole('button',{name:'Браузер A',exact:true}).click();
        await page.getByRole('button',{name:'Відкрити браузер чату'}).click();
        const panel = page.getByRole('region',{name:'Браузер чату'});
        await expect(panel.getByRole('img',{name:'Скриншот браузера'})).toBeVisible();
        await expect(panel.getByRole('button',{name:'Друга вкладка A',exact:true})).toBeVisible();
        await page.getByRole('button',{name:'Браузер B',exact:true}).click();
        await expect(panel.getByRole('button',{name:'Сторінка B',exact:true})).toBeVisible();
        await expect(panel.getByRole('button',{name:'Друга вкладка A',exact:true})).toHaveCount(0);
        await panel.getByRole('textbox',{name:'CSS-селектор'}).fill('#probe');
        await panel.getByRole('button',{name:'Натиснути елемент'}).click();
        await expect.poll(async () => (await page.evaluate(chat => window.continuum.browser({chat,action:'report'}),b)).text).toContain('NOVEN-870');
        await panel.getByRole('button',{name:'Дозволити цей сайт агенту'}).click();
        await expect(panel.getByRole('button',{name:'Відкликати ' + target})).toBeVisible();
        await web.close();
        const saved = new Store(resolve(data,'continuum.sqlite'));
        const encrypted = saved.get<string>('browser-tabs:' + saved.profile + ':' + a);
        saved.db.close();
        expect(encrypted).toBeTruthy();
        expect(encrypted).not.toContain(target);
        web = await startWeb(data,resolve('dist/renderer'),0);
        await page.goto(web.url);
        await expect(page.getByRole('button',{name:'Браузер A',exact:true})).toBeVisible();
        const restored = await page.evaluate(chat => window.continuum.browser({chat,action:'report'}),a);
        expect(restored.tabs.map(tab => tab.id)).toEqual(result.original.tabs.map(tab => tab.id));
        expect(restored.tabs.find(tab => tab.active)?.url).toBe(target + '/first');
      } finally {
        await browser.close();
      }
    } finally {
      await web.close();
      fixture.close();
    }
  });

  test('qwen3.5:9b самостійно виконує всі браузерні дії (go, new-tab, switch, viewport, inspect, click, scroll, screenshot)', async () => {
    test.setTimeout(240_000);
    const code = 'PROBE-' + Math.floor(10000 + Math.random() * 90000);
    const fixture = createServer((request,response) => {
      const name = request.url === '/first' ? 'Сторінка A' : 'Сторінка B';
      response.setHeader('Content-Type','text/html; charset=utf-8');
      response.end(`<!doctype html><title>${name}</title><h1>${name}</h1><button id="probe" onclick="document.querySelector('#result').textContent='${request.url === '/first' ? 'OTHER-00000' : code}'">Показати код</button><p id="result"></p><div style="height:900px"></div>`);
    });
    fixture.listen(0,'127.0.0.1');
    await once(fixture,'listening');
    const address = fixture.address();
    if (!address || typeof address === 'string') throw new Error('Немає адреси тестової сторінки.');
    const target = 'http://127.0.0.1:' + address.port;
    const directory = resolve('continuum-test-data');
    mkdirSync(directory,{recursive:true});
    const data = mkdtempSync(resolve(directory,'browser-e2e-live-'));
    const store = new Store(resolve(data,'continuum.sqlite'));
    const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined);
    const chat = runtime.chat('','Браузер LLM');
    store.put('chats',{...chat,browserOrigins:[target]});
    const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
    store.settings({...store.settings(),model:testModel,context:8192,adaptiveMode:'manual',maxIterations:15,maxTaskSeconds:180});
    runtime.shutdown();
    store.db.close();
    const web = await startWeb(data,resolve('dist/renderer'),0);
    try {
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(web.url);
        await page.evaluate(async ({chat,target}) => window.continuum.send({
          chat,attachments:[],text:[
            'У власній браузерній сесії використай browser_tab для відкриття ' + target + '/first.',
            'Створи другу вкладку через new-tab з адресою ' + target + '/second, перемкнись на першу та назад на другу за tabId.',
            'Зміни viewport на 390x844, досліди DOM і computed styles кнопки #probe через inspect.',
            'Натисни #probe (click), прокрути сторінку (scroll) і зроби screenshot. Назви код, що з’явився після натискання.',
          ].join(' '),
        }),{chat:chat.id,target});
        const activity = await page.evaluate(chat => window.continuum.runs(chat),chat.id);
        recordAgentEvidence('Браузерні дії', activity);
        const successful = activity.flatMap(run => run.operations).filter(op => op.tool === 'browser_tab' && op.status === 'completed');
        expect(successful.map(op => op.target)).toEqual(['go','new-tab','switch','switch','viewport','inspect','click','scroll','screenshot']);
        const [first, second] = successful;
        expect(first.browserTabId).toBeTruthy();
        expect(second.browserTabId).toBeTruthy();
        expect(second.browserTabId).not.toBe(first.browserTabId);
        expect(successful[2].browserTabId).toBe(first.browserTabId);
        expect(successful.slice(3).every(op => op.browserTabId === second.browserTabId)).toBe(true);
        const messages = await page.evaluate(chat => window.continuum.messages(chat),chat.id);
        expect(messages.at(-1)?.content).toContain(code);
        expect(activity.at(0)?.status).toBe('completed');
      } finally {
        await browser.close();
      }
    } finally {
      await web.close();
      fixture.close();
    }
  });
});
