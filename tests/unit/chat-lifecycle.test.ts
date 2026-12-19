import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vitest';
import type { Chat, ChatMemoryPolicy, Memory, State } from '../../src/contracts';
import { ChatLifecycle } from '../../src/main/chat-lifecycle';
import { readsMemory, schedulerMessages, writesMemory } from '../../src/main/chat-privacy';
import { createCore } from '../../src/main/core';
import { Store } from '../../src/main/database';
import { addMemory, retrieve } from '../../src/main/memory';
import * as ollama from '../../src/main/ollama';
import { Runtime } from '../../src/main/runtime';
import { SkillEngine } from '../../src/main/skills/skill-engine';
import { ProcessManager } from '../../src/main/terminal';
import { pickWorkspace } from '../../src/main/workspaces';
import { fullWorkspacePermissions } from '../../src/contracts';

const stores: Store[] = [];
const directories: string[] = [];

it('повертає семантичний збіг дозволеної пам’яті та ізолює вектори профілів', async () => {
  const store = new Store(':memory:');
  stores.push(store);
  const current = store.profile;
  const match = addMemory(store, 'Семантична', 'A cat naps on a sofa.', 'Користувач');
  const unrelated = addMemory(store, 'Семантична', 'A submarine crosses the ocean.', 'Користувач');
  store.vector(match.id, 'embeddinggemma', [1, 0]);
  store.vector(unrelated.id, 'embeddinggemma', [0, 1]);
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(true);
  const embed = vi.spyOn(ollama, 'embeddings').mockResolvedValue([[1, 0]]);
  const query = 'feline asleep';
  expect(store.lexical(query)).toEqual([]);
  expect((await retrieve(store, query, '', new AbortController().signal)).map(item => item.id)).toEqual([match.id]);
  expect(embed).toHaveBeenCalledWith('embeddinggemma', [query], expect.any(AbortSignal));
  store.profile = randomUUID();
  expect(store.vectors('embeddinggemma')).toEqual([]);
  expect(await retrieve(store, query, '', new AbortController().signal)).toEqual([]);
  store.profile = current;
});

function directory() {
  const path = mkdtempSync(join(tmpdir(), 'continuum-chat-'));
  directories.push(path);
  return path;
}
function projectDirectory() {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  const path = mkdtempSync(join(root, 'chat-project-'));
  directories.push(path);
  return path;
}
function database(path = ':memory:') {
  const store = new Store(path);
  stores.push(store);
  return store;
}
function chat(store: Store, changes: Partial<Chat> = {}) {
  return store.put('chats', { id: randomUUID(), title: 'Перша розмова', workspace: '', autonomous: 0, unread: 0, created: Date.now(), ...changes });
}
function message(store: Store, chat: Chat, content: string, privateMessage = false) {
  return store.put('messages', { id: randomUUID(), chat: chat.id, role: 'user', created: Date.now(), content, private: privateMessage });
}
function deleteChat(lifecycle: ChatLifecycle, id: string, mode: 'keep' | 'forget' | 'select', keepIds?: string[]) {
  const input = { chat: id, mode, keepIds, preview: lifecycle.preview(id).version };
  lifecycle.begin(input);
  lifecycle.finish(input);
}
function core(path: string) {
  return createCore({
    directory: path, publish() {}, notify() {}, clearNotifications() {},
    confirm: async () => false, pick: async () => [],
    exportFile: async (filename, content) => ({ filename, content }),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const store of stores.splice(0)) store.db.close();
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true });
});

it('зберігає перейменування, закріплення, архів та політику після перезапуску й експортує дозволені поля', () => {
  const path = join(directory(), 'storage.sqlite');
  const store = database(path);
  const lifecycle = new ChatLifecycle(store);
  const record = chat(store);
  message(store, record, 'Авторизація token=fixtureSecret999');
  const memory = addMemory(store, 'Семантична', 'Корисний факт', 'Тест', '', record.id);
  const [ref] = store.attachImages(record.id, [Buffer.from('image').toString('base64')]);
  lifecycle.update({ chat: record.id, title: 'Перейменована', pinned: true, archived: true, memoryPolicy: 'read-only' });
  expect(() => store.assertChatOpen(record.id)).toThrow('архіву');
  const json = JSON.parse(lifecycle.export(record.id, 'json').content);
  expect(json.title).toBe('Перейменована');
  expect(Object.keys(json.messages[0]).sort()).toEqual(['content', 'created', 'role']);
  expect(json.messages[0].content).not.toContain('fixtureSecret999');
  expect(lifecycle.export(record.id, 'md').content).toContain('## Користувач');
  const reopened = database(path);
  expect(reopened.item('chats', record.id)).toMatchObject({ title: 'Перейменована', pinned: true, archived: true, memoryPolicy: 'read-only' });
  expect(reopened.item('memory', memory.id).text).toBe('Корисний факт');
  expect(reopened.attachedImage(record.id, ref.attachmentId)).toBe(Buffer.from('image').toString('base64'));
  new ChatLifecycle(reopened).update({ chat: record.id, archived: false, pinned: false });
  expect(reopened.assertChatOpen(record.id).pinned).toBe(false);
});

it('зберігає лише наявну пам’ять і відновлює перерване очищення ідемпотентно', async () => {
  const path = directory();
  const seed = database(join(path, 'continuum.sqlite'));
  const lifecycle = new ChatLifecycle(seed);
  const record = chat(seed);
  const msg = message(seed, record, 'відокремлений приватний текст');
  const memory = addMemory(seed, 'Семантична', 'узгоджений підхід', 'Тест', '', record.id, { sourceChatId: record.id, sourceMessageId: msg.id });
  seed.log('generation.start', { chat: record.id, notes: msg.content });
  seed.set('browser-tabs:' + seed.profile + ':' + record.id + ':task', 'saved state');
  lifecycle.begin({ chat: record.id, mode: 'keep' });
  expect(() => addMemory(seed, 'Семантична', 'Пізній запис', 'Тест', '', record.id)).toThrow();
  const app = core(path);
  try {
    app.start();
    await expect.poll(() => (app.invoke('state', undefined) as State).chats.some(item => item.id === record.id)).toBe(false);
    const saved = seed.item('memory', memory.id);
    expect(saved.sources).toMatchObject([{ sourceChatId: record.id, retained: true }]);
    expect(saved.sources?.[0].sourceMessageId).toBeUndefined();
    expect(seed.list('messages')).toEqual([]);
    expect(seed.journal().some(entry => entry.body.includes(msg.content))).toBe(false);
    expect(seed.get('browser-tabs:' + seed.profile + ':' + record.id + ':task')).toBeUndefined();
  } finally { await app.close(); }
  expect(lifecycle.pending()).toEqual([]);
});

it('видаляє виключні джерела та похідні, зберігає незалежні й ізолює змішані спогади', async () => {
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
  const store = database();
  const lifecycle = new ChatLifecycle(store);
  const one = chat(store);
  const two = chat(store);
  const exclusive = addMemory(store, 'Семантична', 'першоджерело Альфамаркер', 'Тест', '', one.id);
  const shared = addMemory(store, 'Семантична', 'дві незалежні згадки', 'Тест', '', one.id);
  addMemory(store, 'Семантична', shared.text, 'Тест', '', two.id);
  const derivative = addMemory(store, 'Рефлексивна', 'похідний Альфамаркер', 'Тест', '', '', { sourceMemoryIds: [exclusive.id] });
  const supported = addMemory(store, 'Семантична', 'похідний від незалежного джерела', 'Тест', '', '', { sourceMemoryIds: [shared.id] });
  const mixed = addMemory(store, 'Семантична', 'змішаний Альфамаркер', 'Тест', '', '', { sourceChatIds: [one.id, two.id] });
  for (const item of [exclusive, shared, derivative, mixed]) store.vector(item.id, 'fixture', [1]);
  deleteChat(lifecycle, one.id, 'forget');
  expect(store.list('memory').map(item => item.id).sort()).toEqual([shared.id, mixed.id, supported.id].sort());
  expect(store.item('memory', shared.id).sources).toMatchObject([{ sourceChatId: two.id }]);
  expect(store.item('memory', mixed.id).status).toBe('review');
  expect(store.vectors('fixture')).toEqual([]);
  expect(store.lexical('Альфамаркер')).toEqual([]);
  expect(await retrieve(store, 'Альфамаркер', null, new AbortController().signal)).toEqual([]);
});

it('перевіряє знімок вибіркового видалення й застосовує лише підтверджені вибори', () => {
  const store = database();
  const lifecycle = new ChatLifecycle(store);
  const record = chat(store);
  const retained = addMemory(store, 'Семантична', 'залишити', 'Тест', '', record.id);
  const snapshot = lifecycle.preview(record.id);
  const discarded = addMemory(store, 'Семантична', 'видалити', 'Тест', '', record.id);
  expect(() => lifecycle.begin({ chat: record.id, mode: 'select', keepIds: [retained.id], preview: snapshot.version })).toThrow('змінився');
  expect(() => deleteChat(lifecycle, record.id, 'select', [randomUUID()])).toThrow();
  expect(store.item('chats', record.id).deleting).toBeUndefined();
  deleteChat(lifecycle, record.id, 'select', [retained.id]);
  expect(store.item('memory', retained.id).sources).toMatchObject([{ sourceChatId: record.id, retained: true }]);
  expect(() => store.item('memory', discarded.id)).toThrow();
});

it('відхиляє асинхронний результат embeddings після видалення джерела', async () => {
  const store = database();
  const record = chat(store);
  const entry = addMemory(store, 'Семантична', 'конкурентний маркер', 'Тест', '', record.id);
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(true);
  let deliver: (result: number[][]) => void = () => undefined;
  const gate = new Promise<number[][]>(resolve => { deliver = resolve; });
  const embed = vi.spyOn(ollama, 'embeddings').mockReturnValue(gate);
  const pending = retrieve(store, entry.text, null, new AbortController().signal);
  await expect.poll(() => embed.mock.calls.length).toBe(1);
  deleteChat(new ChatLifecycle(store), record.id, 'forget');
  deliver([[1], [1]]);
  expect(await pending).toEqual([]);
  expect(store.vectors(store.settings().embeddingModel)).toEqual([]);
  expect(store.list('memory')).toEqual([]);
});

it('залишає спільні артефакти, робочий простір, файл і незалежне завдання', () => {
  const store = database();
  const root = projectDirectory();
  const path = join(root, 'project.txt');
  writeFileSync(path, 'файл лишається');
  const space = store.put('workspaces', pickWorkspace(root));
  const one = chat(store, { workspace: space.id });
  const two = chat(store, { workspace: space.id });
  const [first] = store.attachImages(one.id, ['YQ==']);
  const [shared] = store.attachImages(two.id, ['YQ==']);
  const [only] = store.attachImages(one.id, ['Yg==']);
  const task = store.put('tasks', { id: randomUUID(), title: 'Явне завдання', status: 'done', created: 1, result: { text: 'із чату', chat: one.id, files: [], finished: 2 } });
  deleteChat(new ChatLifecycle(store), one.id, 'forget');
  expect(first.artifactId).toBe(shared.artifactId);
  expect(store.attachedImage(two.id, shared.attachmentId)).toBe('YQ==');
  expect(store.db.prepare('SELECT 1 FROM image_artifacts WHERE profile=? AND id=?').get(store.profile, only.artifactId)).toBeUndefined();
  expect(store.item('workspaces', space.id).root).toBe(root);
  expect(readFileSync(path, 'utf8')).toBe('файл лишається');
  expect(store.item('tasks', task.id).result).toBeUndefined();
});

it('мігрує попередню схему SQLite й залишає невідоме походження доступним для перегляду', () => {
  const path = join(directory(), 'legacy.sqlite');
  const old = new DatabaseSync(path);
  old.exec('CREATE TABLE vectors (id TEXT PRIMARY KEY, profile TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL); CREATE TABLE journal (id INTEGER PRIMARY KEY, profile TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL)');
  old.prepare('INSERT INTO vectors VALUES (?,?,?,?)').run('legacy-id', 'profile-a', 'legacy-model', '[1,2]');
  old.close();
  const store = database(path);
  const original = chat(store);
  const legacy: Memory = { id: randomUUID(), kind: 'Семантична', text: 'попередній запис', source: 'Невідоме джерело', link: '', workspace: '', created: 1, used: 1, importance: 1, confidence: 1, tags: '', related: '[]', changes: '[]' };
  store.addMemory(legacy);
  expect(store.memoryRecords()[0]).toMatchObject({ id: legacy.id, provenance: 'legacy', sources: [] });
  deleteChat(new ChatLifecycle(store), original.id, 'forget');
  expect(store.item('memory', legacy.id).text).toBe(legacy.text);
  store.profile = 'profile-a';
  expect(store.vectors('legacy-model')).toEqual([{ id: 'legacy-id', data: '[1,2]' }]);
  store.log('probe', {});
  expect(store.journal()).toHaveLength(1);
});

it('застосовує чотири політики у Runtime і зберігає історію самого чату', async () => {
  const store = database();
  const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
  vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: [] }]);
  const calls = vi.spyOn(ollama, 'complete').mockImplementation(async (_settings, _messages, _signal, emit) => {
    emit('Відповідь моделі', '');
    return { content: 'Відповідь моделі', calls: [], tokens: 5, duration: 50 };
  });
  addMemory(store, 'Семантична', 'Локальний контрольний маркер', 'Користувач');
  const policies: Array<[ChatMemoryPolicy, boolean, boolean]> = [['normal', true, true], ['read-only', true, false], ['write-only', false, true], ['isolated', false, false]];
  try {
    for (const [index, [memoryPolicy, read, write]] of policies.entries()) {
      calls.mockClear();
      const record = chat(store, { memoryPolicy });
      message(store, record, 'Власна попередня історія');
      const text = 'Локальний контрольний запит ' + index;
      const before = store.list('memory').length;
      await runtime.send(record.id, text, [], { remember: text });
      expect(readsMemory(record)).toBe(read);
      expect(writesMemory(record)).toBe(write);
      const prompt = JSON.stringify(calls.mock.calls.map(call => call[1]));
      expect(prompt).toContain('Власна попередня історія');
      expect(prompt.includes('Локальний контрольний маркер')).toBe(read);
      expect(store.list('memory')).toHaveLength(before + Number(write));
    }
  } finally { runtime.shutdown(); await runtime.idle(); }
});

it('тимчасовий чат після перезапуску зберігає вкладення й дозволяє майбутній запис без перенесення минулого', () => {
  const path = join(directory(), 'temporary.sqlite');
  const store = database(path);
  const record = chat(store, { temporary: true, memoryPolicy: 'isolated', retention: 'manual' });
  const [attachment] = store.attachImages(record.id, ['YQ==']);
  message(store, record, 'Приватний контекст до перетворення', true);
  expect(schedulerMessages(store)).toEqual([]);
  const reopened = database(path);
  const lifecycle = new ChatLifecycle(reopened);
  const saved = reopened.item('chats', record.id);
  expect(saved.temporary).toBe(true);
  expect(lifecycle.due(saved, Date.now() + 1e9)).toBe(false);
  expect(() => lifecycle.update({ chat: saved.id, memoryPolicy: 'normal' })).toThrow('запис');
  const retained = lifecycle.update({ chat: saved.id, retention: 'task-completed' });
  expect(lifecycle.due(retained)).toBe(false);
  const runId = randomUUID();
  reopened.put('runs', { id: runId, taskId: runId, chatId: saved.id, messageId: '', correlationId: runId, workspaceId: '', status: 'completed', startedAt: 1, finishedAt: 2, operations: [], changes: [], iterations: 1, tokens: 0 });
  expect(lifecycle.due(retained)).toBe(true);
  const converted = lifecycle.convert(retained, 'future');
  expect(converted).toMatchObject({ id: saved.id, temporary: false, memoryPolicy: 'normal', privateHistory: true });
  expect(reopened.attachedImage(saved.id, attachment.attachmentId)).toBe('YQ==');
  expect(reopened.item('runs', runId).chatId).toBe(saved.id);
  expect(schedulerMessages(reopened)).toEqual([]);
  const next = message(reopened, converted, 'Дозволене нове повідомлення');
  expect(schedulerMessages(reopened)).toEqual([next]);
});

it('не передає приватну історію і завдання в Autonomous Scheduler після перетворення', async () => {
  const store = database();
  const temporary = chat(store, { temporary: true, memoryPolicy: 'isolated', title: 'TMP_PRIVATE_TITLE_CYCLE' });
  message(store, temporary, 'TMP_PRIVATE_TOKEN_CYCLE', true);
  store.put('tasks', { id: randomUUID(), title: 'TMP_PRIVATE_TASK', status: 'open', created: 1, sourceChatId: temporary.id, private: true });
  const lifecycle = new ChatLifecycle(store);
  lifecycle.convert(temporary, 'future');
  message(store, temporary, 'PUBLIC_NEW_CYCLE');
  const readOnly = chat(store, { memoryPolicy: 'read-only' });
  message(store, readOnly, 'READ_ONLY_PRIVATE_CYCLE', true);
  const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
  store.settings({ ...store.settings(), autonomous: true, quietStart: 0, quietEnd: 0 });
  store.set('next:' + store.profile, Date.now() + 1000);
  vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: [] }]);
  const completion = vi.spyOn(ollama, 'complete').mockResolvedValue({ content: JSON.stringify({ action: 'WAIT', reason: 'Немає дій' }), calls: [], tokens: 5, duration: 50 });
  try {
    runtime.schedule();
    await expect.poll(() => completion.mock.calls.length, { timeout: 6000 }).toBe(1);
    const context = JSON.stringify(completion.mock.calls[0][1]);
    expect(context).toContain('PUBLIC_NEW_CYCLE');
    expect(context).not.toContain('TMP_PRIVATE_TITLE_CYCLE');
    expect(context).not.toContain('TMP_PRIVATE_TOKEN_CYCLE');
    expect(context).not.toContain('READ_ONLY_PRIVATE_CYCLE');
    expect(context).not.toContain('TMP_PRIVATE_TASK');
  } finally { runtime.shutdown(); await runtime.idle(); }
}, 9000);

it('тимчасовий Runtime читає файл, запускає Node і завантажує Skill без запису досвіду', async () => {
  const store = database();
  const project = projectDirectory();
  writeFileSync(join(project, 'work.js'), 'console.log("TEMP_TOOL_RESULT");');
  const space = store.put('workspaces', { ...pickWorkspace(project), mode: 'full', permissions: fullWorkspacePermissions(true) });
  const skills = new SkillEngine(directory(), store);
  const skill = skills.installFromMarkdown('---\nname: temp-probe\ndescription: Робота з прикладом JavaScript\n---\n\n# TEMP_SKILL_FIXTURE\n\nПеревір вміст файлу.', 'local', 'verified');
  const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, undefined, undefined, undefined, undefined, undefined, skills);
  const current = runtime.chat(space.id, undefined, false, true);
  vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: ['tools'] }]);
  const model = vi.spyOn(ollama, 'complete').mockResolvedValueOnce({
    content: '', tokens: 5, duration: 50, calls: [
      { function: { name: 'workspace_read', arguments: { path: 'work.js' } } },
      { function: { name: 'terminal_run', arguments: { executable: 'node', args: ['work.js'] } } },
    ],
  }).mockImplementation(async (_settings, _messages, _signal, emit) => {
    emit('Перевірено', '');
    return { content: 'Перевірено', calls: [], tokens: 5, duration: 50 };
  });
  try {
    await runtime.send(current.id, '$temp-probe прочитай і запусти work.js', [], { remember: 'результат приватного виконання' });
    expect(JSON.stringify(model.mock.calls[0][1])).toContain('TEMP_SKILL_FIXTURE');
    expect(runtime.runs(current.id)[0].operations).toEqual(expect.arrayContaining([
      expect.objectContaining({ tool: 'workspace_read', status: 'completed' }),
      expect.objectContaining({ tool: 'terminal_run', status: 'completed' }),
    ]));
    expect(runtime.runs(current.id)[0].activatedSkills?.some(item => item.slug === 'temp-probe')).toBe(true);
    expect(store.item('skills', skill.skill.id).usage.activations).toBe(0);
    expect(store.list('skillProposals')).toEqual([]);
    expect(store.list('memory')).toEqual([]);
  } finally { runtime.shutdown(); await runtime.idle(); }
}, 20000);

it('виконує консолідацію лише за згодою й зберігає чат після помилки моделі', async () => {
  const path = directory();
  const seed = database(join(path, 'continuum.sqlite'));
  const source = chat(seed);
  const msg = message(seed, source, 'Узгоджене рішення використовувати строгий TypeScript.');
  const ordinary = chat(seed);
  message(seed, ordinary, 'Чат для звичайного видалення');
  const completion = vi.spyOn(ollama, 'complete').mockRejectedValueOnce(new Error('Модель недоступна')).mockResolvedValueOnce({
    content: JSON.stringify({ facts: [{ messages: [msg.id], text: 'Застосовуємо строгий TypeScript' }] }),
    calls: [], tokens: 12, duration: 50,
  });
  const app = core(path);
  try {
    await app.invoke('delete-chat', { chat: ordinary.id, mode: 'keep' });
    expect(completion).not.toHaveBeenCalled();
    await expect(app.invoke('delete-chat', { chat: source.id, mode: 'keep', consolidate: true })).rejects.toThrow('Модель недоступна');
    expect(seed.item('chats', source.id).deleting).toBeUndefined();
    expect(seed.item('messages', msg.id).content).toBe(msg.content);
    await app.invoke('delete-chat', { chat: source.id, mode: 'keep', consolidate: true });
    expect(seed.list('memory')).toMatchObject([{ text: 'Застосовуємо строгий TypeScript', sources: [{ sourceChatId: source.id, retained: true }] }]);
    expect(seed.list('messages')).toHaveLength(0);
  } finally { await app.close(); }
});

it('вимагає підтвердження активного видалення, скасовує генерацію і не відтворює чат', async () => {
  const path = directory();
  const app = core(path);
  vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'fixture', capabilities: [] }]);
  vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
  const completion = vi.spyOn(ollama, 'complete').mockImplementation(async (_settings, _messages, signal) => new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  try {
    const created = app.invoke('new-temporary-chat', undefined) as Chat;
    const run = app.invoke('send', { chat: created.id, text: 'Підготуй відповідь', attachments: [] }) as Promise<void>;
    await expect.poll(() => completion.mock.calls.length, { timeout: 5000 }).toBeGreaterThan(0);
    await expect(app.invoke('delete-chat', { chat: created.id, mode: 'forget' })).rejects.toThrow('скасування');
    expect((app.invoke('preview-chat-deletion', created.id) as {active: boolean}).active).toBe(true);
    await app.invoke('delete-chat', { chat: created.id, mode: 'forget', cancelActive: true });
    await run;
    expect((app.invoke('state', undefined) as State).chats).toEqual([]);
    expect(() => app.invoke('messages', created.id)).toThrow();
  } finally { await app.close(); }
});

it('відхиляє підміну чатів, пам’яті та вкладень з іншого профілю', async () => {
  const path = directory();
  const seed = database(join(path, 'continuum.sqlite'));
  const ownerProfile = seed.profile;
  const own = chat(seed);
  const profile = seed.put('profiles', { id: randomUUID(), name: 'Інший', created: 1 });
  seed.profile = profile.id;
  const other = chat(seed);
  const memory = addMemory(seed, 'Семантична', 'Інший профіль', 'Користувач', '', other.id);
  const [artifact] = seed.attachImages(other.id, ['YQ==']);
  const app = core(path);
  try {
    expect((app.invoke('state', undefined) as State).profile).toBe(ownerProfile);
    expect(() => app.invoke('update-chat', { chat: other.id, title: 'Підміна' })).toThrow();
    await expect(app.invoke('delete-chat', { chat: other.id, mode: 'forget' })).rejects.toThrow();
    expect(() => app.invoke('delete-memory', memory.id)).toThrow();
    await expect(app.invoke('browser', { chat: own.id, action: 'artifact', value: artifact.attachmentId, second: artifact.artifactId })).rejects.toThrow();
    expect(() => app.invoke('export-chat', { chat: other.id, format: 'json' })).toThrow();
    expect(seed.item('chats', other.id).title).toBe('Перша розмова');
  } finally { await app.close(); }
});

it('очищає прострочений тимчасовий чат через службу запуску, зберігаючи ручні та звичайні чати', async () => {
  const path = directory();
  const seed = database(join(path, 'continuum.sqlite'));
  const old = chat(seed, { temporary: true, retention: 'hour', created: Date.now() - 7200000 });
  const manual = chat(seed, { temporary: true, retention: 'manual', created: 1 });
  const normal = chat(seed, { created: 1 });
  const app = core(path);
  try {
    app.start();
    await expect.poll(() => (app.invoke('state', undefined) as State).chats.map(item => item.id).sort()).toEqual([manual.id, normal.id].sort());
    expect(() => seed.item('chats', old.id)).toThrow();
  } finally { await app.close(); }
});

it('зупиняє ексклюзивний процес після видалення останнього власника і лишає спільний процес', async () => {
  const path = projectDirectory();
  writeFileSync(join(path, 'worker.js'), 'setInterval(() => {}, 500);');
  const space = { ...pickWorkspace(path), mode: 'full' as const, permissions: fullWorkspacePermissions(true) };
  const manager = new ProcessManager(() => undefined);
  try {
    const first = manager.start(space, { executable: 'node', args: ['worker.js'] }, 'profile:a');
    const shared = manager.start(space, { executable: 'node', args: ['worker.js'] }, 'profile:b');
    expect(first.id).toBe(shared.id);
    await manager.releaseChat('profile:a');
    expect(manager.list()).toMatchObject([{ id: first.id, status: 'running' }]);
    await manager.releaseChat('profile:b');
    expect(manager.list()).toEqual([]);
    await manager.releaseChat('profile:b');
  } finally { manager.stopAll(); }
}, 15000);
