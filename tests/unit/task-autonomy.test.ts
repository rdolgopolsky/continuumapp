import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Store } from '../../src/main/database';
import { Runtime } from '../../src/main/runtime';
import { deletedRevisions, pickWorkspace, restore } from '../../src/main/workspaces';
import type { Decision, Mode, TaskGrant } from '../../src/contracts';
import * as resources from '../../src/main/resources';
import * as ollama from '../../src/main/ollama';

function setup(action: 'RESEARCH' | 'CONTINUE_TASK', options: { scope?: TaskGrant['scope']; mode?: Mode } = {}) {
  const scope = options.scope ?? 'files';
  const mode = options.mode ?? (scope === 'folder' ? 'full' : 'read');
  const parent = resolve('continuum-test-data');
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, 'approved-'));
  const file = join(root, 'report.txt');
  writeFileSync(file, 'The approved project identifier is RIVER7620.');
  const store = new Store(join(root, 'test.sqlite'));
  store.settings({ ...store.settings(), autonomous: true, quietStart: 0, quietEnd: 0, temperature: 0 });
  const space = store.put('workspaces', { ...pickWorkspace(root), mode, background: 1 });
  const grant: TaskGrant = scope === 'folder' ? { action, workspace: space.id, scope: 'folder', files: [] } : { action, workspace: space.id, scope: 'files', files: ['report.txt'] };
  const task = store.put('tasks', { id: randomUUID(), title: 'Read the approved sources and report the exact project identifier from report.txt.', status: 'open', created: Date.now(), grant });
  const notices: string[] = [];
  const runtime = new Runtime(store, () => undefined, () => undefined, message => notices.push(message));
  const choice: Decision = { action, taskId: task.id, reason: 'Preapproved fixture', text: 'Continue approved task.' };
  const schedule = () => { store.set('next:' + store.profile, Date.now() + 1000); runtime.schedule(); };
  return { store, root, task, file, runtime, space, choice, schedule, notices };
}

const decisionResult = (choice: Decision) => ({ content: JSON.stringify(choice), calls: [], tokens: 5, duration: 100 });

describe('Автономний доступ', () => {
  it('Обрив після запису залишає доручення відкритим і блокує повтор побічної дії', async () => {
    const { root, store, task, runtime, choice, notices } = setup('CONTINUE_TASK', { scope: 'folder', mode: 'full' });
    const generate = vi.spyOn(ollama, 'complete')
      .mockResolvedValueOnce({ content: '', calls: [{ function: { name: 'workspace_write', arguments: { path: 'draft.txt', text: 'перша версія' } } }], tokens: 8, duration: 1 })
      .mockResolvedValue({ content: 'обрив', calls: [], tokens: 5, duration: 10, doneReason: 'length' });
    const run = () => runtime['runApprovedTask'](choice, store.settings(), new AbortController().signal,
      { profileId: store.profile, createdAt: Date.now() }, () => true, 0);
    try {
      await run();
      expect(readFileSync(join(root, 'draft.txt'), 'utf8')).toBe('перша версія');
      expect(store.item('tasks', task.id).pendingEffect).toBeTruthy();
      writeFileSync(join(root, 'draft.txt'), 'ручна зміна');
      expect((await run()).blockedReason).toContain('Попередню дію');
      expect(generate).toHaveBeenCalledTimes(2);
      expect(readFileSync(join(root, 'draft.txt'), 'utf8')).toBe('ручна зміна');
      expect(store.item('tasks', task.id).status).toBe('open');
      expect(notices).toHaveLength(0);
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      generate.mockRestore();
    }
  });
  it('Фоновий звіт без читання або зміни не завершує доручення у папці', async () => {
    const { store, task, runtime, choice, notices } = setup('CONTINUE_TASK', { scope: 'folder', mode: 'full' });
    const generate = vi.spyOn(ollama, 'complete').mockResolvedValue({ content: 'Усе зроблено', calls: [], tokens: 5, duration: 10 });
    try {
      const result = await runtime['runApprovedTask'](choice, store.settings(), new AbortController().signal,
        { profileId: store.profile, createdAt: Date.now() }, () => true, 0);
      expect(generate).toHaveBeenCalledTimes(1);
      expect(result.blockedReason).toContain('підтвердження');
      expect(store.item('tasks', task.id).status).toBe('open');
      expect(store.list('messages')).toHaveLength(0);
      expect(notices).toHaveLength(0);
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      generate.mockRestore();
    }
  });
  it('Відхиляє неправильну дію або вигаданий дозвіл', async () => {
    const { store, task, runtime, choice, schedule } = setup('RESEARCH');
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture' }]);
    const generation = vi.spyOn(ollama, 'complete').mockResolvedValue(decisionResult({ ...choice, action: 'CONTINUE_TASK' }));
    try {
      schedule();
      await expect.poll(() => store.journal().some(row => row.kind === 'task.denied'), { timeout: 6000 }).toBe(true);
      expect(generation).toHaveBeenCalledTimes(1);
      expect(store.item('tasks', task.id)).toMatchObject({ status: 'open', grant: task.grant });
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); models.mockRestore(); generation.mockRestore(); }
  });

  it('Скасовує активне фонове виконання без зміни файлу чи запису результату', async () => {
    const { store, task, file, runtime, choice, schedule } = setup('RESEARCH');
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture' }]);
    const generation = vi.spyOn(ollama, 'complete').mockResolvedValueOnce(decisionResult(choice)).mockImplementationOnce(async (_config, _messages, signal) => {
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      throw new Error('cancel expected');
    });
    try {
      schedule();
      await expect.poll(() => generation.mock.calls.length, { timeout: 6000 }).toBe(2);
      expect(generation.mock.calls[1][4]).not.toHaveProperty('tools');
      runtime.cancelBackground();
      await runtime.idle();
      expect(store.journal().some(row => row.kind === 'task.cancelled')).toBe(true);
      expect(store.item('tasks', task.id).result).toBeUndefined();
      expect(readFileSync(file, 'utf8')).toContain('RIVER7620');
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); models.mockRestore(); generation.mockRestore(); }
  });

  it('Надсилає результат файлового завдання у Вхідні повідомлення', async () => {
    const { store, task, runtime, choice, schedule, notices } = setup('RESEARCH');
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture' }]);
    const generation = vi.spyOn(ollama, 'complete')
      .mockResolvedValueOnce(decisionResult(choice))
      .mockResolvedValueOnce({ content: 'Ідентифікатор проєкту: RIVER7620.', calls: [], tokens: 12, duration: 250 });
    try {
      schedule();
      await expect.poll(() => store.item('tasks', task.id).status, { timeout: 6000 }).toBe('done');
      const updated = store.item('tasks', task.id);
      expect(updated.result?.chat).toBeTruthy();
      const inboxChat = store.item('chats', updated.result!.chat!);
      expect(inboxChat.autonomous).toBe(1);
      expect(inboxChat.unread).toBe(1);
      expect(inboxChat.workspace).toBe(task.grant!.workspace);
      const messages = runtime.messages(inboxChat.id);
      expect(messages).toHaveLength(1);
      expect(messages[0].content).toContain('RIVER7620');
      expect(messages[0].content).toContain('report.txt');
      expect(notices[0]).toContain('RIVER7620');
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); models.mockRestore(); generation.mockRestore(); }
  });

  it('Виконує фонове завдання в усій папці без підтверджень, зберігає версії і пише звіт у Вхідні', async () => {
    const { store, root, task, runtime, space, choice, schedule, notices } = setup('CONTINUE_TASK', { scope: 'folder', mode: 'full' });
    const capacity = vi.spyOn(resources, 'localResources').mockReturnValue({ cpu: 0, ram: 0, ramTotal: 32 * 1024 ** 3 });
    const snapshot = vi.spyOn(resources, 'inspectResourceSnapshot').mockRejectedValue(new Error('Локальна фікстура'));
    writeFileSync(join(root, 'obsolete.txt'), 'Старий вміст');
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: ['tools'] }]);
    const generation = vi.spyOn(ollama, 'complete')
      .mockResolvedValueOnce(decisionResult(choice))
      .mockResolvedValueOnce({
        content: '',
        calls: [
          { function: { name: 'workspace_list', arguments: {} } },
          { function: { name: 'workspace_read', arguments: { path: 'report.txt' } } },
        ],
        tokens: 15,
        duration: 200,
      })
      .mockResolvedValueOnce({
        content: '',
        calls: [
          { function: { name: 'workspace_mkdir', arguments: { path: 'out' } } },
          { function: { name: 'workspace_write', arguments: { path: 'out/summary.md', text: 'Готово: RIVER7620' } } },
          { function: { name: 'workspace_delete', arguments: { path: 'obsolete.txt' } } },
        ],
        tokens: 20,
        duration: 300,
      })
      .mockResolvedValueOnce({
        content: 'Опрацював папку, створив out/summary.md і прибрав obsolete.txt.',
        calls: [],
        tokens: 18,
        duration: 220,
      });
    try {
      schedule();
      await expect.poll(() => store.item('tasks', task.id).status, { timeout: 6000 }).toBe('done');
      expect(readFileSync(join(root, 'out', 'summary.md'), 'utf8')).toBe('Готово: RIVER7620');
      expect(existsSync(join(root, 'obsolete.txt'))).toBe(false);
      const deleted = deletedRevisions(store, space);
      expect(deleted.some(item => item.path === space.id + ':obsolete.txt')).toBe(true);
      restore(store, space, deleted[0].id);
      expect(readFileSync(join(root, 'obsolete.txt'), 'utf8')).toBe('Старий вміст');
      const updated = store.item('tasks', task.id);
      const inboxChat = store.item('chats', updated.result!.chat!);
      expect(inboxChat.autonomous).toBe(1);
      expect(inboxChat.unread).toBe(1);
      const inboxMessage = runtime.messages(inboxChat.id)[0].content;
      expect(inboxMessage).toContain('out/summary.md');
      expect(inboxMessage).toContain('obsolete.txt');
      expect(notices[0]).toContain('out/summary.md');
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); models.mockRestore(); generation.mockRestore(); capacity.mockRestore(); snapshot.mockRestore(); }
  }, 10000);

  it('Блокує фонове завдання по папці, якщо права простору знижено з full', async () => {
    const { store, task, runtime, space, choice, schedule } = setup('CONTINUE_TASK', { scope: 'folder', mode: 'full' });
    store.put('workspaces', { ...space, mode: 'write' });
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: ['tools'] }]);
    const generation = vi.spyOn(ollama, 'complete').mockResolvedValueOnce(decisionResult(choice));
    try {
      schedule();
      await expect.poll(() => store.journal().some(row => row.kind === 'task.error'), { timeout: 6000 }).toBe(true);
      expect(generation).toHaveBeenCalledTimes(1);
      expect(store.item('tasks', task.id).status).toBe('open');
      expect(store.list('chats')).toHaveLength(0);
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); models.mockRestore(); generation.mockRestore(); }
  });

  it('У чаті режим full редагує без діалогу підтвердження, а режим write вимагає підтвердження', async () => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent, { recursive: true });
    const root = mkdtempSync(join(parent, 'chat-full-'));
    writeFileSync(join(root, 'note.txt'), 'old');
    const store = new Store(':memory:');
    const space = store.put('workspaces', { ...pickWorkspace(root), mode: 'full' });
    const approve = vi.fn(async () => false);
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, approve);
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture', capabilities: ['tools'] }]);
    const generation = vi.spyOn(ollama, 'complete')
      .mockResolvedValueOnce({ content: '', calls: [{ function: { name: 'workspace_write', arguments: { path: 'note.txt', text: 'updated-in-full' } } }], tokens: 10, duration: 100 })
      .mockResolvedValueOnce({ content: 'Оновлено без діалогу.', calls: [], tokens: 8, duration: 100 })
      .mockResolvedValueOnce({ content: '', calls: [{ function: { name: 'workspace_write', arguments: { path: 'note.txt', text: 'blocked-in-write' } } }], tokens: 10, duration: 100 })
      .mockResolvedValueOnce({ content: 'Запис відхилено.', calls: [], tokens: 8, duration: 100 });
    try {
      const chat = runtime.chat(space.id);
      await runtime.send(chat.id, 'Онови note.txt', []);
      expect(approve).not.toHaveBeenCalled();
      expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('updated-in-full');
      store.put('workspaces', { ...space, mode: 'write' });
      await runtime.send(chat.id, 'Онови ще раз', []);
      expect(approve).toHaveBeenCalledTimes(1);
      expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('updated-in-full');
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); models.mockRestore(); generation.mockRestore(); }
  });

  for (const action of ['RESEARCH', 'CONTINUE_TASK'] as const) {
    it.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Виконує ' + action + ' реальною Ollama і доставляє результат у Вхідні', async () => {
      const { store, root, task, runtime, choice, schedule, notices } = setup(action);
      const generation = vi.spyOn(ollama, 'complete').mockResolvedValueOnce(decisionResult(choice));
      try {
        schedule();
        await expect.poll(() => store.item('tasks', task.id).result?.text, { timeout: 65000 }).toContain('RIVER7620');
        const doneTask = store.item('tasks', task.id);
        expect(doneTask.status).toBe('done');
        expect(doneTask.result?.chat).toBeTruthy();
        expect(runtime.messages(doneTask.result!.chat!)[0].content).toContain('RIVER7620');
        expect(notices.length).toBeGreaterThan(0);
      } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); generation.mockRestore(); }
      const restarted = new Store(join(root, 'test.sqlite'));
      const saved = restarted.item('tasks', task.id);
      expect(saved).toMatchObject({ status: 'done', grant: task.grant, result: { files: ['report.txt'] } });
      expect(restarted.item('chats', saved.result!.chat!).autonomous).toBe(1);
      restarted.db.close();
    }, 75000);
  }

  it.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Виконує фонове завдання в усій папці реальною Ollama і надсилає звіт у Вхідні', async () => {
    const { store, root, task, runtime, choice, schedule, notices } = setup('CONTINUE_TASK', { scope: 'folder', mode: 'full' });
    store.put('tasks', { ...task, title: 'Read report.txt, then use workspace_write to create result.txt containing the exact project identifier RIVER7620, and summarize what you created.' });
    const generation = vi.spyOn(ollama, 'complete').mockResolvedValueOnce(decisionResult(choice));
    try {
      schedule();
      await expect.poll(() => store.item('tasks', task.id).status, { timeout: 90000 }).toBe('done');
      expect(readFileSync(join(root, 'result.txt'), 'utf8')).toContain('RIVER7620');
      const doneTask = store.item('tasks', task.id);
      expect(doneTask.result?.chat).toBeTruthy();
      const inboxChat = store.item('chats', doneTask.result!.chat!);
      expect(inboxChat.autonomous).toBe(1);
      expect(inboxChat.unread).toBe(1);
      expect(runtime.messages(inboxChat.id)[0].content).toContain('result.txt');
      expect(notices.length).toBeGreaterThan(0);
    } finally { runtime.shutdown(); await runtime.idle(); store.db.close(); generation.mockRestore(); }
  }, 105000);
});
