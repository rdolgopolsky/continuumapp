import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { permissionsForMode } from '../../src/contracts';
import { ChatLifecycle } from '../../src/main/chat-lifecycle';
import { createCore } from '../../src/main/core';
import type { Host } from '../../src/main/core';
import { Store } from '../../src/main/database';
import { addMemory, retrieve } from '../../src/main/memory';
import * as ollama from '../../src/main/ollama';
import { ProjectService, resolveChatEffectiveMemoryScope, resolveEffectiveChatPermissions } from '../../src/main/projects';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function headlessHost(directory: string, pickQueue: string[][] = []): Host {
  return {
    directory,
    publish: () => undefined,
    notify: () => undefined,
    clearNotifications: () => undefined,
    confirm: async () => true,
    pick: async () => pickQueue.shift() ?? [],
    exportFile: async () => true,
    directPaths: true,
  };
}

describe('Project Management, Memory Isolation, Attachments & Permissions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('створює проєкт без папки, оновлює налаштування, керує ресурсами та архівуванням', () => {
    const dir = tempDir('proj-crud-');
    const notePath = join(dir, 'spec.md');
    writeFileSync(notePath, '# Project Spec\nRule 1');

    const store = new Store(join(dir, 'continuum.sqlite'));
    const projects = new ProjectService(store, new ChatLifecycle(store));

    try {
      const created = projects.create({
        name: 'Аналітичний проєкт',
        description: 'Без прив’язаної папки',
        instructions: 'Завжди відповідай структуровано',
        memoryScope: 'project_only',
      });
      expect(created.workspaceIds).toEqual([]);
      expect(created.defaultPermissionPreset).toBe('none');

      const withResource = projects.addResource(created.id, notePath);
      expect(withResource.resources?.length).toBe(1);
      expect(withResource.resources?.[0].kind).toBe('text');
      expect(store.list('workspaces').length).toBe(0);

      const archived = projects.update({ id: created.id, archived: true });
      expect(archived.archivedAt).toBeTypeOf('number');
      expect(projects.list(false)).toHaveLength(0);
      expect(projects.list(true)).toHaveLength(1);

      expect(() => projects.createChatInProject(created.id, { fallbackModel: 'qwen' })).toThrow();

      const restored = projects.update({ id: created.id, archived: false });
      expect(restored.archivedAt).toBeUndefined();
      const chat = projects.createChatInProject(created.id, { fallbackModel: 'qwen' });
      expect(chat.projectId).toBe(created.id);
    } finally {
      store.db.close();
    }
  });

  it('видаляє проєкт у режимах keep_chats і delete_chats та переносить чати зі збереженням ідентичності й ізоляцією просторів', async () => {
    const dir = tempDir('proj-move-del-');
    const folderA = join(dir, 'folderA');
    const folderB = join(dir, 'folderB');
    mkdirSync(folderA, { recursive: true });
    mkdirSync(folderB, { recursive: true });

    const store = new Store(join(dir, 'continuum.sqlite'));
    let lockedChatId = '';
    const lifecycle = new ChatLifecycle(store);
    const projects = new ProjectService(store, lifecycle, id => id === lockedChatId);

    try {
      const wsA = store.put('workspaces', {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        name: 'A',
        root: folderA,
        directory: 1,
        mode: 'full',
        background: 0,
      });
      const wsB = store.put('workspaces', {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'B',
        root: folderB,
        directory: 1,
        mode: 'read',
        background: 0,
      });

      const projA = projects.create({ name: 'Проєкт A', workspaceId: wsA.id, defaultPermissionPreset: 'full', confirmFullAccess:true });
      const projB = projects.create({ name: 'Проєкт B', workspaceId: wsB.id, defaultPermissionPreset: 'read_only' });
      const chat = projects.createChatInProject(projA.id, { fallbackModel: 'alpha:latest' });
      store.put('messages', {
        id: '33333333-3333-4333-8333-333333333333',
        chat: chat.id,
        role: 'user',
        content: 'Історія повідомлень зберігається',
        created: Date.now(),
        status: 'sent',
      });

      lockedChatId = chat.id;
      expect(() => projects.moveChat({ chatId: chat.id, projectId: projB.id })).toThrow();
      lockedChatId = '';

      const movedMismatch = projects.moveChat({ chatId: chat.id, projectId: projB.id, workspaceAction: 'keep' });
      expect(movedMismatch.workspaceMismatch).toBe(true);
      expect(movedMismatch.chat.id).toBe(chat.id);
      expect(movedMismatch.chat.projectId).toBe(projB.id);
      expect(movedMismatch.chat.permissionPolicy?.preset).toBe('none');
      expect(store.list('messages').some(m => m.chat === chat.id)).toBe(true);

      await projects.deleteProject({ id: projB.id, mode: 'keep_chats' });
      const detached = store.item('chats', chat.id);
      expect(detached.projectId).toBeNull();
      expect(store.find('projects', projB.id)).toBeUndefined();

      const projC = projects.create({ name: 'Проєкт C' });
      const chatInC = projects.createChatInProject(projC.id, { fallbackModel: 'alpha:latest' });
      await projects.deleteProject({ id: projC.id, mode: 'delete_chats' });
      expect(store.find('chats', chatInC.id)).toBeUndefined();
    } finally {
      store.db.close();
    }
  });

  it('ізолює пам’ять між проєктами, звичайними чатами, тимчасовими чатами і архівом та дотримується memoryScope', async () => {
    vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    const dir = tempDir('proj-mem-');
    const store = new Store(join(dir, 'continuum.sqlite'));
    const projects = new ProjectService(store, new ChatLifecycle(store));

    try {
      const p1 = projects.create({ name: 'P1', memoryScope: 'project_only' });
      const p2 = projects.create({ name: 'P2', memoryScope: 'global_and_project' });
      const p3 = projects.create({ name: 'P3', memoryScope: 'none' });

      addMemory(store, 'Семантична', 'GLOBAL_FACT_ALPHA', 'Користувач');
      addMemory(store, 'Проєктна', 'P1_SECRET_BRAVO', 'Користувач', '', '', undefined, p1.id);
      addMemory(store, 'Проєктна', 'P2_SECRET_CHARLIE', 'Користувач', '', '', undefined, p2.id);

      const signal = new AbortController().signal;

      const p1Results = await retrieve(store, 'SECRET FACT', null, signal, false, { projectId: p1.id, scope: p1.memoryScope });
      expect(p1Results.map(m => m.text)).toEqual(['P1_SECRET_BRAVO']);

      const p2Results = await retrieve(store, 'SECRET FACT', null, signal, false, { projectId: p2.id, scope: p2.memoryScope });
      const p2Texts = p2Results.map(m => m.text);
      expect(p2Texts).toContain('P2_SECRET_CHARLIE');
      expect(p2Texts).toContain('GLOBAL_FACT_ALPHA');
      expect(p2Texts).not.toContain('P1_SECRET_BRAVO');

      const p3Results = await retrieve(store, 'SECRET FACT', null, signal, false, { projectId: p3.id, scope: p3.memoryScope });
      expect(p3Results).toEqual([]);

      const ordinaryResults = await retrieve(store, 'SECRET FACT', null, signal);
      expect(ordinaryResults.map(m => m.text)).toEqual(['GLOBAL_FACT_ALPHA']);

      const tempChat = projects.createChatInProject(p2.id, { temporary: true, fallbackModel: 'qwen' });
      const tempScope = resolveChatEffectiveMemoryScope(tempChat, p2);
      expect(tempScope.canWrite).toBe(false);
    } finally {
      store.db.close();
    }
  });

  it('pick-attachments додає PNG/WebP/текст без створення Workspace і безпечно мігрує legacy attachment-записи', async () => {
    const dir = tempDir('proj-attach-');
    const pngPath = join(dir, 'shot.png');
    const webpPath = join(dir, 'shot.webp');
    const txtPath = join(dir, 'readme.txt');
    const folderPath = join(dir, 'real-repo');
    mkdirSync(folderPath, { recursive: true });
    writeFileSync(pngPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
    writeFileSync(webpPath, Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAQAcJaQAA3AA/v3AgAA=', 'base64'));
    writeFileSync(txtPath, 'Text attachment content');

    const core = createCore(headlessHost(dir, [[pngPath, webpPath, txtPath]]));
    try {
      const picked = await (core.invoke('pick-attachments', undefined) as Promise<Array<{ path: string; name: string }>>);
      expect(picked).toHaveLength(3);
      const afterAttachState = core.invoke('state', undefined) as { workspaces: unknown[] };
      expect(afterAttachState.workspaces).toHaveLength(0);

      const explicitFile = core.invoke('pick-path', { kind: 'files', paths: [txtPath] }) as Array<{ id: string }>;
      const realFolder = core.invoke('pick-path', { kind: 'folder', paths: [folderPath] }) as Array<{ id: string }>;

      const proj = core.invoke('create-project', { name: 'Фільтрація папок' }) as { id: string };
      expect(() => core.invoke('project-workspace', {
        projectId: proj.id,
        workspaceId: explicitFile[0].id,
        action: 'attach',
      })).toThrow();

      const legacyImgPath = join(dir, 'legacy-note.png');
      writeFileSync(legacyImgPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'));
      await core.close();

      const rawStore = new Store(join(dir, 'continuum.sqlite'));
      const legacyChat = rawStore.put('chats', {
        id: '77777777-7777-4777-8777-777777777777',
        title: 'Чат із вкладенням',
        created: Date.now(),
        autonomous: 0,
        unread: 0,
        workspace: '',
      });
      const legacyWs = rawStore.put('workspaces', {
        id: '88888888-8888-4888-8888-888888888888',
        name: 'legacy-note.png',
        root: legacyImgPath,
        directory: 0,
        mode: 'read',
        background: 0,
      });
      rawStore.put('messages', {
        id: '99999999-9999-4999-8999-999999999999',
        chat: legacyChat.id,
        role: 'user',
        content: `Вкладення ${legacyImgPath}\nПеревір файл`,
        created: Date.now(),
      });
      rawStore.db.close();

      const reopenedCore = createCore(headlessHost(dir));
      try {
        const audit = reopenedCore.invoke('legacy-workspace-audit', undefined) as Array<{ workspaceId: string; kind: string }>;
        expect(audit.some(r => r.workspaceId === explicitFile[0].id && r.kind === 'explicit_file')).toBe(true);
        expect(audit.some(r => r.workspaceId === realFolder[0].id && r.kind === 'folder')).toBe(true);
        expect(audit.some(r => r.workspaceId === legacyWs.id)).toBe(false);

        const migratedState = reopenedCore.invoke('migrate-legacy-workspaces', { hideAttachmentWorkspaceIds: [legacyWs.id] }) as {
          workspaces: Array<{ id: string }>;
        };
        expect(migratedState.workspaces.map(w => w.id)).toContain(realFolder[0].id);
        expect(migratedState.workspaces.map(w => w.id)).not.toContain(legacyWs.id);

        reopenedCore.invoke('migrate-legacy-workspaces', { hideAttachmentWorkspaceIds: [legacyWs.id] });
        const auditSecond = reopenedCore.invoke('legacy-workspace-audit', undefined) as Array<{ workspaceId: string }>;
        expect(auditSecond.some(r => r.workspaceId === legacyWs.id)).toBe(false);
      } finally {
        await reopenedCore.close();
      }
    } finally {
      try {
        await core.close();
      } catch {
      }
    }
  });

  it('підтримує всі 5 пресетів дозволів чату, перетин із workspace, блокує тихе розширення та дозволяє миттєве відкликання', () => {
    const dir = tempDir('proj-perms-');
    const wsDir = join(dir, 'repo');
    mkdirSync(wsDir, { recursive: true });
    const store = new Store(join(dir, 'continuum.sqlite'));
    const projects = new ProjectService(store, new ChatLifecycle(store));

    try {
      const ws = store.put('workspaces', {
        id: '44444444-4444-4444-8444-444444444444',
        name: 'Repo',
        root: wsDir,
        directory: 1,
        mode: 'read',
        permissions: permissionsForMode('read', true),
        background: 0,
      });
      const chat = store.put('chats', {
        id: '55555555-5555-4555-8555-555555555555',
        title: 'Чат прав',
        created: Date.now(),
        autonomous: 0,
        unread: 0,
        workspace: ws.id,
      });

      const noneChat = projects.setChatPermissions({ chatId: chat.id, preset: 'none' });
      expect(resolveEffectiveChatPermissions(noneChat, ws).read).toBe(false);

      const readChat = projects.setChatPermissions({ chatId: chat.id, preset: 'read_only' });
      expect(resolveEffectiveChatPermissions(readChat, ws).read).toBe(true);
      expect(resolveEffectiveChatPermissions(readChat, ws).edit).toBe(false);

      const askChat = projects.setChatPermissions({ chatId: chat.id, preset: 'ask' });
      expect(resolveEffectiveChatPermissions(askChat, ws).read).toBe(true);
      expect(resolveEffectiveChatPermissions(askChat, ws).edit).toBe(false);

      expect(() => projects.setChatPermissions({
        chatId: chat.id,
        preset: 'custom',
        permissions: { ...permissionsForMode('read', true), edit: true },
      })).toThrow();

      expect(() => projects.setChatPermissions({
        chatId: chat.id,
        preset: 'full',
      })).toThrow();

      const fullGranted = projects.setChatPermissions({
        chatId: chat.id,
        preset: 'full',
        grantWorkspace: true,
      });
      const latestWs = store.item('workspaces', ws.id);
      expect(resolveEffectiveChatPermissions(fullGranted, latestWs).terminal).toBe(true);

      const customSubset = projects.setChatPermissions({
        chatId: chat.id,
        preset: 'custom',
        permissions: { ...permissionsForMode('read', true), edit: true, delete: false },
      });
      const effCustom = resolveEffectiveChatPermissions(customSubset, latestWs);
      expect(effCustom.edit).toBe(true);
      expect(effCustom.delete).toBe(false);

      const revoked = projects.setChatPermissions({ chatId: chat.id, preset: 'none' });
      expect(resolveEffectiveChatPermissions(revoked, latestWs).edit).toBe(false);
    } finally {
      store.db.close();
    }
  });
});
