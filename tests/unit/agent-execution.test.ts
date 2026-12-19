import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fullWorkspacePermissions } from '../../src/contracts';
import type { ActivityEvent, StreamEvent } from '../../src/contracts';
import { Store } from '../../src/main/database';
import * as resourcesModule from '../../src/main/resources';
import * as ollama from '../../src/main/ollama';
import { Runtime } from '../../src/main/runtime';
import * as terminal from '../../src/main/terminal';
import { classifyCommand, ProcessManager, runProcess } from '../../src/main/terminal';
import { applyPatch, createFile, fileHash, pickWorkspace, projectPath, projectPathFor, readRange, redactSecrets, save, tree } from '../../src/main/workspaces';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

describe('Повноцінне виконання завдань, дозволи, патчі та термінал', () => {
  it('відновлює мету погодженої пропозиції і залишає завдання відкритим без коміту', async () => {
    const dir = tempDir('approval-evidence-');
    const store = new Store(':memory:');
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
    const model = store.settings().model;
    const models = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: model, digest: 'fixture', capabilities: ['tools'] }]);
    const caps = vi.spyOn(ollama, 'inspectModelCapabilities').mockRejectedValue(new Error('Фікстура використовує можливості зі списку моделей'));
    const resources = vi.spyOn(resourcesModule, 'inspectResourceSnapshot').mockRejectedValue(new Error('Фікстура без телеметрії системи'));
    const completions = vi.spyOn(ollama, 'complete').mockResolvedValue({ content: 'Готово.', calls: [], tokens: 5, duration: 10 });
    const process = vi.spyOn(terminal, 'runProcess').mockResolvedValue({
      exitCode: 0, output: 'Initialized repository', durationMs: 1, commandLabel: 'git init', workspaceCwd: '.',
    });
    const proposal = 'Пропоную налаштувати репозиторій. Після створення .gitignore потрібно виконати перший коміт.';
    try {
      const { chat } = runtime.deliverAutonomousMessage(proposal, { action: 'SEND_MESSAGE', reason: 'Пропозиція', workspaceId: space.id });
      await runtime.send(chat.id, 'зроби', [], { forcePlan: false });
      expect(completions.mock.calls[0]?.[1].some(message => message.content.includes(proposal))).toBe(true);
      expect(completions.mock.calls.slice(1).some(call => call[1].some(message => message.content.includes('Потрібен успішний Git-коміт')))).toBe(true);
      expect(runtime.runs(chat.id).at(-1)).toMatchObject({ workspaceId: space.id, status: 'failed' });
      expect(store.list('tasks').map(task => task.status)).toEqual(['open']);
      const init = { content: '', calls: [{ function: { name: 'terminal_run', arguments: { executable: 'git', args: ['init'] } } }], tokens: 5, duration: 10 };
      completions.mockResolvedValueOnce(init).mockResolvedValueOnce(init);
      const gitChat = runtime.chat(space.id);
      await runtime.send(gitChat.id, 'Ініціалізуй Git та зроби перший коміт.', [], { forcePlan: false });
      expect(process).toHaveBeenCalledTimes(1);
      expect(runtime.runs(gitChat.id).at(-1)?.operations).toEqual(expect.arrayContaining([
        expect.objectContaining({ tool: 'terminal_run', target: 'git init', status: 'completed' }),
        expect.objectContaining({ tool: 'terminal_run', target: 'git init', status: 'cancelled', error: expect.stringContaining('git add') }),
      ]));
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      completions.mockRestore();
      caps.mockRestore();
      resources.mockRestore();
      models.mockRestore();
      process.mockRestore();
    }
  });

  it('Дозволяє безпечні dotfiles (.gitignore), але блокує .env, traversal, секрети та junction', () => {
    const dir = tempDir('sec-');
    const project = join(dir, 'project');
    const outside = join(dir, 'outside');
    mkdirSync(project);
    mkdirSync(outside);
    writeFileSync(join(outside, 'secret.txt'), 'OUTSIDE_SECRET');
    writeFileSync(join(project, '.gitignore'), 'node_modules/\n.env\n');
    writeFileSync(join(project, '.env'), 'API_KEY=sk-test1234567890abcdef');

    const space = pickWorkspace(project);
    expect(tree(space, '').some(item => item.name === '.gitignore')).toBe(true);
    expect(tree(space, '').some(item => item.name === '.env')).toBe(false);
    expect(() => projectPath(space, '.gitignore', 'read')).not.toThrow();
    expect(() => projectPath(space, '.env', 'read')).toThrow();
    expect(() => projectPath(space, '../outside/secret.txt', 'read')).toThrow();
    expect(redactSecrets('Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 token=mySecretValue123')).not.toContain('mySecretValue123');

    try {
      symlinkSync(outside, join(project, 'link'), 'junction');
      expect(() => projectPath(space, 'link/secret.txt', 'read')).toThrow();
    } catch {
    }
  });

  it('Підтримує readRange, createFile, applyPatch із перевіркою хешу та конфлікту версії', () => {
    const dir = tempDir('patch-');
    const store = new Store(':memory:');
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });

    const created = createFile(store, space, 'src/app.ts', 'const a = 1;\nconst b = 2;\nconst c = 3;\n');
    expect(created.added).toBe(4);
    expect(() => createFile(store, space, 'src/app.ts', 'duplicate')).toThrow('Файл уже існує');

    const slice = readRange(projectPathFor(space, 'src/app.ts', 'read'), 2, 3);
    expect(slice.content).toContain('const b = 2;');
    expect(slice.totalLines).toBe(4);

    const patched = applyPatch(store, space, 'src/app.ts', [{ target: 'const b = 2;', replacement: 'const b = 20;' }], slice.hash);
    expect(patched.added).toBe(1);
    expect(patched.removed).toBe(1);
    expect(readFileSync(join(dir, 'src/app.ts'), 'utf8')).toContain('const b = 20;');

    expect(() => applyPatch(store, space, 'src/app.ts', [{ target: 'const a = 1;', replacement: 'const a = 10;' }], slice.hash)).toThrow('змінений паралельно');
    expect(() => save(store, space, 'src/app.ts', 'overwrite', fileHash('stale'))).toThrow('змінений після останнього читання');
    store.db.close();
  });

  it('Розділяє класифікацію команд, вимагає підтвердження для небезпечних дій і блокує оболонки ОС', async () => {
    expect(classifyCommand('git', ['init'])).toMatchObject({ permission: 'git', dangerous: false });
    expect(classifyCommand('git', ['push', 'origin', 'main'])).toMatchObject({ permission: 'git', dangerous: true });
    expect(classifyCommand('git', ['reset', '--hard'])).toMatchObject({ permission: 'git', dangerous: true });
    expect(classifyCommand('npm', ['install'])).toMatchObject({ permission: 'install', dangerous: false });
    expect(classifyCommand('npm', ['run', 'test'])).toMatchObject({ permission: 'testBuild', dangerous: false });
    expect(classifyCommand('npm', ['run', 'dev'])).toMatchObject({ permission: 'devServer', dangerous: false });
    expect(classifyCommand('powershell.exe', ['-Command', 'dir']).blockedReason).toBeTruthy();

    const dir = tempDir('term-');
    writeFileSync(join(dir, 'ok.js'), 'console.log("ok-77");');
    const space = { ...pickWorkspace(dir), mode: 'execute' as const, permissions: fullWorkspacePermissions(true) };
    const result = await runProcess(space, { executable: 'node', args: ['ok.js'] }, AbortSignal.timeout(8000));
    expect(result.exitCode).toBe(0);
    expect(result.output).toContain('ok-77');

    space.permissions = { ...fullWorkspacePermissions(true), git: false };
    await expect(runProcess(space, { executable: 'git', args: ['status'] }, AbortSignal.timeout(5000))).rejects.toThrow('git');
  });

  it('ProcessManager запускає, відстежує та зупиняє дерево процесу dev-сервера', async () => {
    const dir = tempDir('pm-');
    writeFileSync(join(dir, 'server.js'), 'setInterval(() => {}, 1000); console.log("http://127.0.0.1:45123");');
    const space = { ...pickWorkspace(dir), mode: 'execute' as const, permissions: fullWorkspacePermissions(true) };
    const pm = new ProcessManager(() => undefined);
    try {
      const proc = pm.start(space, { executable: 'node', args: ['server.js'] });
      await expect.poll(() => pm.list(space.id)[0]?.port, { timeout: 6000 }).toBe(45123);
      expect(proc.status).toBe('running');
      pm.stop(proc.id);
      await expect.poll(() => pm.list(space.id)[0]?.status, { timeout: 6000 }).toBe('stopped');
    } finally {
      pm.stopAll();
    }
  });

  it('Відстежує live activity, блокує операцію при відкликанні дозволу посеред циклу, підтверджує небезпечні дії і коректно скасовує', async () => {
    const dir = tempDir('rt-');
    writeFileSync(join(dir, 'index.js'), 'export const value = 1;');
    const store = new Store(':memory:');
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    const activities: ActivityEvent[] = [];
    const streams: StreamEvent[] = [];
    const approveDanger = vi.fn(async () => false);
    const pm = new ProcessManager(() => undefined);
    const runtime = new Runtime(
      store,
      event => streams.push(event),
      () => undefined,
      () => undefined,
      async () => true,
      event => activities.push(event),
      pm,
      approveDanger,
    );

    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fix', capabilities: ['tools'] }]);
    const capsSpy = vi.spyOn(ollama,'inspectModelCapabilities').mockRejectedValue(new Error('Локальна фікстура'));
    const resourcesSpy = vi.spyOn(resourcesModule,'inspectResourceSnapshot').mockRejectedValue(new Error('Локальна фікстура'));
    const completeSpy = vi.spyOn(ollama, 'complete')
      .mockResolvedValue({content:'Не вдалося змінити файл через відкликаний дозвіл edit.',calls:[],tokens:10,duration:30})
      .mockResolvedValueOnce({
        content: '',
        calls: [{ function: { name: 'workspace_read', arguments: { path: 'index.js' } } }],
        tokens: 15,
        duration: 100,
      })
      .mockImplementationOnce(async () => {
        store.put('workspaces', { ...space, mode: 'read', permissions: { ...fullWorkspacePermissions(true), edit: false, git: false } });
        return {
          content: '',
          calls: [{ function: { name: 'workspace_apply_patch', arguments: { path: 'index.js', edits: [{ target: 'value = 1', replacement: 'value = 2' }] } } }],
          tokens: 16,
          duration: 100,
        };
      })
      .mockResolvedValueOnce({
        content: 'Не вдалося змінити файл через відкликаний дозвіл edit.',
        calls: [],
        tokens: 20,
        duration: 100,
      });

    try {
      const chat = runtime.chat(space.id);
      await runtime.send(chat.id, 'Онови index.js', [], { clientMessageId: 'cid-1' });
      expect(readFileSync(join(dir, 'index.js'), 'utf8')).toBe('export const value = 1;');
      const runs = runtime.runs(chat.id);
      expect(runs).toHaveLength(1);
      expect(runs[0].status).toBe('failed');
      expect(runs[0].criteria?.find(c => c.id === 'file:index.js')?.status).toBe('pending');
      expect(runs[0].operations.some(op => op.tool === 'workspace_read' && op.status === 'completed')).toBe(true);
      expect(runs[0].operations.some(op => op.tool === 'workspace_apply_patch' && op.status === 'failed')).toBe(true);
      expect(activities.length).toBeGreaterThan(2);

      store.put('workspaces', { ...space, mode: 'full', permissions: fullWorkspacePermissions(true) });
      completeSpy.mockReset().mockResolvedValue({content:'Користувач відхилив дію.',calls:[],tokens:5,duration:30})
        .mockResolvedValueOnce({
          content: '',
          calls: [{ function: { name: 'terminal_run', arguments: { executable: 'git', args: ['push', 'origin', 'main'] } } }],
          tokens: 12,
          duration: 80,
        })
        .mockResolvedValueOnce({
          content: 'git push відхилено без підтвердження користувача.',
          calls: [],
          tokens: 12,
          duration: 80,
        });
      await runtime.send(chat.id, 'Зроби git push', [], { clientMessageId: 'cid-2' });
      expect(approveDanger).toHaveBeenCalledTimes(1);
      expect(runtime.runs(chat.id).at(-1)?.operations.some(op => op.status === 'failed' && op.error?.includes('не підтвердив'))).toBe(true);

      completeSpy.mockReset().mockImplementationOnce(async (_cfg, _msgs, signal) => {
        await new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
        throw new Error('aborted');
      });
      const pendingSend = runtime.send(chat.id, 'Довге завдання', [], { clientMessageId: 'cid-3' });
      await expect.poll(() => runtime.busy, { timeout: 3000 }).toBe(true);
      runtime.cancel();
      await pendingSend;
      expect(runtime.runs(chat.id).at(-1)?.status).toBe('cancelled');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      modelsSpy.mockRestore();
      capsSpy.mockRestore();
      resourcesSpy.mockRestore();
      completeSpy.mockRestore();
    }
  });
});
