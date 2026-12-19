import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { ActivityEvent, ExecutionPlan, StreamEvent } from '../../src/contracts';
import { ContextBudgetManager, fitSource, sourceFragment, trimStructured } from '../../src/main/context-budget';
import { Store } from '../../src/main/database';
import * as ollama from '../../src/main/ollama';
import * as resources from '../../src/main/resources';
import { requestsSourceCopy, Runtime } from '../../src/main/runtime';
import { fileHash, pickWorkspace, readRange, readText } from '../../src/main/workspaces';

const root = () => {
  const base = resolve('continuum-test-data');
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, 'c1-'));
};

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
  vi.restoreAllMocks();
  ollama.clearModelCapabilitiesCache();
});

function setup(activity?: (event: ActivityEvent) => void) {
  const dir = root();
  const store = new Store(join(dir, 'test.sqlite'));
  const space = store.put('workspaces', { ...pickWorkspace(dir), background: 1 });
  const events: StreamEvent[] = [];
  const notify = vi.fn();
  const runtime = new Runtime(store, event => events.push(event), () => undefined, notify, undefined, activity);
  const chat = runtime.chat(space.id);
  vi.spyOn(resources, 'localResources').mockReturnValue({ cpu: 0, ram: 0, ramTotal: 32 * 1024 ** 3 });
  vi.spyOn(resources, 'inspectResourceSnapshot').mockRejectedValue(new Error('Локальна фікстура'));
  vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: ['tools'] }]);
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
  vi.spyOn(ollama, 'inspectModelCapabilities').mockResolvedValue({
    name: store.settings().model, capabilities: ['completion', 'tools'], toolsSupported: true,
    thinkingSupported: false, contextLength: 16384, parameterSize: '9B', quantization: 'Q4_K_M', family: 'qwen3',
  });
  const generate = vi.spyOn(ollama, 'complete').mockRejectedValue(new Error('Неочікуваний виклик'));
  const close = async () => {
    runtime.shutdown();
    await runtime.idle();
    if (store.db.isOpen) store.db.close();
  };
  cleanup.push(close);
  const user = (content: string) => store.put('messages', { id: randomUUID(), chat: chat.id, content, role: 'user', created: Date.now() });
  const cycle = async () => {
    store.settings({ ...store.settings(), autonomous: true, quietStart: 0, quietEnd: 0 });
    await runtime['tick']();
    return JSON.parse(store.journal().find(item => item.kind === 'cycle.report')!.body);
  };
  const path = join(dir, 'STORY_EN.md');
  return { dir, store, runtime, chat, path, events, notify, generate, close, cycle, user, space };
}

const reply = (content: string): ollama.CompletionResult => ({ content, calls: [], tokens: 12, promptTokens: 120, duration: 100, doneReason: 'stop' });
const send = (chatId: string) => reply(JSON.stringify({ action: 'SEND_MESSAGE', chatId, reason: 'Підсумок', text: 'Заплануйте перевірку матеріалів у п’ятницю.' }));

it('Межі 5999, 6000, 6001 та розрив UTF-16 і CRLF не приховують залишок', () => {
  for (const n of [5999, 6000, 6001]) {
    const text = 'я'.repeat(n);
    const part = fitSource(sourceFragment('a', fileHash(text), text, n, 1), 8000, 6000);
    expect(part).toMatchObject({ end: Math.min(n, 6000), total: n, complete: n <= 6000, unread: n > 6000 });
    expect(part.text).toBe(text.slice(0, part.end));
  }
  for (const suffix of ['😀', '\r\n']) {
    const text = 'a'.repeat(5999) + suffix;
    expect(fitSource(sourceFragment('a', fileHash(text), text, text.length, 2), 8000, 6000).end).toBe(5999);
  }
});

it('Діапазон 400 із 401 та ліміти 128 і 256 КіБ враховують байти UTF-8', () => {
  const file = join(root(), 'data.txt');
  const raw = Array.from({ length: 401 }, () => '😀ї').join('\r\n');
  writeFileSync(file, raw);
  const a = readRange(file, 1, 401);
  const b = readRange(file, 401, 401);
  expect(a.endLine).toBe(400);
  expect(a.fragment + b.fragment).toBe(raw);
  expect(b.start).toBe(a.fragment.length);
  for (const size of [128, 256]) {
    const content = 'ї'.repeat(size * 512);
    writeFileSync(file, content);
    expect(readText(file, size * 1024)).toBe(content);
    writeFileSync(file, content + 'x');
    expect(() => readText(file, size * 1024)).toThrow();
  }
});

it('Повторне стискання довгого рядка зберігає валідний JSON, хеш і фактичні межі', () => {
  const { store } = setup();
  const manager = new ContextBudgetManager(store.settings());
  const text = 'ї😀"\\'.repeat(4000);
  const hash = fileHash(text);
  let json = JSON.stringify(fitSource(sourceFragment('a', hash, text, text.length, 1), 8000));
  let previous = text.length;
  for (const limit of [800, 320, 160]) {
    json = manager.trimToolOutput(json, limit);
    const value = JSON.parse(json);
    expect(value).toMatchObject({ hash, total: text.length, complete: false, unread: true, start: 0 });
    expect(value.end).toBeLessThanOrEqual(previous);
    expect(value.text).toBe(text.slice(0, value.end));
    expect(value.text).not.toMatch(/[\uD800-\uDBFF]$/u);
    previous = value.end;
  }
  expect(JSON.parse(trimStructured(JSON.stringify({ rows: [text] }), 600)!)).toMatchObject({ truncated: true });
});

it('Точне відтворення відрізняється від переказу й творчого запиту', () => {
  expect(requestsSourceCopy('Можеш мені видати тут англійську версію першої історії?')).toBe(true);
  expect(requestsSourceCopy('Show STORY_EN.md verbatim')).toBe(true);
  expect(requestsSourceCopy('Перекажи текст файлу STORY_EN.md')).toBe(false);
  expect(requestsSourceCopy('Прочитай calc.js і виправ помилку')).toBe(false);
  expect(requestsSourceCopy('ОРИГІНАЛ_ЗАПИТУ_АВТО')).toBe(false);
  expect(requestsSourceCopy('Оригінальне завдання для продовження')).toBe(false);
  expect(requestsSourceCopy('Покажи оригінал файлу')).toBe(true);
  expect(requestsSourceCopy('Напиши продовження історії')).toBe(false);
});

function afterFirstChunk(action: () => void) {
  let fired = false;
  return ({ run }: ActivityEvent) => {
    if (!fired && run.sourceDelivery?.offset) {
      fired = true;
      action();
    }
  };
}

it('Синтетичний STORY_EN.md після відкликання доступу не стає completed і зберігає причину після перезапуску', async () => {
  const f = setup(afterFirstChunk(() => f.store.put('workspaces', { ...f.space, mode: 'chat' })));
  writeFileSync(f.path, 'UNVERIFIED_FRAGMENT'.repeat(2000));
  await f.runtime.send(f.chat.id, 'Покажи вміст STORY_EN.md дослівно', []);
  const run = f.runtime.runs(f.chat.id)[0];
  expect(run.sourceDelivery?.offset).toBe(16384);
  expect(run.stopReason).toBe('partial');
  expect(run.status).not.toBe('completed');
  expect(f.events.some(event => (event.content ?? event.message?.content)?.includes('UNVERIFIED_FRAGMENT'))).toBe(false);
  await f.close();
  const reopened = new Store(join(f.dir, 'test.sqlite'));
  try {
    const message = reopened.list('messages').find(item => item.role === 'assistant');
    expect(message).toMatchObject({ partial: true, stopReason: 'partial', errorDetail: expect.stringContaining('дозволу') });
    expect(message?.content).not.toContain('UNVERIFIED_FRAGMENT');
    expect(reopened.item('runs', run.id).sourceDelivery?.status).toBe('unverified');
  } finally { reopened.db.close(); }
});

it('Зміна джерела між читанням і доставкою скасовує попередній доказ', async () => {
  const f = setup(afterFirstChunk(() => writeFileSync(f.path, 'Нова ревізія')));
  writeFileSync(f.path, 'Початкове');
  await f.runtime.send(f.chat.id, 'Покажи вміст STORY_EN.md', []);
  expect(readText(f.path)).toBe('Нова ревізія');
  expect(f.runtime.messages(f.chat.id).at(-1)).toMatchObject({ partial: true, stopReason: 'partial', errorDetail: expect.stringContaining('змінилося') });
});

it('Повний незмінений оригінал має окремий доказ доставки', async () => {
  const f = setup();
  const text = 'Початок\r\n😀 Кінець';
  writeFileSync(f.path, text);
  await f.runtime.send(f.chat.id, 'Покажи вміст STORY_EN.md', []);
  expect(f.runtime.runs(f.chat.id)[0]).toMatchObject({ status: 'completed', sourceDelivery: { status: 'verified', hash: fileHash(text) } });
  expect(f.runtime.messages(f.chat.id).at(-1)).toMatchObject({ content: text, partial: false });
  expect(f.generate).not.toHaveBeenCalled();
});

it('Старий точний запит і подальше уточнення дають WAIT без автономного продовження', async () => {
  const f = setup();
  f.user('Видай англійську версію першої історії');
  f.user('Чому відповідь обірвалася?');
  f.generate.mockResolvedValue(send(f.chat.id));
  expect((await f.cycle()).action).toBe('WAIT');
  expect(f.generate).not.toHaveBeenCalled();
  expect(f.notify).not.toHaveBeenCalled();
  expect(f.runtime.messages(f.chat.id)).toHaveLength(2);
});

it('Ізоляція проєктів виключає чужий маркер і неправильного адресата', async () => {
  const f = setup();
  const project = (id: string) => f.store.put('projects', { id, profileId: f.store.profile, name: id, description: '', instructions: '',
    createdAt: 1, updatedAt: 1, memoryScope: 'project_only', defaultMemoryPolicy: 'normal', defaultPermissionPreset: 'read_only',
    workspaceIds: [f.space.id], skillIds: [] });
  f.store.put('chats', { ...f.chat, projectId: project(randomUUID()).id });
  const other = f.runtime.chat(f.space.id, 'Інший', false, false, undefined, { projectId: project(randomUUID()).id });
  f.store.put('messages', { id: randomUUID(), chat: other.id, content: 'FOREIGN_MARKER', role: 'user', created: 1 });
  f.user('LOCAL_MARKER');
  f.generate.mockResolvedValue(send(other.id));
  expect((await f.cycle()).action).toBe('WAIT');
  const payload = f.generate.mock.calls[0][1][1].content;
  expect(payload).toContain('LOCAL_MARKER');
  expect(payload).not.toContain('FOREIGN_MARKER');
  expect(f.runtime.messages(other.id)).toHaveLength(1);
  expect(f.notify).not.toHaveBeenCalled();
});

it('Відкликання доступу під час генерації блокує запис і сповіщення', async () => {
  const f = setup();
  f.user('Нагадай про перевірку');
  f.generate.mockImplementation(async () => {
    f.store.put('workspaces', { ...f.space, background: 0 });
    return send(f.chat.id);
  });
  expect((await f.cycle()).action).toBe('WAIT');
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.store.list('chats')).toHaveLength(1);
  expect(f.runtime.messages(f.chat.id)).toHaveLength(1);
  expect(f.notify).not.toHaveBeenCalled();
});

it('Дозволена автономна доставка зберігає цільовий чат', async () => {
  const f = setup();
  f.user('Нагадай про перевірку');
  f.generate.mockResolvedValue(send(f.chat.id));
  expect((await f.cycle()).action).toBe('SEND_MESSAGE');
  expect(f.runtime.messages(f.chat.id).at(-1)).toMatchObject({ autonomous: true, chat: f.chat.id, role: 'assistant' });
  expect(f.store.list('chats')).toHaveLength(1);
});

it('План із порожніми критеріями не підтверджує доставку самим звітом', async () => {
  const f = setup();
  const plan = { originalPrompt: 'Покажи оригінал STORY_EN.md', criteria: [] } as unknown as ExecutionPlan;
  const settings = f.store.settings();
  const result = await f.runtime['verifyFinalPlan'](plan, f.space, settings, settings.model, new ContextBudgetManager(settings),
    f.runtime.runs(f.chat.id)[0], new AbortController().signal);
  expect(result.verification.passed).toBe(false);
  expect(result.verification.summary).toContain('Повноту');
  expect(f.generate).not.toHaveBeenCalled();
});

it('Архівування адресата не створює резервного чату', async () => {
  const f = setup();
  f.user('Перевір нагадування');
  f.generate.mockImplementation(async () => {
    f.store.put('chats', { ...f.chat, archived: true });
    return send(f.chat.id);
  });
  expect((await f.cycle()).action).toBe('WAIT');
  expect(f.store.list('chats')).toHaveLength(1);
  expect(f.store.list('messages')).toHaveLength(1);
  expect(f.notify).not.toHaveBeenCalled();
});

it('Ліміт одного виклику не дозволяє другий виклик для погодженого завдання', async () => {
  const f = setup();
  f.store.settings({ ...f.store.settings(), backgroundMaxCallsPerCycle: 1 });
  const task = f.store.put('tasks', { id: randomUUID(), title: 'Знайди код', created: 1, status: 'open',
    grant: { workspace: f.space.id, scope: 'files', files: ['STORY_EN.md'], action: 'RESEARCH' } });
  f.generate.mockResolvedValue(reply(JSON.stringify({ action: 'RESEARCH', taskId: task.id, reason: 'Перевірка бюджету' })));
  expect((await f.cycle()).action).toBe('WAIT');
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.store.item('tasks', task.id).status).toBe('open');
});

it('Різні ревізії сусідніх фрагментів не утворюють повного джерела', async () => {
  const f = setup();
  const read = (line: number) => f.runtime['executeTool'](f.space.id, { chat: f.chat.id },
    { function: { name: 'workspace_read_range', arguments: { path: 'STORY_EN.md', startLine: line, endLine: line } } },
    new AbortController().signal, { allowFull: false, allowWrite: false, confirmWrite: false });
  writeFileSync(f.path, 'A\r\nB');
  const first = JSON.parse((await read(1)).message.content);
  writeFileSync(f.path, 'A\r\nC');
  const second = JSON.parse((await read(2)).message.content);
  expect(first).toMatchObject({ start: 0, end: 3, complete: false, text: 'A\r\n' });
  expect(second).toMatchObject({ start: 3, end: 4, complete: false, text: 'C' });
  expect(first.hash).not.toBe(second.hash);
});

it('C1.1 передає 1000, 30000 і 300000 символів без генерації за 2048 і 4096 токенів', async () => {
  for (const context of [2048, 4096]) {
    const f = setup();
    f.store.settings({ ...f.store.settings(), context });
    expect(f.store.settings().context).toBe(context);
    for (const size of [1000, 30000, 300000]) {
      const original = ('A'.repeat(Math.min(16383, size - 10)) + '😀\r\nТекст\n'.repeat(size)).slice(0, size - 3).replace(/[\uD800-\uDBFF]$/u, 'X') + 'END';
      expect(original.length).toBe(size);
      writeFileSync(f.path, original);
      await f.runtime.send(f.chat.id, 'Покажи вміст STORY_EN.md', []);
      const run = f.runtime.runs(f.chat.id).at(-1)!;
      expect(run).toMatchObject({ status: 'completed', tokens: 0, sourceDelivery: { end: size, offset: Buffer.byteLength(original), hash: fileHash(original) } });
      expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe(original);
      expect(readText(f.path)).toBe(original);
    }
    expect(f.generate).not.toHaveBeenCalled();
    await f.close();
    vi.restoreAllMocks();
  }
});

it('C1.1 відновлює незавершене читання за контрольною точкою після перезапуску', async () => {
  const f = setup(afterFirstChunk(() => f.runtime.cancel()));
  const text = 'Зміст\r\n'.repeat(8000);
  writeFileSync(f.path, text);
  await f.runtime.send(f.chat.id, 'Покажи STORY_EN.md', []);
  const partial = f.runtime.messages(f.chat.id).at(-1)!;
  expect(partial.partial).toBe(true);
  expect(f.runtime.runs(f.chat.id)[0].sourceDelivery?.offset).toBe(16384);
  await f.close();
  const db = new Store(join(f.dir, 'test.sqlite'));
  const runtime = new Runtime(db, () => undefined, () => undefined, () => undefined);
  try {
    await runtime.continueMessage(f.chat.id, partial.id);
    expect(runtime.messages(f.chat.id).filter(x => x.role === 'assistant')).toMatchObject([{ id: partial.id, content: text, partial: false }]);
    expect(runtime.runs(f.chat.id)).toHaveLength(1);
    expect(runtime.runs(f.chat.id)[0].status).toBe('completed');
    expect(f.generate).not.toHaveBeenCalled();
  } finally { runtime.shutdown(); await runtime.idle(); db.db.close(); }
});

it('C1.1 повторює тимчасово недоступне читання один раз без дублювання', async () => {
  const f = setup(afterFirstChunk(() => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); }));
  const original = 'Розділ\n'.repeat(5000);
  writeFileSync(f.path, original);
  await f.runtime.send(f.chat.id, 'Покажи STORY_EN.md', []);
  expect(f.runtime.messages(f.chat.id).filter(m => m.role === 'assistant').map(m => m.content)).toEqual([original]);
  expect(f.runtime.runs(f.chat.id)[0].sourceDelivery).toMatchObject({ retries: 1, status: 'verified' });
  expect(f.store.journal().filter(item => item.kind === 'source.retry')).toHaveLength(1);
});

it('C1.1 припиняє доставку видаленого документа й не публікує фрагменти', async () => {
  const f = setup(afterFirstChunk(() => unlinkSync(f.path)));
  writeFileSync(f.path, 'PRIVATE_FRAGMENT'.repeat(3000));
  await f.runtime.send(f.chat.id, 'Покажи STORY_EN.md', []);
  expect(f.runtime.runs(f.chat.id)[0].status).toBe('failed');
  expect(JSON.stringify(f.events)).not.toContain('PRIVATE_FRAGMENT');
});

function storyLibrary() {
  const f = setup();
  for (const folder of ['stories/TDR-001', 'stories/TDR-002', 'stories/TDR-003', 'stories/TDR-030',
    'archive/TDR-001/experimental-v1', 'archive/TDR-003/experimental-v02']) {
    const dir = join(f.dir, folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'STORY_UA.md'), 'Українська версія ' + folder);
    writeFileSync(join(dir, 'STORY_EN.md'), 'English ' + folder);
  }
  return f;
}

it('C1.1 номер історії обирає актуальний переклад замість попередньої чи архівної версії', async () => {
  const f = storyLibrary();
  await f.runtime.send(f.chat.id, 'Покажи український переклад історії 001', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.document?.path).toBe('stories/TDR-001/STORY_UA.md');
  for (const id of ['003', '№3', 'TDR-003']) {
    await f.runtime.send(f.chat.id, 'Знайди Україномовний переклад історії ' + id + ' і дай мені його прочитати тут в чаті', []);
    expect(f.runtime.messages(f.chat.id).at(-1)).toMatchObject({
      document: { path: 'stories/TDR-003/STORY_UA.md' }, content: 'Українська версія stories/TDR-003', partial: false,
    });
  }
  await f.runtime.send(f.chat.id, 'Покажи архівний український переклад історії 003', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.document?.path).toBe('archive/TDR-003/experimental-v02/STORY_UA.md');
  expect(f.generate).not.toHaveBeenCalled();
});

it('C1.1 уточнення номера без помилки зберігає мову та не підставляє іншу історію', async () => {
  const f = storyLibrary();
  await f.runtime.send(f.chat.id, 'Знайди український переклад історії і дай мені його прочитати', []);
  const question = f.runtime.messages(f.chat.id).at(-1)!;
  expect(question).toMatchObject({ sourceQuestion: true, partial: false });
  expect(question.content).not.toMatch(/archive|STORY_EN/u);
  expect(f.runtime.runs(f.chat.id).at(-1)?.status).toBe('awaiting_input');
  await f.runtime.send(f.chat.id, '003', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.document?.path).toBe('stories/TDR-003/STORY_UA.md');
  await f.runtime.send(f.chat.id, 'Покажи український переклад історії 099', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.document).toBeUndefined();
  expect(f.runtime.runs(f.chat.id).at(-1)?.operations.some(op => op.tool === 'workspace_read')).toBe(false);
  await f.runtime.send(f.chat.id, '002', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.document?.path).toBe('stories/TDR-002/STORY_UA.md');
  expect(f.generate).not.toHaveBeenCalled();
});

it('C1.1 розрізняє версії перекладу та приймає уточнений шлях', async () => {
  const f = setup();
  for (const id of ['A01','B02']) {
    mkdirSync(join(f.dir, id));
    writeFileSync(join(f.dir, id, 'STORY_UA.md'), id + ' варіант');
  }
  await f.runtime.send(f.chat.id, 'Знайди український переклад історії та дай мені його прочитати.', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toContain('Який файл');
  await f.runtime.send(f.chat.id, 'B02/STORY_UA.md', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe('B02 варіант');
  await f.runtime.send(f.chat.id, 'Покажи мені цей файл.', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe('B02 варіант');
  expect(f.generate).not.toHaveBeenCalled();
});

it('C1.1 блокує вихід за межі простору, захищені дані та заборонене читання', async () => {
  const f = setup();
  writeFileSync(f.path, 'password=synthetic_only');
  for (const path of ['../STORY_EN.md', 'STORY_EN.md']) {
    await f.runtime.send(f.chat.id, 'Покажи ' + path, []);
    expect(f.runtime.messages(f.chat.id).at(-1)?.partial).toBe(true);
  }
  f.store.put('workspaces', { ...f.space, mode: 'chat' });
  writeFileSync(f.path, 'PRIVATE_FRAGMENT');
  await f.runtime.send(f.chat.id, 'Покажи STORY_EN.md', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toContain('дозволу');
  expect(JSON.stringify(f.events)).not.toMatch(/synthetic_only|PRIVATE_FRAGMENT/u);
  expect(f.generate).not.toHaveBeenCalled();
});

it('C1.1 доставляє код, звіт, конфігурацію та журнал як дані без додавання тексту в наступний контекст', async () => {
  const f = setup();
  for (const [name, prompt] of [['lib.ts', 'Виведи повний вихідний код'], ['TEST_REPORT.md', 'Покажи результати тестування'], ['error.log', 'Покажи повний лог помилок'], ['config.yaml', 'Виведи вміст конфігурації без змін']]) {
    const original = 'ONLY_IN_DOCUMENT\r\n'.repeat(3000);
    writeFileSync(join(f.dir, name), original);
    await f.runtime.send(f.chat.id, prompt, []);
    expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe(original);
  }
  expect(f.generate).not.toHaveBeenCalled();
  f.generate.mockResolvedValue(reply('Львів'));
  await f.runtime.send(f.chat.id, 'Назви місто в Україні', []);
  expect(f.generate).toHaveBeenCalled();
  expect(JSON.stringify(f.generate.mock.calls.map(call => call[1]))).not.toContain('ONLY_IN_DOCUMENT');
});


it('C1.1 доставляє перелік і результати пошуку без обрізання контекстом', async () => {
  const f = setup();
  mkdirSync(join(f.dir, 'texts'));
  const content = Array.from({ length: 35 }, () => 'SYNTHETIC_MATCH ' + 'я'.repeat(250)).join('\n');
  writeFileSync(join(f.dir, 'texts', 'data.csv'), content);
  await f.runtime.send(f.chat.id, 'Покажи список файлів "texts"', []);
  const list = f.runtime.messages(f.chat.id).at(-1)!;
  expect(JSON.parse(list.content)).toEqual([{ name: 'data.csv', path: 'texts/data.csv', directory: false }]);
  await f.runtime.send(f.chat.id, 'Покажи результати пошуку "SYNTHETIC_MATCH"', []);
  const result = f.runtime.messages(f.chat.id).at(-1)!;
  expect(result.content.length).toBeGreaterThan(6000);
  expect(JSON.parse(result.content)).toHaveLength(35);
  expect(f.generate).not.toHaveBeenCalled();
});

it('C1.1 реакція після доставки не повторює запит і не відкриває інструменти', async () => {
  const f = setup();
  const original = 'ONLY_IN_DELIVERY\n'.repeat(1000);
  writeFileSync(f.path, original);
  const request = 'Покажи STORY_EN.md дослівно';
  await f.runtime.send(f.chat.id, request, []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe(original);
  f.generate.mockImplementation(async (_settings, _messages, _signal, emit) => {
    emit('Радий допомогти!', '');
    return reply('Радий допомогти!');
  });
  for (const reaction of ['фіга ти швидкий', 'Оце так темп!', 'Як так швидко?']) {
    await f.runtime.send(f.chat.id, reaction, []);
    const call = f.generate.mock.calls.at(-1)!;
    expect(call[4]?.tools).toBeUndefined();
    expect(call[1].at(-1)).toMatchObject({ role: 'user', content: reaction });
    expect(call[1][0].content).toContain('доставку завершено');
    expect(JSON.stringify(call[1])).not.toContain(request);
    expect(JSON.stringify(call[1])).not.toMatch(/STORY_EN|ONLY_IN_DELIVERY/u);
    expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe('Радий допомогти!');
  }
  expect(f.generate).toHaveBeenCalledTimes(3);
  expect(f.runtime.runs(f.chat.id).flatMap(run => run.operations).filter(op => op.tool === 'workspace_read')).toHaveLength(1);
  expect(f.store.journal().filter(entry => entry.kind === 'turn.dialogue')).toHaveLength(3);
});

it('C1.1 блокує самовільне читання моделі на розмовному ході', async () => {
  const f = setup();
  writeFileSync(f.path, 'Завершений текст');
  await f.runtime.send(f.chat.id, 'Покажи STORY_EN.md', []);
  f.generate.mockResolvedValue({ ...reply(''), calls: [{ function: { name: 'workspace_read', arguments: { path: 'STORY_EN.md' } } }] });
  await f.runtime.send(f.chat.id, 'Нічого собі!', []);
  expect(f.generate).toHaveBeenCalledTimes(1);
  const run = f.runtime.runs(f.chat.id).at(-1)!;
  expect(run.operations.some(op => op.tool === 'workspace_read')).toBe(false);
  expect(run.status).not.toBe('completed');
  expect(f.store.journal().some(entry => entry.kind === 'turn.tools.blocked')).toBe(true);
});

it('C1.1 новий запит про зміст після реакції дозволяє читання і повторну доставку за запитом', async () => {
  const f = setup();
  writeFileSync(f.path, 'Головна героїня — Леся.');
  await f.runtime.send(f.chat.id, 'Покажи STORY_EN.md', []);
  f.generate.mockImplementationOnce(async (_settings, _messages, _signal, emit) => {
    emit('Дякую!', '');
    return reply('Дякую!');
  }).mockResolvedValueOnce({ ...reply(''), calls: [{ function: { name: 'workspace_read', arguments: { path: 'STORY_EN.md' } } }] })
    .mockImplementationOnce(async (_settings, _messages, _signal, emit) => {
      emit('Леся.', '');
      return reply('Леся.');
    });
  await f.runtime.send(f.chat.id, 'Супер!', []);
  await f.runtime.send(f.chat.id, 'Хто головна героїня історії?', []);
  const call = f.generate.mock.calls[1];
  expect(JSON.stringify(call[4]?.tools)).toContain('workspace_read');
  expect(JSON.stringify(call[1])).toContain('STORY_EN.md');
  expect(f.runtime.runs(f.chat.id).at(-1)?.operations.some(op => op.tool === 'workspace_read' && op.status === 'completed')).toBe(true);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe('Леся.');
  writeFileSync(f.path, 'Оновлене видання');
  await f.runtime.send(f.chat.id, 'Покажи цей файл ще раз', []);
  expect(f.runtime.messages(f.chat.id).at(-1)?.content).toBe('Оновлене видання');
  expect(f.generate).toHaveBeenCalledTimes(3);
});
