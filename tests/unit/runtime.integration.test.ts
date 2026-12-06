import { recordTestEvidence } from '../test-evidence';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Store } from '../../src/main/database';
import { Runtime } from '../../src/main/runtime';
import { addMemory, retrieve } from '../../src/main/memory';
import { embeddingAvailable, embeddings, models } from '../../src/main/ollama';
import { pickWorkspace } from '../../src/main/workspaces';
import type { StreamEvent } from '../../src/contracts';

describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Інтеграція з реальною Ollama',() => {
  it('Пам’ять переживає перезапуск і використовується в потоковій відповіді',async () => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent,{recursive:true});
    const data = join(mkdtempSync(join(parent,'runtime-')),'test.sqlite');
    const previous = new Store(data);
    addMemory(previous,'Семантична','Код експерименту Астерія: LANTERN789.','Користувач');
    previous.db.close();
    const store = new Store(data);
    const seen: StreamEvent[] = [];
    const runtime = new Runtime(store,event => seen.push(event),()=>undefined,()=>undefined);
    const chat = runtime.chat();
    await runtime.send(chat.id,'Який код експерименту Астерія? Напиши лише код.',[]);
    expect(runtime.messages(chat.id).at(-1)?.content).toContain('LANTERN789');
    expect(seen.filter(item => item.content).length).toBeGreaterThan(1);
    store.db.close();
  },90000);

  it('Знаходить пам’ять за змістом через EmbeddingGemma',async () => {
    const store = new Store(':memory:');
    addMemory(store,'Семантична','A domestic cat naps on the sofa.','Користувач');
    addMemory(store,'Семантична','A submarine examines deep sea geology.','Користувач');
    const query = 'household feline asleep';
    const available = await embeddingAvailable('embeddinggemma');
    recordTestEvidence({ label: 'EmbeddingGemma', available, port: process.env.CONTINUUM_EMBED_SERVER === '1' ? 11735 : 11434 });
    expect(available, 'EmbeddingGemma встановлена на вибраному endpoint').toBe(true);
    const vectors = await embeddings('embeddinggemma',[query]);
    expect(vectors[0].length).toBe(768);
    expect(store.lexical(query)).toEqual([]);
    const hits = await retrieve(store,query,'',AbortSignal.timeout(30000));
    recordTestEvidence({ label: 'Семантичний пошук', dimensions: vectors[0]?.length, rankedHits: hits.length });
    expect(hits[0]?.text).toContain('domestic cat');
    store.db.close();
  },65000);

  it('Модель викликає дозволений інструмент читання',async () => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent,{recursive:true});
    const root = mkdtempSync(join(parent,'tool-'));
    writeFileSync(join(root,'reference.txt'),'The current project reference is POCKET-7935.');
    const store = new Store(':memory:');
    const space = store.put('workspaces',pickWorkspace(root));
    const runtime = new Runtime(store,()=>undefined,()=>undefined,()=>undefined);
    const chat = runtime.chat(space.id);
    await runtime.send(chat.id,'Use workspace_read to read reference.txt and return the exact current project reference from the file.',[]);
    expect(runtime.messages(chat.id).at(-1)?.content).toContain('POCKET-7935');
    expect(store.journal().some(row => row.kind === 'tool.ok')).toBe(true);
  },90000);

  it('Scheduler викликає модель без повідомлення і доставляє контрольоване SEND_MESSAGE',async () => {
    const store = new Store(':memory:');
    const current = store.settings();
    store.settings({...current,autonomous:true,interval:1,quietStart:0,quietEnd:0,temperature:0});
    store.put('tasks',{id:'integration-test',title:'Контрольований тест доставки. Користувач явно просить обрати зараз SEND_MESSAGE з точним текстом CONTINUUM DELIVERY 636. Доставити одноразово.',status:'open',created:Date.now()});
    store.set('next:'+store.profile,Date.now()+1000);
    const notices:string[] = [];
    const runtime = new Runtime(store,()=>undefined,()=>undefined,text => notices.push(text));
    try {
      expect((await models()).some(model => model.name === current.model)).toBe(true);
      runtime.schedule();
      await expect.poll(() => notices[0],{timeout:65000,interval:400}).toBe('CONTINUUM DELIVERY 636');
      expect(store.list('chats')[0].unread).toBe(1);
      expect(store.list('messages')[0].content).toBe('CONTINUUM DELIVERY 636');
      expect(store.journal().some(row => row.kind === 'cycle.start')).toBe(true);
    } finally {runtime.shutdown();await runtime.idle();}
  },85000);
});


