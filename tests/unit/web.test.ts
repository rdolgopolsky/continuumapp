import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Store } from '../../src/main/database';
import * as ollama from '../../src/main/ollama';
import { startWeb } from '../../src/main/web-server';
import type { State, StreamEvent, Workspace } from '../../src/contracts';

function directory() {
  const root = resolve('continuum-test-data');
  mkdirSync(root,{recursive:true});
  return mkdtempSync(join(root,'web-'));
}

describe('Локальний вебдоступ',() => {
  it('Блокує неавторизоване API, чужий Origin і повторне використання ключа',async () => {
    const data = directory();
    const server = await startWeb(data,resolve('dist/renderer'),0);
    const call = (route:string,value:unknown,options:Record<string,string> = {}) => fetch(server.origin+'/api/'+route,{
      method:'POST',
      headers:{'Content-Type':'application/json','X-Continuum-Request':'1',Origin:server.origin,...options},
      body:JSON.stringify(value),
    });
    try {
      const key = new URL(server.url).hash.slice(1);
      expect((await call('state',null)).status).toBe(401);
      expect((await call('session',key,{Origin:'http://localhost:9000'})).status).toBe(403);
      const auth = await call('session',key);
      expect(auth.status).toBe(200);
      const header = auth.headers.get('set-cookie') ?? '';
      expect(header).toContain('HttpOnly; SameSite=Strict; Secure');
      const cookie = header.split(';')[0];
      expect((await call('session',key)).status).toBe(403);
      expect((await call('state',null,{Cookie:cookie,Origin:'http://localhost:9000'})).status).toBe(403);
      const state = await call('state',null,{Cookie:cookie});
      expect(state.status).toBe(200);
      expect(await state.json()).toHaveProperty('profile');
      await expect(startWeb(data,resolve('dist/renderer'),0)).rejects.toThrow('уже працює');
      expect((await call('emergency',null,{Cookie:cookie})).status).toBe(200);
      expect(await (await call('state',null,{Cookie:cookie})).json()).toMatchObject({settings:{autonomous:false},next:null});
      const folder = join(data,'project');
      mkdirSync(folder);
      const sampleFile = join(folder,'readme.txt');
      writeFileSync(sampleFile,'hello');
      const [pickedFolder] = await (await call('pick-path',{kind:'folder',paths:[folder]},{Cookie:cookie})).json() as Workspace[];
      const [pickedFile] = await (await call('pick-path',{kind:'files',paths:[sampleFile]},{Cookie:cookie})).json() as Workspace[];
      expect((await call('workspace',{id:pickedFile.id,mode:'full',background:true},{Cookie:cookie})).status).toBe(400);
      expect((await call('add-task','Оновити проєкт',{Cookie:cookie})).status).toBe(200);
      const currentState = await (await call('state',null,{Cookie:cookie})).json() as State;
      const taskId = currentState.tasks[0].id;
      expect((await call('task-grant',{id:taskId,grant:{action:'CONTINUE_TASK',workspace:pickedFolder.id,scope:'folder',files:[]}},{Cookie:cookie})).status).toBe(400);
      expect((await call('workspace',{id:pickedFolder.id,mode:'full',background:true},{Cookie:cookie})).status).toBe(200);
      expect((await call('task-grant',{id:taskId,grant:{action:'CONTINUE_TASK',workspace:pickedFolder.id,scope:'folder',files:[]}},{Cookie:cookie})).status).toBe(200);
      expect((await call('deleted-files',pickedFolder.id,{Cookie:cookie})).status).toBe(200);
    } finally {await server.close();}
  });

  it('Доставляє автономне SEND_MESSAGE через SSE-події state-event і stream-event у вебрежимі',async () => {
    const data = directory();
    const seeded = new Store(join(data,'continuum.sqlite'));
    seeded.settings({...seeded.settings(),autonomous:true,interval:5,quietStart:0,quietEnd:0});
    seeded.set('next:'+seeded.profile,Date.now()+2000);
    seeded.db.close();

    const modelsSpy = vi.spyOn(ollama,'models').mockResolvedValue([{name:'qwen3.5:9b',digest:'fixture'}]);
    const embedSpy = vi.spyOn(ollama,'embeddingAvailable').mockResolvedValue(false);
    const completeSpy = vi.spyOn(ollama,'complete').mockResolvedValue({
      content:JSON.stringify({action:'SEND_MESSAGE',reason:'Перевірка SSE доставки',text:'WEB SSE DELIVERY 901'}),
      calls:[],
      tokens:24,
      promptTokens:140,
      duration:95,
    });

    const server = await startWeb(data,resolve('dist/renderer'),0);
    const abort = new AbortController();
    try {
      const key = new URL(server.url).hash.slice(1);
      const auth = await fetch(server.origin+'/api/session',{
        method:'POST',
        headers:{'Content-Type':'application/json','X-Continuum-Request':'1',Origin:server.origin},
        body:JSON.stringify(key),
      });
      const cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0];
      const sse = await fetch(server.origin+'/api/events',{
        headers:{Cookie:cookie,'Sec-Fetch-Site':'same-origin'},
        signal:abort.signal,
      });
      expect(sse.status).toBe(200);
      const receivedStates: State[] = [];
      const receivedStreams: StreamEvent[] = [];
      const reader = sse.body!.getReader();
      const decoder = new TextDecoder();
      const pump = (async () => {
        let buf = '';
        while (!abort.signal.aborted) {
          const part = await reader.read();
          if (part.done) break;
          buf += decoder.decode(part.value,{stream:true});
          const frames = buf.split('\n\n');
          buf = frames.pop() ?? '';
          for (const frame of frames) {
            const evMatch = frame.match(/^event:\s*(.+)$/mu);
            const dataMatch = frame.match(/^data:\s*(.+)$/mu);
            if (evMatch && dataMatch) {
              if (evMatch[1] === 'state-event') receivedStates.push(JSON.parse(dataMatch[1]) as State);
              if (evMatch[1] === 'stream-event') receivedStreams.push(JSON.parse(dataMatch[1]) as StreamEvent);
            }
          }
        }
      })().catch(() => undefined);

      await expect.poll(() => receivedStreams.some(item => item.message?.content === 'WEB SSE DELIVERY 901'),{timeout:8000}).toBe(true);
      await expect.poll(() => receivedStates.some(st => st.chats.some(c => c.unread === 1 && c.preview?.includes('WEB SSE DELIVERY 901'))),{timeout:8000}).toBe(true);
      const finalState = receivedStates.at(-1)!;
      expect(finalState.autonomyLog[0]).toMatchObject({action:'SEND_MESSAGE',outcome:'Повідомлення доставлено у чат та розділ «Вхідні»',blockedReason:null,tokens:24});
      abort.abort();
      await pump;
    } finally {
      abort.abort();
      await server.close();
      modelsSpy.mockRestore();
      embedSpy.mockRestore();
      completeSpy.mockRestore();
    }
  });
});

