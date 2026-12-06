import { EventEmitter } from 'node:events';
import type { Browser } from 'playwright';
import { expect, it, vi } from 'vitest';
import { BrowserSessionManager } from '../../src/main/browser';
import type { BrowserSnapshot } from '../../src/main/browser-state';
import { browserState } from '../../src/main/browser-state';
import { randomUUID } from 'node:crypto';
import { Store } from '../../src/main/database';

function fakeContext() {
  const context = new EventEmitter();
  const pages: EventEmitter[] = [];
  return Object.assign(context,{
    setDefaultTimeout:vi.fn(),
    route:vi.fn(),
    routeWebSocket:vi.fn(),
    close:vi.fn(async () => {
      for (const page of pages) page.emit('close');
      context.emit('close');
    }),
    newPage:vi.fn(async () => {
      let url = 'about:blank';
      let closed = false;
      const page = Object.assign(new EventEmitter(),{
        goto:async (value:string) => { url = value; },
        url:() => url,
        title:async () => url,
        isClosed:() => closed,
        evaluate:async () => ({viewportWidth:1280,viewportHeight:800,documentWidth:1280,horizontalOverflow:false}),
        close:async () => { closed = true; page.emit('close'); },
        locator:() => ({
          innerText:async () => url,
          evaluate:async () => [],
          ariaSnapshot:async () => '',
        }),
      });
      pages.push(page);
      context.emit('page',page);
      return page;
    }),
  });
}

it('відкриває один браузер із контекстом на чат і відхиляє чужі tabId',async () => {
  const contexts: ReturnType<typeof fakeContext>[] = [];
  const browser = Object.assign(new EventEmitter(),{
    newContext:vi.fn(async () => {
      const context = fakeContext();
      contexts.push(context);
      return context;
    }),
    close:vi.fn(async () => {
      await Promise.all(contexts.map(context => context.close()));
      browser.emit('disconnected');
    }),
  });
  const launch = vi.fn(async () => browser as unknown as Browser);
  const manager = new BrowserSessionManager(launch);

  try {
    expect((await manager.action('a','report')).tabs).toEqual([]);
    expect(launch).not.toHaveBeenCalled();
    const [first,other] = await Promise.all([
      manager.action('a','go','https://example.test/a'),
      manager.action('b','go','https://example.test/b'),
    ]);
    const next = await manager.action('a','new-tab','https://example.test/next');
    const firstTab = first.tabs[0].id;
    expect(launch).toHaveBeenCalledTimes(1);
    expect(contexts).toHaveLength(2);
    expect(next.tabs).toHaveLength(2);
    expect(other.tabs).toHaveLength(1);
    await expect(manager.action('b','close-tab',firstTab)).rejects.toThrow('Вкладка недоступна');
    await expect(manager.action('b','inspect-view',firstTab)).rejects.toThrow('Вкладка цього чату недоступна');
    expect((await manager.action('a','switch',firstTab)).url).toBe('https://example.test/a');
    await manager.action('a','go','https://example.test/task',undefined,{key:'a:task'});
    await manager.closeChat('a');
    expect(manager.hasSession('a')).toBe(false);
    expect(manager.hasSession('a:task')).toBe(false);
    expect(contexts[2].close).toHaveBeenCalledTimes(1);
    expect((await manager.action('a','report')).tabs).toEqual([]);
    expect((await manager.action('b','report')).url).toBe('https://example.test/b');
  } finally {
    await manager.close();
  }
});

it.runIf(process.platform === 'win32')('захищає точні URL вкладок через Windows DPAPI',async () => {
  const store = new Store(':memory:');
  try {
    const state = browserState(store);
    const key = 'profile:chat';
    const tabs = [{id:randomUUID(),url:'https://example.test/private-link?token=fixture#section',active:true}];
    await state.save(key,tabs);
    const encrypted = store.get<string>('browser-tabs:' + key);
    expect(encrypted).toBeTruthy();
    expect(Buffer.from(encrypted ?? '','base64').includes('fixture')).toBe(false);
    expect(await state.load(key)).toEqual(tabs);
    await state.save(key,[]);
    expect(await state.load(key)).toEqual([]);
  } finally {
    store.db.close();
  }
},20_000);

it('відновлює вкладки з тими самими ідентифікаторами та ізолює завдання і дозволи',async () => {
  const snapshots = new Map<string,BrowserSnapshot>();
  const persistence = {
    load:async (key:string) => snapshots.get(key) ?? [],
    save:async (key:string,tabs:BrowserSnapshot) => { snapshots.set(key,tabs); },
  };
  function makeManager() {
    const browser = Object.assign(new EventEmitter(),{
      newContext:async () => fakeContext(),
      close:async () => { browser.emit('disconnected'); },
    });
    return new BrowserSessionManager(async () => browser as unknown as Browser,persistence);
  }
  const manual = {key:'profile:a'};
  const first = makeManager();
  const start = await first.action('a','go','https://example.test/start?key=fixture',undefined,manual);
  const second = await first.action('a','new-tab','https://example.test/second',undefined,manual);
  await first.action('a','switch',start.tabs[0].id,undefined,manual);
  await first.close();
  const restored = makeManager();
  try {
    const report = await restored.action('a','report',undefined,undefined,manual);
    expect(report.tabs.map(tab => tab.id)).toEqual(second.tabs.map(tab => tab.id));
    expect(report.tabs.find(tab => tab.active)?.id).toBe(start.tabs[0].id);
    expect(snapshots.get(manual.key)?.[0].url).toContain('?key=fixture');
    let granted = true;
    const canRequest = (url:URL) => granted && url.origin === 'https://example.test';
    const taskA = {key:manual.key + ':A',canRequest};
    const taskB = {key:manual.key + ':B',canRequest};
    const a = await restored.action('a','go','https://example.test/task-a',undefined,taskA);
    await restored.action('a','go','https://example.test/task-b',undefined,taskB);
    await expect(restored.action('a','close-tab',a.tabs[0].id,undefined,taskB)).rejects.toThrow('Вкладка недоступна');
    await expect(restored.action('a','go','https://other.test/',undefined,taskB)).rejects.toThrow('Адреса поза дозволеними сайтами');
    expect((await restored.action('a','report',undefined,undefined,manual)).tabs).toHaveLength(2);
    granted = false;
    await expect(restored.action('a','report',undefined,undefined,taskA)).rejects.toThrow('Доступ до сайту відкликано');
  } finally {
    await restored.close();
  }
});
