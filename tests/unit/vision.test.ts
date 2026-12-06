import { expect, it, vi } from 'vitest';
import { Store } from '../../src/main/database';
import { ChatLifecycle } from '../../src/main/chat-lifecycle';
import { clearModelCapabilitiesCache } from '../../src/main/ollama';
import { Runtime } from '../../src/main/runtime';
import { BrowserSessionManager } from '../../src/main/browser';
import { pickWorkspace } from '../../src/main/workspaces';
import { mkdtempSync,mkdirSync,readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCheckpoint } from '../../src/main/plan-engine';

it('передає зображення моделі, якщо підтримку vision підтверджує лише /api/show', async () => {
  const model = 'vision-probe:latest';
  const image = Buffer.from('image payload').toString('base64');
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    switch (new URL(String(input)).pathname) {
      case '/api/tags':
        return Response.json({ models: [{ name: model, digest: 'vision-probe' }] });
      case '/api/show':
        return Response.json({ capabilities: ['completion', 'vision'] });
      case '/api/ps':
        return Response.json({ models: [] });
      case '/api/chat':
        return new Response(JSON.stringify({ message: { content: 'Red' }, done: true }) + '\n');
      default:
        return new Response(null, { status: 404 });
    }
  });
  const store = new Store(':memory:');
  const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
  try {
    store.settings({ ...store.settings(), model });
    const chat = runtime.chat();
    await runtime.send(chat.id, 'Describe the attached image.', [image]);
    const request = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/chat'))?.[1];
    const payload = JSON.parse(String(request?.body)) as { messages: Array<{ images?: string[] }> };
    expect(payload.messages).toContainEqual(expect.objectContaining({ images: [image] }));
    expect(runtime.messages(chat.id).at(-1)?.content).toBe('Red');
    await runtime.send(chat.id, 'What did you see in the previous image?', []);
    const followUp = fetchMock.mock.calls.findLast(([url]) => String(url).endsWith('/api/chat'))?.[1];
    const followUpPayload = JSON.parse(String(followUp?.body)) as { messages: Array<{ images?: string[] }> };
    expect(followUpPayload.messages).toContainEqual(expect.objectContaining({ images: [image] }));
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    fetchMock.mockRestore();
    clearModelCapabilitiesCache();
  }
});

async function resumeWithVision(temporary: boolean) {
  const root = resolve('continuum-test-data');
  mkdirSync(root,{recursive:true});
  const path = resolve(mkdtempSync(resolve(root,'vision-storage-')),'continuum.sqlite');
  const store = new Store(path);
  const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined);
  const chat = runtime.chat('', undefined, false, temporary);
  const other = runtime.chat();
  const space = store.put('workspaces',{...pickWorkspace(resolve(path,'..')),mode:'full'});
  store.put('chats',{...chat,workspace:space.id});
  store.settings({...store.settings(),model:'vision-resume:latest',adaptiveMode:'manual',context:8192});
  const binary = Buffer.from('persistent fixture').toString('base64');
  const refs = store.transaction(() => store.attachImages(chat.id,[binary,binary]));
  expect(refs[0].attachmentId).not.toBe(refs[1].attachmentId);
  expect(refs[0].artifactId).toBe(refs[1].artifactId);
  store.put('messages',{id:'persisted',chat:chat.id,role:'user',content:'Вкладення',created:1,attachments:refs});
  store.put('messages',{id:'legacy',chat:chat.id,role:'user',content:'Старе вкладення',created:2,images:[binary]});
  const plan = {
    id:'vision-plan',chatId:chat.id,messageId:'persisted',runId:'run',workspaceId:space.id,
    originalPrompt:'Перевір зображення',requirements:[],acceptanceCriteria:[],status:'paused' as const,
    stages:['first','second'].map((id,index) => ({
      id,index,title:'Етап ' + id,objective:'Оглянути вкладення та каталог',dependsOn:index ? ['first'] : [],
      acceptanceCriteria:[],status:'pending' as const,attempts:0,maxAttempts:2,verified:false,modifiedFiles:[],errors:[],decisions:[],
    })),checkpoints:[],decisions:[],modifiedFiles:[],irreversibleActions:[],
    imageAttachments:refs,
    metrics:{startedAt:1,elapsedMs:0,promptTokens:0,outputTokens:0,totalTokens:0,modelCalls:0,toolCalls:0,compactions:0,retries:0,lastContextWindow:4096,lastPromptTokens:0},
    budgets:{maxTaskSeconds:90,maxTaskTokens:20000,maxToolCalls:8,maxStageRetries:1,maxModelCalls:10},updatedAt:1,
  };
  const checkpoint = createCheckpoint(space,plan,'first','pause','Продовжити з вкладенням');
  store.put('plans',{...plan,imageAttachments:undefined,checkpoints:[checkpoint]});
  store.db.close();

  const reopened = new Store(path);
  const resumed = new Runtime(reopened,() => undefined,() => undefined,() => undefined);
  const requests: Array<{messages:Array<{role:string;images?:string[]}>;format?:object}> = [];
  const fetchMock = vi.spyOn(globalThis,'fetch').mockImplementation(async (input,init) => {
    switch (new URL(String(input)).pathname) {
      case '/api/tags':
        return Response.json({models:[{name:'vision-resume:latest',digest:'vision-resume'}]});
      case '/api/show':
        return Response.json({capabilities:['completion','tools','vision']});
      case '/api/ps':
        return Response.json({models:[]});
      case '/api/chat': {
        const body = JSON.parse(String(init?.body)) as typeof requests[number];
        requests.push(body);
        const message = body.format
          ? {content:JSON.stringify({passed:true,summary:'План перевірено',missingRequirements:[]})}
          : body.messages.some(item => item.role === 'tool') ? {content:'Огляд виконано'}
          : {content:'',tool_calls:[{function:{name:'workspace_list',arguments:{path:''}}}]};
        return new Response(JSON.stringify({message,done:true}) + '\n');
      }
      default:
        return new Response(null,{status:404});
    }
  });
  try {
    expect(reopened.item('messages','persisted').images).toBeUndefined();
    const images = resumed.messages(chat.id);
    expect(images.map(message => message.images)).toEqual([[binary,binary],[binary]]);
    const saved = reopened.item('plans',plan.id).checkpoints[0].imageAttachments ?? [];
    expect(reopened.attachedImages(chat.id,saved)).toEqual([binary,binary]);
    expect(() => reopened.attachedImages(other.id,saved)).toThrow('Графічне вкладення недоступне');
    const lifecycle = new ChatLifecycle(reopened);
    lifecycle.update({ chat: chat.id, archived: true });
    expect(() => resumed.resumePlan(plan.id)).toThrow('архіву');
    expect(reopened.item('plans', plan.id).checkpoints).toHaveLength(1);
    expect(requests).toHaveLength(0);
    lifecycle.update({ chat: chat.id, archived: false });
    await resumed.resumePlan(plan.id);
    expect(reopened.item('plans',plan.id).status).toBe('completed');
    expect(Boolean(reopened.item('chats', chat.id).temporary)).toBe(temporary);
    expect(reopened.list('memory')).toEqual([]);
    expect(requests.length).toBeGreaterThanOrEqual(5);
    expect(requests.every(request => request.messages.some(message => message.images?.length === 2))).toBe(true);
    reopened.profile = 'another-profile';
    expect(() => reopened.attachedImages(chat.id,saved)).toThrow('Графічне вкладення недоступне');
  } finally {
    resumed.shutdown();
    await resumed.idle();
    reopened.db.close();
    fetchMock.mockRestore();
    clearModelCapabilitiesCache();
  }
}

it('відновлює зображення з SQLite і передає їх обом етапам відновленого плану', () => resumeWithVision(false));
it('відновлює контрольну точку і Vision в обох етапах тимчасового чату без запису пам’яті', () => resumeWithVision(true));

it('передає скриншот із браузерного інструмента агенту окремим мультимодальним повідомленням', async () => {
  const model = 'vision-browser-probe:latest';
  const screenshot = Buffer.from('browser screenshot payload').toString('base64');
  const requests: Array<{messages:Array<{role:string; content:string; images?:string[]}>}> = [];
  const fetchMock = vi.spyOn(globalThis,'fetch').mockImplementation(async (input, init) => {
    switch (new URL(String(input)).pathname) {
      case '/api/tags':
        return Response.json({models:[{name:model,digest:'vision-browser-probe',capabilities:['completion','tools','vision']}]});
      case '/api/show':
        return Response.json({capabilities:['completion','tools','vision']});
      case '/api/ps':
        return Response.json({models:[]});
      case '/api/chat': {
        requests.push(JSON.parse(String(init?.body)) as typeof requests[number]);
        const message = requests.length === 1
          ? {content:'',tool_calls:[{function:{name:'browser_inspect',arguments:{currentTab:true}}}]}
          : {content:'Red'};
        return new Response(JSON.stringify({message,done:true}) + '\n');
      }
      default:
        return new Response(null,{status:404});
    }
  });
  const manager = new BrowserSessionManager();
  const action = vi.spyOn(manager,'action').mockResolvedValue({url:'https://example.test/',title:'Тест',text:'Текст сторінки',dom:'',accessibility:'',console:[],network:[],tabs:[],screenshot});
  const store = new Store(':memory:');
  const space = store.put('workspaces',pickWorkspace(process.cwd()));
  const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined,undefined,undefined,undefined,undefined,undefined,undefined,manager);
  try {
    store.settings({...store.settings(),model});
    const chat = runtime.chat(space.id);
    store.put('chats',{...chat,browserOrigins:['https://example.test']});
    await runtime.send(chat.id,'Оглянь активну вкладку.',[]);
    expect(action).toHaveBeenCalledWith(chat.id,'inspect-view',undefined,'image',expect.objectContaining({key:store.profile + ':' + chat.id}));
    expect(requests[1]?.messages).toContainEqual(expect.objectContaining({role:'user',images:[screenshot]}));
    const tools = requests[1]?.messages.filter(message => message.role === 'tool');
    expect(tools?.[0]?.content).toContain('Текст сторінки');
    expect(tools?.[0]?.content).not.toContain(screenshot);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    fetchMock.mockRestore();
    clearModelCapabilitiesCache();
  }
});

it('агент отримує доступ до сайту без простору лише після надання дозволу чату',async () => {
  const model = 'browser-scope-test:latest';
  const requests: Array<{tools?:Array<{function:{name:string}}>}> = [];
  const fetchMock = vi.spyOn(globalThis,'fetch').mockImplementation(async (input,init) => {
    switch (new URL(String(input)).pathname) {
      case '/api/tags':
        return Response.json({models:[{name:model,digest:model,capabilities:['completion','tools']}]});
      case '/api/show':
        return Response.json({capabilities:['completion','tools']});
      case '/api/ps':
        return Response.json({models:[]});
      case '/api/chat': {
        requests.push(JSON.parse(String(init?.body)) as typeof requests[number]);
        const message = requests.length === 2
          ? {content:'',tool_calls:[{function:{name:'browser_tab',arguments:{action:'go',value:'https://example.test/'}}}]}
          : {content:'Відповідь'};
        return new Response(JSON.stringify({message,done:true}) + '\n');
      }
      default:
        return new Response(null,{status:404});
    }
  });
  const manager = new BrowserSessionManager();
  const action = vi.spyOn(manager,'action').mockResolvedValue({url:'https://example.test/',title:'Дозволений сайт',text:'',dom:'',accessibility:'',console:[],network:[],tabs:[]});
  const store = new Store(':memory:');
  const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined,undefined,undefined,undefined,undefined,undefined,undefined,manager);
  try {
    store.settings({...store.settings(),model});
    const chat = runtime.chat();
    await runtime.send(chat.id,'Розкажи про цей сайт.',[]);
    expect(requests[0].tools).toBeUndefined();
    expect(action).not.toHaveBeenCalled();
    store.put('chats',{...store.item('chats',chat.id),browserOrigins:['https://example.test']});
    await runtime.send(chat.id,'Відкрий дозволений сайт.',[]);
    expect(requests[1].tools?.map(tool => tool.function.name)).toEqual(['browser_tab']);
    const scope = action.mock.calls[0]?.[4];
    expect(scope?.key).toContain(chat.id);
    expect(scope?.canRequest?.(new URL('https://example.test/'))).toBe(true);
    expect(scope?.canRequest?.(new URL('https://outside.test/'))).toBe(false);
    store.put('chats',{...store.item('chats',chat.id),browserOrigins:[]});
    expect(scope?.canRequest?.(new URL('https://example.test/'))).toBe(false);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    fetchMock.mockRestore();
    clearModelCapabilitiesCache();
  }
});

it.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('qwen3.5:9b отримує справжній PNG із графічного сховища після перезапуску',async () => {
  const root = resolve('continuum-test-data');
  mkdirSync(root,{recursive:true});
  const path = resolve(mkdtempSync(resolve(root,'vision-ollama-')),'continuum.sqlite');
  const initial = new Store(path);
  const seeded = new Runtime(initial,() => undefined,() => undefined,() => undefined);
  const chat = seeded.chat();
  const png = readFileSync(resolve('tests/fixtures/vision-red.png')).toString('base64');
  const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';
  initial.settings({...initial.settings(),model:testModel,thinkingMode:'off',temperature:0,context:6144});
  initial.transaction(() => {
    const attachments = initial.attachImages(chat.id,[png]);
    initial.put('messages',{id:'visual-fixture',chat:chat.id,role:'user',content:'Image fixture',created:1,attachments});
  });
  seeded.shutdown();
  initial.db.close();
  const store = new Store(path);
  const runtime = new Runtime(store,() => undefined,() => undefined,() => undefined);
  const originalFetch = globalThis.fetch;
  const reported: boolean[] = [];
  const spy = vi.spyOn(globalThis,'fetch').mockImplementation((url,init) => {
    if (String(url).endsWith('/api/chat') && typeof init?.body === 'string') {
      const body = JSON.parse(init.body) as {messages:Array<{images?:string[]}>};
      reported.push(body.messages.some(message => message.images?.includes(png)));
    }
    return originalFetch(url,init);
  });
  try {
    await runtime.send(chat.id,'Identify the dominant color in the earlier attached image. Answer in one English word.',[]);
    expect(reported).toContain(true);
    expect(runtime.messages(chat.id).at(-1)?.content).toMatch(/\bred\b/iu);
  } finally {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
    spy.mockRestore();
  }
},90_000);
