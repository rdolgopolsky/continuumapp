import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCore } from '../../src/main/core';
import type { Host } from '../../src/main/core';
import { Store } from '../../src/main/database';
import type { ExecutionPlan, LegacyWorkspaceClassification, PickedFolderPreview, Project, State, Workspace } from '../../src/contracts';

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const WEBP_1PX = 'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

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

function makePlan(id: string, chatId: string, workspaceId: string, status: ExecutionPlan['status']): ExecutionPlan {
  const now = Date.now();
  return {
    id,
    chatId,
    messageId: '22222222-2222-4222-8222-222222222222',
    runId: 'run-test-1',
    workspaceId,
    originalPrompt: 'Перевірка плану',
    requirements: [],
    acceptanceCriteria: [],
    status,
    stages: [],
    checkpoints: [],
    decisions: [],
    modifiedFiles: [],
    irreversibleActions: [],
    metrics: {
      startedAt: now - 1000,
      elapsedMs: 1000,
      promptTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      modelCalls: 1,
      toolCalls: 0,
      compactions: 0,
      retries: 0,
      lastContextWindow: 4096,
      lastPromptTokens: 10,
    },
    budgets: {
      maxTaskSeconds: 60,
      maxTaskTokens: 4096,
      maxToolCalls: 8,
      maxStageRetries: 1,
      maxModelCalls: 4,
    },
    updatedAt: now,
  };
}

describe('Project Creation UX, Folder Selection & Legacy Attachment Migration (20 Checks)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1-4. створює проєкт без папки, напряму вибирає нову папку без попереднього Workspace і повторно використовує наявну папку без дублювання й ескалації прав', async () => {
    const dir = tempDir('pcm-create-');
    const folderNew = join(dir, 'fresh-repo');
    mkdirSync(folderNew, { recursive: true });
    writeFileSync(join(folderNew, 'README.md'), '# Fresh Repo');

    const core = createCore(headlessHost(dir, [[folderNew]]));
    try {
      const noFolderProject = core.invoke('create-project', {
        name: 'Без папки',
        description: 'Чистий контекст',
      }) as Project;
      const noFolderState = core.invoke('state', undefined) as State;
      expect(noFolderProject.workspaceIds).toEqual([]);
      expect(noFolderProject.defaultPermissionPreset).toBe('none');
      expect(noFolderState.workspaces).toHaveLength(0);

      const preview = await (core.invoke('pick-project-folder', undefined) as Promise<PickedFolderPreview | null>);
      expect(preview).not.toBeNull();
      expect(preview!.name).toBe('fresh-repo');
      expect(preview!.existingWorkspaceId).toBeUndefined();
      expect((core.invoke('state', undefined) as State).workspaces).toHaveLength(0);

      const withFolderProject = core.invoke('create-project', {
        name: 'Проєкт з новою папкою',
        folderPath: preview!.path,
        defaultPermissionPreset: 'read_only',
      }) as Project;
      const withFolderState = core.invoke('state', undefined) as State;
      expect(withFolderState.workspaces).toHaveLength(1);
      const createdWs = withFolderState.workspaces[0];
      expect(createdWs.directory).toBe(1);
      expect(createdWs.origin).toBe('project_folder');
      expect(createdWs.mode).toBe('read');

      expect(withFolderProject.workspaceIds).toEqual([createdWs.id]);
      expect(withFolderProject.defaultPermissionPreset).toBe('read_only');

      const previewExisting = core.invoke('inspect-project-folder', folderNew) as PickedFolderPreview;
      expect(previewExisting.existingWorkspaceId).toBe(createdWs.id);
      expect(previewExisting.existingMode).toBe('read');

      const reusedProject = core.invoke('create-project', {
        name: 'Другий проєкт у тій самій папці',
        folderPath: folderNew,
        defaultPermissionPreset: 'full',
        confirmFullAccess: true,
      }) as Project;
      const reusedState = core.invoke('state', undefined) as State;
      expect(reusedState.workspaces).toHaveLength(1);
      expect(reusedState.workspaces[0].mode).toBe('read');
      expect(reusedProject.workspaceIds).toEqual([createdWs.id]);
    } finally {
      await core.close();
    }
  });

  it('5-7 & 15. скасування вибору папки, невалідний шлях, непідтверджений full або збій під час createProject не залишають сиротинних Workspace', async () => {
    const dir = tempDir('pcm-rollback-');
    const folderA = join(dir, 'rollback-folder');
    const fileA = join(dir, 'not-a-folder.txt');
    mkdirSync(folderA, { recursive: true });
    writeFileSync(fileA, 'content');

    const core = createCore(headlessHost(dir, [[], [fileA]]));
    try {
      const cancelled = await (core.invoke('pick-project-folder', undefined) as Promise<PickedFolderPreview | null>);
      expect(cancelled).toBeNull();
      expect((core.invoke('state', undefined) as State).workspaces).toHaveLength(0);
      expect((core.invoke('state', undefined) as State).projects).toHaveLength(0);

      await expect(core.invoke('pick-project-folder', undefined)).rejects.toThrow();
      expect(() => core.invoke('inspect-project-folder', fileA)).toThrow();
      expect(() => core.invoke('inspect-project-folder', 'relative/path')).toThrow();

      expect(() => core.invoke('create-project', {
        name: 'Без підтвердження full',
        folderPath: folderA,
        defaultPermissionPreset: 'full',
        confirmFullAccess: false,
      })).toThrow();
      expect((core.invoke('state', undefined) as State).workspaces).toHaveLength(0);
      expect((core.invoke('state', undefined) as State).projects).toHaveLength(0);

      expect(() => core.invoke('create-project', {
        name: '   ',
        folderPath: folderA,
        defaultPermissionPreset: 'read_only',
      })).toThrow();
      expect((core.invoke('state', undefined) as State).workspaces).toHaveLength(0);
      expect((core.invoke('state', undefined) as State).projects).toHaveLength(0);
    } finally {
      await core.close();
    }
  });

  it('8, 10, 13, 14, 18-20. точно мігрує застарілі вкладення зображень і документів, зберігає Vision, активні плани, файли на диску та персистентність після рестарту', async () => {
    const dir = tempDir('pcm-migration-');
    const diskFiles = [
      join(dir, 'cf4f0dcce41099d6de99b7a27e00b48568e4fd295c361567fb5a6c659f8d7900_600.webp'),
      join(dir, 'Портрет упевненої моделі в чорному бікіні.png'),
      join(dir, 'chrome_game'),
      join(dir, 'Упевнена поза в студії.png'),
    ];
    writeFileSync(diskFiles[0], Buffer.from(WEBP_1PX, 'base64'));
    writeFileSync(diskFiles[1], Buffer.from(PNG_1PX, 'base64'));
    writeFileSync(diskFiles[2], 'chrome game save log');
    writeFileSync(diskFiles[3], Buffer.from('ambiguous-studio-pose-unique-bytes'));

    const workFolder = join(dir, 'real-project-folder');
    mkdirSync(workFolder, { recursive: true });
    writeFileSync(join(workFolder, 'app.ts'), 'export const ok = true;');

    const wsWebpId = '44444444-4444-4444-8444-000000000001';
    const wsPortraitId = '44444444-4444-4444-8444-000000000002';
    const wsChromeGameId = '44444444-4444-4444-8444-000000000003';
    const wsAmbigId = '44444444-4444-4444-8444-000000000004';
    const wsRealFolderId = '44444444-4444-4444-8444-000000000005';

    const dbPath = join(dir, 'continuum.sqlite');
    const seed = new Store(dbPath);
    const chat = seed.put('chats', {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Старий чат з фото',
      created: Date.now() - 5000,
      autonomous: 0,
      unread: 0,
      workspace: wsWebpId,
    });

    const refs = seed.attachImages(chat.id, [WEBP_1PX]);
    seed.put('messages', {
      id: '22222222-2222-4222-8222-222222222222',
      chat: chat.id,
      role: 'user',
      content: 'Опиши перше фото',
      created: Date.now() - 4000,
      attachments: refs,
    });
    seed.put('messages', {
      id: '22222222-2222-4222-8222-222222222223',
      chat: chat.id,
      role: 'user',
      content: `Вкладення ${diskFiles[2]}\nПроаналізуй chrome_game`,
      created: Date.now() - 3000,
      images: [PNG_1PX],
    });

    seed.put('workspaces', {
      id: wsWebpId,
      name: 'cf4f0dcce41099d6de99b7a27e00b48568e4fd295c361567fb5a6c659f8d7900_600.webp',
      root: diskFiles[0],
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seed.put('workspaces', {
      id: wsPortraitId,
      name: 'Портрет упевненої моделі в чорному бікіні.png',
      root: diskFiles[1],
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seed.put('workspaces', {
      id: wsChromeGameId,
      name: 'chrome_game',
      root: diskFiles[2],
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seed.put('workspaces', {
      id: wsAmbigId,
      name: 'Упевнена поза в студії.png',
      root: diskFiles[3],
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seed.put('workspaces', {
      id: wsRealFolderId,
      name: 'real-project-folder',
      root: workFolder,
      directory: 1,
      mode: 'read',
      background: 0,
    });

    seed.put('plans', makePlan('33333333-3333-4333-8333-333333333333', chat.id, wsAmbigId, 'paused'));
    seed.db.close();

    const core = createCore(headlessHost(dir));
    try {
      const stateAfterStart = core.invoke('state', undefined) as State;
      const visibleIds = stateAfterStart.workspaces.map(w => w.id);
      expect(visibleIds).toContain(wsRealFolderId);
      expect(visibleIds).not.toContain(wsWebpId);
      expect(visibleIds).not.toContain(wsPortraitId);
      expect(visibleIds).not.toContain(wsChromeGameId);

      const audit = core.invoke('legacy-workspace-audit', undefined) as LegacyWorkspaceClassification[];
      const webpAudit = audit.find(a => a.workspaceId === wsWebpId);
      expect(webpAudit).toBeUndefined();
      const folderOptions = stateAfterStart.workspaces.filter(w => w.directory === 1 && w.origin !== 'attachment_legacy');
      expect(folderOptions.map(w => w.id)).toEqual([wsRealFolderId]);

      const msgs = core.invoke('messages', chat.id) as Array<{ id: string; attachments?: Array<{ artifactId: string }> }>;
      expect(msgs.find(m => m.id === '22222222-2222-4222-8222-222222222222')?.attachments).toHaveLength(1);
      const inlineMsg = msgs.find(m => m.id === '22222222-2222-4222-8222-222222222223');
      expect(inlineMsg?.attachments).toHaveLength(1);

      const secondAudit = core.invoke('legacy-workspace-audit', undefined) as LegacyWorkspaceClassification[];
      const ambigAudit = secondAudit.find(a => a.workspaceId === wsAmbigId);
      expect(ambigAudit?.kind).toBe('ambiguous');
      expect(ambigAudit?.referencedByActivePlan).toBe(true);
      expect(stateAfterStart.workspaces.some(w => w.id === wsAmbigId)).toBe(false);

      const blockedHide = core.invoke('migrate-legacy-workspaces', { hideAttachmentWorkspaceIds: [wsAmbigId] }) as State;
      expect(blockedHide.workspaces.some(w => w.id === wsAmbigId)).toBe(false);
      expect((core.invoke('legacy-workspace-audit',undefined) as LegacyWorkspaceClassification[]).some(row => row.workspaceId === wsAmbigId)).toBe(true);

      for (const filePath of diskFiles) {
        expect(existsSync(filePath)).toBe(true);
      }
      expect(readFileSync(diskFiles[2], 'utf8')).toBe('chrome game save log');
    } finally {
      await core.close();
    }

    const restarted = createCore(headlessHost(dir));
    try {
      const restartedState = restarted.invoke('state', undefined) as State;
      expect(restartedState.workspaces.filter(w => w.directory === 1).map(w => w.id)).toEqual([wsRealFolderId]);
      expect(restartedState.workspaces.some(w => w.id === wsWebpId)).toBe(false);
    } finally {
      await restarted.close();
    }
  });

  it('9, 11, 12 & 17. вкладення через picker/drag/paste/документи не створюють Workspace і не дають доступ до батьківської папки; ambiguous вирішується вручну; explicit_file не прив’язується; профілі ізольовані', async () => {
    const dir = tempDir('pcm-entities-');
    const parentSecret = join(dir, 'parent-secret.txt');
    const docFile = join(dir, 'brief.md');
    const imgFile = join(dir, 'photo.png');
    const ambiguousFile = join(dir, 'unknown-record.bin');
    const explicitFile = join(dir, 'explicit-spec.txt');
    writeFileSync(parentSecret, 'top-secret');
    writeFileSync(docFile, '# Brief');
    writeFileSync(imgFile, Buffer.from(PNG_1PX, 'base64'));
    writeFileSync(ambiguousFile, Buffer.from([1, 2, 3, 4]));
    writeFileSync(explicitFile, 'explicit read-only file');

    const wsAmbigDefaultId = '44444444-4444-4444-8444-000000000006';
    const wsWorkFolderId = '44444444-4444-4444-8444-000000000007';

    const dbPath = join(dir, 'continuum.sqlite');
    const seed = new Store(dbPath);
    seed.put('workspaces', {
      id: wsAmbigDefaultId,
      name: 'unknown-record.bin',
      root: ambiguousFile,
      directory: 0,
      mode: 'read',
      background: 0,
    });
    seed.profile = 'work';
    seed.put('profiles', { id: 'work', name: 'Робота', created: Date.now() });
    seed.put('workspaces', {
      id: wsWorkFolderId,
      name: 'WorkFolder',
      root: dir,
      directory: 1,
      mode: 'read',
      background: 0,
      origin: 'folder',
    });
    seed.profile = 'default';
    seed.db.close();

    const core = createCore(headlessHost(dir, [[docFile, imgFile]]));
    try {
      const picked = await (core.invoke('pick-attachments', undefined) as Promise<Array<{ path: string; name: string }>>);
      expect(picked).toHaveLength(2);
      const dropPicked = core.invoke('pick-attachment-paths', { paths: [docFile] }) as Array<{ path: string }>;
      expect(dropPicked).toHaveLength(1);

      const chatCreated = await (core.invoke('new-chat', '') as Promise<{ id: string }>);
      const storeForCheck = new Store(dbPath);
      const refs = storeForCheck.attachImages(chatCreated.id, [PNG_1PX]);
      expect(refs).toHaveLength(1);
      storeForCheck.db.close();

      let currentState = core.invoke('state', undefined) as State;
      expect(currentState.workspaces.some(w => w.root === docFile || w.root === imgFile || w.root === dir)).toBe(false);
      expect(currentState.workspaces.some(w => w.id === wsWorkFolderId)).toBe(false);
      expect(currentState.projects).toHaveLength(0);

      expect(currentState.workspaces.some(w => w.id === wsAmbigDefaultId)).toBe(false);
      const audit = core.invoke('legacy-workspace-audit', undefined) as LegacyWorkspaceClassification[];
      const ambigRow = audit.find(r => r.workspaceId === wsAmbigDefaultId);
      expect(ambigRow?.kind).toBe('ambiguous');

      currentState = core.invoke('migrate-legacy-workspaces', {
        hideAttachmentWorkspaceIds: [],
        confirmExplicitFileIds: [wsAmbigDefaultId],
      }) as State;
      const confirmedAmbig = currentState.workspaces.find(w => w.id === wsAmbigDefaultId) as Workspace;
      expect(confirmedAmbig.origin).toBe('explicit_file');

      const explicitAdded = core.invoke('pick-path', { kind: 'files', paths: [explicitFile] }) as Workspace[];
      expect(explicitAdded[0].origin).toBe('explicit_file');

      const proj = core.invoke('create-project', { name: 'Захист від файлів' }) as Project;
      expect(() => core.invoke('project-workspace', {
        projectId: proj.id,
        workspaceId: explicitAdded[0].id,
        action: 'attach',
      })).toThrow();
      expect(() => core.invoke('project-workspace', {
        projectId: proj.id,
        workspaceId: wsAmbigDefaultId,
        action: 'attach',
      })).toThrow();
    } finally {
      await core.close();
    }
  });

  it('16. прив’язка папки напряму до наявного проєкту (attach-folder), захист при активному плані й збереження файлів при відв’язці', async () => {
    const dir = tempDir('pcm-attach-folder-');
    const folder = join(dir, 'attached-folder');
    const fileInFolder = join(folder, 'main.ts');
    mkdirSync(folder, { recursive: true });
    writeFileSync(fileInFolder, 'export const v = 42;');

    const dbPath = join(dir, 'continuum.sqlite');
    const core = createCore(headlessHost(dir));
    try {
      const createdProject = core.invoke('create-project', { name: 'Проєкт для прив’язки' }) as Project;
      const projId = createdProject.id;

      const attached = core.invoke('project-workspace', {
        projectId: projId,
        action: 'attach-folder',
        folderPath: folder,
        permissionPreset: 'read_only',
      }) as State;
      expect(attached.workspaces).toHaveLength(1);
      const wsId = attached.workspaces[0].id;
      expect((attached.projects ?? [])[0].workspaceIds).toEqual([wsId]);

      const store = new Store(dbPath);
      const chat = store.put('chats', {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        title: 'Чат проєкту',
        created: Date.now(),
        autonomous: 0,
        unread: 0,
        workspace: wsId,
        projectId: projId,
      });
      const plan = store.put('plans', makePlan('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', chat.id, wsId, 'running'));
      store.db.close();

      expect(() => core.invoke('project-workspace', {
        projectId: projId,
        workspaceId: wsId,
        action: 'detach',
      })).toThrow();

      const doneStore = new Store(dbPath);
      doneStore.put('plans', { ...plan, status: 'completed', updatedAt: Date.now() });
      doneStore.db.close();

      const detached = core.invoke('project-workspace', {
        projectId: projId,
        workspaceId: wsId,
        action: 'detach',
      }) as State;
      expect((detached.projects ?? [])[0].workspaceIds).toEqual([]);
      expect(existsSync(fileInFolder)).toBe(true);
    } finally {
      await core.close();
    }
  });
});
