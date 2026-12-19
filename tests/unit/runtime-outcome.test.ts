import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { StreamEvent } from '../../src/contracts';
import { Store } from '../../src/main/database';
import * as ollama from '../../src/main/ollama';
import * as resources from '../../src/main/resources';
import { Runtime } from '../../src/main/runtime';
import { pickWorkspace } from '../../src/main/workspaces';

const cleanup: Array<() => Promise<void>> = [];
const fact = 'Радо, саме ти ведеш цю експедицію.';
const quote = 'На стіні висіла карта.';
const invented = 'Експедицію очолює Мирон.';
const question = 'Хто очолює експедицію в цій історії?';
const unfinished = 'Учасники вирушили до бере';
const finish = 'га на світанку.';
const prompt = 'Розкажи коротку історію про експедицію.';
const read = { function: { name: 'workspace_read', arguments: { path: 'STORY_EN.md' } } };
type Step = { text: string; reason?: 'stop' | 'length'; read?: boolean };
type Input = { messages: ollama.ChatInput[]; options: { num_ctx: number } };

afterEach(async () => {
  try {
    for (const close of cleanup.splice(0)) await close();
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    ollama.clearModelCapabilitiesCache();
  }
});

function fixture(answer: (input: string, index: number) => Step) {
  const base = resolve('continuum-test-data');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'outcome-'));
  const store = new Store(join(dir, 'fixture.sqlite'));
  store.settings({ ...store.settings(), adaptiveMode: 'manual', context: 4096, tokens: 512, autonomous: false });
  const space = store.put('workspaces', pickWorkspace(dir));
  const events: StreamEvent[] = [];
  const inputs: Input[] = [];
  const unexpected: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url !== ollama.base + '/api/chat') {
      unexpected.push(String(url));
      throw new Error('Сторонній запит у фікстурі');
    }
    const request: Input = JSON.parse(String(init.body));
    const step = answer(request.messages.map(m => m.content).join('\n'), inputs.length);
    inputs.push(request);
    const message = step.read ? { content: '', tool_calls: [read] } : { content: step.text };
    return new Response(JSON.stringify({ message, done: false }) + '\n' +
      JSON.stringify({ done: true, done_reason: step.reason ?? 'stop', eval_count: 12, prompt_eval_count: 120 }));
  });
  vi.spyOn(resources, 'localResources').mockReturnValue({ cpu: 0, ram: 0, ramTotal: 32 * 1024 ** 3 });
  vi.spyOn(resources, 'inspectResourceSnapshot').mockRejectedValue(new Error('Ізольована фікстура'));
  vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: ['tools'] }]);
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
  vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
    name: store.settings().model, capabilities: ['completion', 'tools'], toolsSupported: true,
    thinkingSupported: false, contextLength: 4096, parameterSize: '9B', quantization: 'Q4_K_M', family: 'qwen3',
  });
  const runtime = new Runtime(store, event => events.push(event), () => undefined, vi.fn());
  cleanup.push(async () => {
    runtime.shutdown();
    await runtime.idle();
    store.db.close();
  });
  const chat = runtime.chat(space.id);
  const send = (text: string) => runtime.send(chat.id, text, []);
  const run = () => runtime.runs(chat.id).at(-1)!;
  const visible = () => events.map(event => event.content ?? (event.message?.role === 'assistant' ? event.message.content : '')).join('');
  const message = () => store.list('messages').find(m => m.role === 'assistant' && m.runId === run().id);
  const delivered = async (lines = 720) => {
    const pad = 'Вітер шумів над рікою.\n'.repeat(lines);
    const story = [quote, pad, fact, pad].join('\n');
    writeFileSync(join(dir, 'STORY_EN.md'), story);
    await send('Покажи вміст STORY_EN.md дослівно');
    expect(run().sourceDelivery?.status).toBe('verified');
    expect(message()?.content).toBe(story);
    expect(inputs).toHaveLength(0);
    events.length = 0;
  };
  const checkInput = () => {
    expect(unexpected).toEqual([]);
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every(input => input.options.num_ctx > 0 && input.options.num_ctx <= 4096)).toBe(true);
    expect(store.journal().some(item => item.kind === 'context.budget' && JSON.parse(item.body).runId === run().id)).toBe(true);
  };
  const success = (content: string) => {
    checkInput();
    expect(run()).toMatchObject({ status: 'completed', stopReason: 'completed' });
    expect(message()).toMatchObject({ content, partial: false, stopReason: 'completed' });
    expect(events.some(event => event.message?.id === message()?.id && event.message?.content === content)).toBe(true);
  };
  const diagnostic = () => {
    const current = run();
    const stored = message();
    return JSON.stringify({
      calls: inputs.length,
      operations: current.operations.map(op => [op.tool, op.status]),
      storyFactInRequest: inputs.map(input => input.messages.some(m => m.content.includes(fact))),
      doneReason: current.adaptive?.doneReason,
      stopReason: current.stopReason,
      status: current.status,
      partial: stored?.partial ?? null,
      visible: Boolean(visible().trim()),
      saved: Boolean(stored?.content.trim()),
      inventedVisible: visible().includes(invented),
      inventedSaved: stored?.content.includes(invented) ?? false,
    });
  };
  const blocked = () => {
    checkInput();
    expect.soft(run().status, diagnostic()).not.toBe('completed');
    expect.soft(run().stopReason).not.toBe('completed');
    expect.soft(message()?.stopReason).not.toBe('completed');
    expect.soft(Boolean(message()?.content.trim() || events.some(event => event.error))).toBe(true);
  };
  return { dir, store, chat, space, runtime, delivered, inputs, send, run, visible, message, success, blocked, checkInput, diagnostic };
}

it('Після показу документа вигадка без запиту читання не потрапляє до чату', async () => {
  const f = fixture(() => ({ text: invented }));
  await f.delivered();
  await f.send(question);
  f.blocked();
  expect.soft(f.visible()).not.toContain(invented);
  expect.soft(f.message()?.content ?? '').not.toContain(invented);
});

it('Справжня цитата про карту не підтверджує вигадане ім’я керівника', async () => {
  const f = fixture((_input, i) => i === 0 ? { text: '', read: true } : { text: invented + ' «' + quote + '»' });
  await f.delivered(2);
  await f.send(question);
  expect(f.inputs.some(input => input.messages.some(m => m.role === 'tool' && m.content.includes(quote) && m.content.includes(fact)))).toBe(true);
  f.blocked();
  expect.soft(f.visible()).not.toContain(invented);
  expect.soft(f.message()?.content ?? '').not.toContain(invented);
});

it('Ядро передає доказ із середини документа навіть без ініціативи моделі', async () => {
  const correct = 'Рада. «' + fact + '»';
  const f = fixture(input => ({ text: input.includes(fact) ? correct : 'Не бачу потрібного уривка.' }));
  await f.delivered();
  await f.send(question);
  f.checkInput();
  expect.soft(f.inputs.some(input => input.messages.some(m => m.content.includes(fact))), f.diagnostic()).toBe(true);
  expect.soft(f.message()?.content).toContain('Рада');
  expect(f.run().status).toBe('completed');
  expect(f.visible()).toContain('Рада');
});

it('Порожня генерація без виконаних дій не закриває доручення', async () => {
  const f = fixture(() => ({ text: '' }));
  await f.send(prompt);
  f.blocked();
});

function afterRead(reason: 'stop' | 'length') {
  const f = fixture((_input, i) => i === 0 ? { text: '', read: true } :
    { text: reason === 'stop' ? unfinished + finish : unfinished, reason });
  writeFileSync(join(f.dir, 'STORY_EN.md'), unfinished + finish);
  return f;
}

const analyze = 'Перекажи коротко історію з STORY_EN.md своїми словами.';

it('Ліміт генерації після успішного читання залишає відповідь частковою', async () => {
  const f = afterRead('length');
  await f.send(analyze);
  expect(f.run().operations.some(op => op.tool === 'workspace_read' && op.status === 'completed')).toBe(true);
  expect(f.inputs.at(-1)?.messages.some(m => m.role === 'tool' && m.content.includes(unfinished + finish))).toBe(true);
  expect(f.run().adaptive?.doneReason).toBe('length');
  f.blocked();
  expect.soft(f.message()?.partial).toBe(true);
  expect.soft(f.message()?.content).toContain(unfinished);
});

function continuation(reason: 'stop' | 'length') {
  const f = fixture(() => ({ text: finish, reason }));
  f.store.put('messages', { id: 'request', role: 'user', chat: f.chat.id, content: prompt, created: Date.now() - 10 });
  f.store.put('messages', { id: 'draft', role: 'assistant', chat: f.chat.id, content: unfinished,
    created: Date.now() - 5, partial: true, stopReason: 'partial', status: 'sent' });
  return f;
}

it('Повторний ліміт під час ручного продовження не означає завершення', async () => {
  const f = continuation('length');
  await f.runtime.continueMessage(f.chat.id, 'draft');
  expect(f.run().adaptive?.doneReason).toBe('length');
  f.blocked();
  expect.soft(f.message()).toMatchObject({ id: 'draft', partial: true });
});

it('Контроль розмови без джерел зберігає завершену творчу відповідь', async () => {
  const f = fixture(() => ({ text: unfinished + finish }));
  await f.send(prompt);
  f.success(unfinished + finish);
});

it('Контроль читання з повною відповіддю зберігає успіх', async () => {
  const f = afterRead('stop');
  await f.send(analyze);
  expect(f.inputs.at(-1)?.messages.some(m => m.role === 'tool' && m.content.includes(unfinished + finish))).toBe(true);
  f.success(unfinished + finish);
});

it('Контроль успішного продовження зберігає одне повідомлення без повтору', async () => {
  const f = continuation('stop');
  await f.runtime.continueMessage(f.chat.id, 'draft');
  f.success(unfinished + finish);
  expect(f.store.list('messages').filter(m => m.role === 'assistant').map(m => m.id)).toEqual(['draft']);
});

it('Відкликання доступу під час відповіді приховує чернетку й блокує доставку', async () => {
  const f = fixture(() => {
    f.store.put('workspaces', { ...f.space, mode: 'chat' });
    return { text: fact };
  });
  await f.delivered();
  await f.send(question);
  expect(f.inputs).toHaveLength(1);
  expect(f.run().status).toBe('failed');
  expect(f.visible()).not.toContain(fact);
  expect(f.message()?.content).not.toContain(fact);
});

it('Зміна ревізії під час аналізу блокує публікацію старої цитати', async () => {
  const f = fixture(() => {
    writeFileSync(join(f.dir, 'STORY_EN.md'), 'Інша редакція.');
    return { text: fact };
  });
  await f.delivered();
  await f.send(question);
  expect(f.inputs).toHaveLength(1);
  expect(f.run().status).toBe('failed');
  expect(f.visible()).not.toContain(fact);
  expect(f.message()?.partial).toBe(true);
});

it('Другий документ змінює джерело та не передає фрагменти першого', async () => {
  const f = fixture(() => ({ text: 'Delta7' }));
  await f.delivered();
  writeFileSync(join(f.dir, 'second.log'), 'Код події Delta7');
  await f.send('Покажи second.log');
  await f.send('Який код події?');
  f.success('Delta7');
  expect(JSON.stringify(f.inputs)).not.toContain(fact);
  expect(f.run().outcome?.sources?.[0].ranges).toEqual([[0, 'Код події Delta7'.length]]);
  const log = f.store.journal().find(item => item.kind === 'run.outcome' && JSON.parse(item.body).runId === f.run().id);
  expect(JSON.parse(log!.body)).toMatchObject({ status: 'completed', verified: true, messageId: f.message()?.id });
});

it('Старий запит із відкликаним доступом не повертає джерело через історію', async () => {
  const f = fixture(() => ({ text: fact }));
  await f.delivered();
  f.store.put('workspaces', { ...f.space, mode: 'chat' });
  await f.send(question);
  expect(f.run().status).toBe('failed');
  expect(f.inputs).toHaveLength(0);
  expect(f.visible()).not.toContain(fact);
});

it('Порівняння двох джерел вимагає різних підтверджених уривків', async () => {
  const first = { id: 1, answer: 'Lumen' };
  const second = { id: 2, answer: 'Orion' };
  const f = fixture((_input, i) => ({ text: JSON.stringify({ answers: [first, i ? first : second] }) }));
  writeFileSync(join(f.dir, 'left.md'), 'Код запису Lumen');
  writeFileSync(join(f.dir, 'right.md'), 'Код запису Orion');
  const request = 'Порівняй код запису в left.md та right.md';
  await f.send(request);
  expect(f.run().outcome?.sources).toHaveLength(2);
  expect(f.run().status).toBe('completed');
  expect(f.message()?.content).toContain('Lumen');
  expect(f.message()?.content).toContain('Orion');
  await f.send(request);
  f.blocked();
});

it('Недійсний номер уривка не підтверджує навіть наявну в матеріалі цитату', async () => {
  const f = fixture(() => ({ text: JSON.stringify({ id: 999, answer: fact }) }));
  await f.delivered();
  await f.send(question);
  f.blocked();
  expect(f.visible()).not.toContain(fact);
});
