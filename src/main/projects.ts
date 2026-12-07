import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute } from 'node:path';
import {
  chatMemoryPolicies,
  permissionsForMode,
} from '../contracts';
import type {
  Chat,
  ChatMemoryPolicy,
  ChatPermissionPreset,
  Project,
  ProjectMemoryScope,
  ProjectResource,
  Workspace,
  WorkspacePermissionKey,
  WorkspacePermissions,
} from '../contracts';
import type { ChatLifecycle } from './chat-lifecycle';
import type { Store } from './database';

const permissionKeys: WorkspacePermissionKey[] = [
  'read',
  'search',
  'create',
  'edit',
  'mkdir',
  'move',
  'delete',
  'terminal',
  'git',
  'install',
  'devServer',
  'testBuild',
  'network',
];

const imageResourceExts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const textResourceExts = new Set([
  '.txt', '.md', '.json', '.csv', '.log', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.html', '.css', '.scss', '.yml', '.yaml', '.xml', '.sql', '.py', '.ps1', '.sh',
]);

export function emptyPermissions(): WorkspacePermissions {
  return permissionsForMode('chat', false);
}

export function workspaceGrantedPermissions(space: Workspace): WorkspacePermissions {
  return space.permissions ?? permissionsForMode(space.mode, Boolean(space.directory));
}

export function presetBasePermissions(
  preset: ChatPermissionPreset,
  directory: boolean,
  custom?: WorkspacePermissions,
): WorkspacePermissions {
  if (preset === 'none') return permissionsForMode('chat', directory);
  if (preset === 'read_only') return permissionsForMode('read', directory);
  if (preset === 'ask') {
    return {
      read: true,
      search: true,
      create: true,
      edit: true,
      mkdir: directory,
      move: false,
      delete: false,
      terminal: directory,
      git: directory,
      install: false,
      devServer: directory,
      testBuild: directory,
      network: false,
    };
  }
  if (preset === 'full') return permissionsForMode('execute', directory);
  return custom ?? permissionsForMode('read', directory);
}

export function intersectPermissions(a: WorkspacePermissions, b: WorkspacePermissions): WorkspacePermissions {
  const result = emptyPermissions();
  for (const key of permissionKeys) {
    result[key] = Boolean(a[key] && b[key]);
  }
  return result;
}

export function resolveEffectiveChatPermissions(chat: Chat | undefined, space: Workspace | undefined): WorkspacePermissions {
  if (!space) return emptyPermissions();
  const granted = workspaceGrantedPermissions(space);
  if (!chat?.permissionPolicy) return granted;
  const preset = chat.permissionPolicy.preset;
  if (preset === 'none') return emptyPermissions();
  if (preset === 'read_only') return intersectPermissions(granted, permissionsForMode('read', Boolean(space.directory)));
  if (preset === 'full') return granted;
  if (preset === 'ask') {
    return intersectPermissions(granted, presetBasePermissions('ask', Boolean(space.directory)));
  }
  return intersectPermissions(granted, chat.permissionPolicy.permissions ?? emptyPermissions());
}

export function requestedExceedsGranted(requested: WorkspacePermissions, granted: WorkspacePermissions): WorkspacePermissionKey[] {
  return permissionKeys.filter(key => requested[key] && !granted[key]);
}

export function effectiveChatMemoryPolicy(chat: Chat, project?: Project | null): ChatMemoryPolicy {
  const rank: Record<ChatMemoryPolicy, number> = {
    normal: 0,
    'read-only': 1,
    'write-only': 1,
    isolated: 2,
  };
  const base: ChatMemoryPolicy = chat.memoryPolicy ?? (chat.temporary ? 'isolated' : project?.defaultMemoryPolicy ?? 'normal');
  if (chat.temporary) {
    return base === 'read-only' ? 'read-only' : 'isolated';
  }
  if (!project) return base;
  const projPolicy = project.defaultMemoryPolicy;
  if (base === 'isolated' || projPolicy === 'isolated') return 'isolated';
  if ((base === 'read-only' && projPolicy === 'write-only') || (base === 'write-only' && projPolicy === 'read-only')) {
    return 'isolated';
  }
  return rank[base] >= rank[projPolicy] ? base : projPolicy;
}

export function resolveChatEffectiveMemoryScope(chat: Chat, project?: Project | null): {
  canRead: boolean;
  canWrite: boolean;
  scope: ProjectMemoryScope | 'profile';
  projectId: string | null;
} {
  const policy = effectiveChatMemoryPolicy(chat, project);
  const canRead = policy === 'normal' || policy === 'read-only';
  const canWrite = !chat.temporary && !chat.deleting && (policy === 'normal' || policy === 'write-only');
  if (!project) {
    return { canRead, canWrite, scope: 'profile', projectId: null };
  }
  if (project.memoryScope === 'none') {
    return { canRead: false, canWrite: false, scope: 'none', projectId: project.id };
  }
  return {
    canRead,
    canWrite,
    scope: project.memoryScope,
    projectId: project.id,
  };
}

export class ProjectService {
  constructor(
    private readonly store: Store,
    private readonly lifecycle: ChatLifecycle,
    private readonly isChatLocked: (chatId: string) => boolean = () => false,
    private readonly cleanChatCallback: (input: Parameters<ChatLifecycle['finish']>[0]) => Promise<void> = async input => {
      this.lifecycle.finish(input);
    },
  ) {}

  list(includeArchived = true): Project[] {
    return this.store.list('projects').filter(project =>
      project.profileId === this.store.profile && (includeArchived || !project.archivedAt),
    );
  }

  get(id: string): Project {
    const project = this.store.item('projects', id);
    if (project.profileId !== this.store.profile) {
      throw new Error('Проєкт не належить поточному профілю.');
    }
    return project;
  }

  create(input: {
    name: string;
    description?: string;
    instructions?: string;
    workspaceId?: string;
    defaultModel?: string | null;
    memoryScope?: ProjectMemoryScope;
    defaultMemoryPolicy?: ChatMemoryPolicy;
    defaultPermissionPreset?: ChatPermissionPreset;
    defaultPermissions?: WorkspacePermissions;
  }): Project {
    const name = input.name.trim();
    if (!name) throw new Error('Назва проєкту обов’язкова.');
    const workspaceIds: string[] = [];
    if (input.workspaceId) {
      const ws = this.store.item('workspaces', input.workspaceId);
      if (ws.origin === 'attachment_legacy') throw new Error('Вкладення не можна підключити як робочий простір.');
      workspaceIds.push(ws.id);
    }
    const now = Date.now();
    const defaultPreset: ChatPermissionPreset = input.defaultPermissionPreset ?? (workspaceIds.length ? 'read_only' : 'none');
    const project: Project = {
      id: randomUUID(),
      profileId: this.store.profile,
      name: name.slice(0, 120),
      description: (input.description ?? '').trim().slice(0, 1000),
      instructions: (input.instructions ?? '').trim().slice(0, 12000),
      createdAt: now,
      updatedAt: now,
      pinned: false,
      collapsed: false,
      defaultModel: input.defaultModel ?? null,
      memoryScope: input.memoryScope ?? 'global_and_project',
      defaultMemoryPolicy: input.defaultMemoryPolicy ?? 'normal',
      defaultPermissionPreset: defaultPreset,
      defaultPermissions: input.defaultPermissions,
      workspaceIds,
      skillIds: [],
      resources: [],
    };
    this.store.put('projects', project);
    this.store.log('project.created', { projectId: project.id, name: project.name, workspaceIds });
    return project;
  }

  update(input: {
    id: string;
    name?: string;
    description?: string;
    instructions?: string;
    pinned?: boolean;
    collapsed?: boolean;
    archived?: boolean;
    defaultModel?: string | null;
    memoryScope?: ProjectMemoryScope;
    defaultMemoryPolicy?: ChatMemoryPolicy;
    defaultPermissionPreset?: ChatPermissionPreset;
    defaultPermissions?: WorkspacePermissions;
    skillIds?: string[];
  }): Project {
    const current = this.get(input.id);
    if (input.name !== undefined && !input.name.trim()) {
      throw new Error('Назва проєкту не може бути порожньою.');
    }
    if (input.skillIds) {
      for (const sid of input.skillIds) {
        this.store.item('skills', sid);
      }
    }
    const updated: Project = {
      ...current,
      ...(input.name !== undefined ? { name: input.name.trim().slice(0, 120) } : {}),
      ...(input.description !== undefined ? { description: input.description.trim().slice(0, 1000) } : {}),
      ...(input.instructions !== undefined ? { instructions: input.instructions.trim().slice(0, 12000) } : {}),
      ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
      ...(input.collapsed !== undefined ? { collapsed: input.collapsed } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? (current.archivedAt ?? Date.now()) : undefined } : {}),
      ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
      ...(input.memoryScope !== undefined ? { memoryScope: input.memoryScope } : {}),
      ...(input.defaultMemoryPolicy !== undefined ? { defaultMemoryPolicy: input.defaultMemoryPolicy } : {}),
      ...(input.defaultPermissionPreset !== undefined ? { defaultPermissionPreset: input.defaultPermissionPreset } : {}),
      ...(input.defaultPermissions !== undefined ? { defaultPermissions: input.defaultPermissions } : {}),
      ...(input.skillIds !== undefined ? { skillIds: [...new Set(input.skillIds)] } : {}),
      updatedAt: Date.now(),
    };
    this.store.put('projects', updated);
    this.store.log('project.updated', { projectId: updated.id, archived: Boolean(updated.archivedAt) });
    return updated;
  }

  attachWorkspace(projectId: string, workspaceId: string): Project {
    const project = this.get(projectId);
    const ws = this.store.item('workspaces', workspaceId);
    if (ws.origin === 'attachment_legacy') {
      throw new Error('Запис є застарілим вкладенням, а не робочим простором.');
    }
    if (project.workspaceIds.includes(workspaceId)) return project;
    const updated: Project = {
      ...project,
      workspaceIds: [...project.workspaceIds, workspaceId],
      updatedAt: Date.now(),
    };
    this.store.put('projects', updated);
    this.store.log('project.workspace.attached', { projectId, workspaceId });
    return updated;
  }

  detachWorkspace(projectId: string, workspaceId: string): Project {
    const project = this.get(projectId);
    const updated: Project = {
      ...project,
      workspaceIds: project.workspaceIds.filter(id => id !== workspaceId),
      updatedAt: Date.now(),
    };
    this.store.put('projects', updated);
    this.store.log('project.workspace.detached', { projectId, workspaceId });
    return updated;
  }

  addResource(projectId: string, filePath: string): Project {
    const project = this.get(projectId);
    const clean = filePath.trim();
    if (!clean || !isAbsolute(clean)) {
      throw new Error('Вкажіть коректний абсолютний шлях до довідкового файлу.');
    }
    const stat = lstatSync(clean);
    if (stat.isSymbolicLink() || stat.isDirectory()) {
      throw new Error('Довідковий ресурс проєкту має бути звичайним файлом.');
    }
    if (stat.size > 6 * 1024 * 1024) {
      throw new Error('Розмір довідкового файлу перевищує 6 МіБ.');
    }
    const ext = extname(clean).toLowerCase();
    const kind = imageResourceExts.has(ext) ? 'image' : textResourceExts.has(ext) ? 'text' : null;
    if (!kind) {
      throw new Error('Формат файлу не підтримується для довідкових ресурсів проєкту.');
    }
    readFileSync(clean, { flag: 'r' }).subarray(0, 1);
    const size = statSync(clean).size;
    const existing = (project.resources ?? []).filter(r => r.path.toLowerCase() !== clean.toLowerCase());
    const nextResource: ProjectResource = {
      id: randomUUID(),
      name: basename(clean),
      path: clean,
      size,
      ext,
      addedAt: Date.now(),
      kind,
    };
    const updated: Project = {
      ...project,
      resources: [...existing, nextResource].slice(0, 30),
      updatedAt: Date.now(),
    };
    this.store.put('projects', updated);
    this.store.log('project.resource.added', { projectId, name: nextResource.name });
    return updated;
  }

  removeResource(projectId: string, resourceId: string): Project {
    const project = this.get(projectId);
    const updated: Project = {
      ...project,
      resources: (project.resources ?? []).filter(r => r.id !== resourceId),
      updatedAt: Date.now(),
    };
    this.store.put('projects', updated);
    this.store.log('project.resource.removed', { projectId, resourceId });
    return updated;
  }

  createChatInProject(projectId: string, options: {
    workspace?: string;
    title?: string;
    temporary?: boolean;
    fallbackModel: string;
  }): Chat {
    const project = this.get(projectId);
    if (project.archivedAt) {
      throw new Error('Неможливо створити чат у архівованому проєкті. Спочатку відновіть проєкт.');
    }
    let workspace = options.workspace ?? '';
    if (workspace) {
      const ws = this.store.item('workspaces', workspace);
      if (!project.workspaceIds.includes(ws.id)) {
        throw new Error('Обраний робочий простір не прив’язаний до цього проєкту.');
      }
    } else if (project.workspaceIds.length === 1) {
      workspace = project.workspaceIds[0];
    }
    const now = Date.now();
    const policy: ChatMemoryPolicy = options.temporary
      ? (project.defaultMemoryPolicy === 'read-only' ? 'read-only' : 'isolated')
      : project.defaultMemoryPolicy;
    const model = project.defaultModel?.trim() || options.fallbackModel;
    const chat: Chat = {
      id: randomUUID(),
      title: options.title ?? 'Новий чат',
      created: now,
      autonomous: 0,
      unread: 0,
      workspace,
      projectId: project.id,
      model,
      modelSelectedAt: now,
      memoryPolicy: policy,
      permissionPolicy: {
        preset: project.defaultPermissionPreset,
        permissions: project.defaultPermissions,
        updatedAt: now,
      },
      pinnedSkillIds: [...project.skillIds],
      ...(options.temporary ? { temporary: true, retention: 'manual' } : {}),
    };
    this.store.put('chats', chat);
    this.store.log('project.chat.created', { projectId: project.id, chatId: chat.id });
    return chat;
  }

  moveChat(input: {
    chatId: string;
    projectId: string | null;
    newProjectName?: string;
    workspaceAction?: 'keep' | 'detach' | 'bind';
    bindWorkspaceId?: string;
  }): { chat: Chat; targetProject: Project | null; workspaceMismatch: boolean } {
    const chat = this.store.assertChatOpen(input.chatId);
    if (this.isChatLocked(chat.id)) {
      throw new Error('Неможливо перенести чат під час активного виконання або за наявності незавершеного плану.');
    }
    let targetProject: Project | null = null;
    let targetProjectId: string | null = input.projectId;
    if (input.newProjectName?.trim()) {
      targetProject = this.create({ name: input.newProjectName.trim() });
      targetProjectId = targetProject.id;
    } else if (targetProjectId) {
      targetProject = this.get(targetProjectId);
      if (targetProject.archivedAt) {
        throw new Error('Неможливо перенести чат в архівований проєкт.');
      }
    }

    let nextWorkspace = chat.workspace;
    let workspaceMismatch = false;
    if (input.workspaceAction === 'detach') {
      nextWorkspace = '';
    } else if (input.workspaceAction === 'bind' && input.bindWorkspaceId) {
      this.store.item('workspaces', input.bindWorkspaceId);
      if (targetProject && !targetProject.workspaceIds.includes(input.bindWorkspaceId)) {
        throw new Error('Робочий простір не належить цільовому проєкту.');
      }
      nextWorkspace = input.bindWorkspaceId;
    } else if (nextWorkspace && targetProject && !targetProject.workspaceIds.includes(nextWorkspace)) {
      workspaceMismatch = true;
    }

    const updated: Chat = {
      ...chat,
      projectId: targetProjectId,
      workspace: nextWorkspace,
      permissionPolicy: workspaceMismatch
        ? { preset: 'none', updatedAt: Date.now() }
        : chat.permissionPolicy,
    };
    this.store.put('chats', updated);
    this.store.log('chat.moved', {
      chatId: chat.id,
      fromProjectId: chat.projectId ?? null,
      toProjectId: targetProjectId,
      workspaceMismatch,
    });
    return { chat: updated, targetProject, workspaceMismatch };
  }

  setChatPermissions(input: {
    chatId: string;
    preset: ChatPermissionPreset;
    permissions?: WorkspacePermissions;
    grantWorkspace?: boolean;
  }): Chat {
    const chat = this.store.assertChatOpen(input.chatId);
    const space = chat.workspace ? this.store.find('workspaces', chat.workspace) : undefined;
    if (space && input.grantWorkspace) {
      const targetMode = input.preset === 'full' ? 'execute' : input.preset === 'read_only' || input.preset === 'ask' ? 'read' : 'chat';
      const targetPerms = input.preset === 'custom'
        ? input.permissions ?? permissionsForMode('read', Boolean(space.directory))
        : presetBasePermissions(input.preset, Boolean(space.directory), input.permissions);
      const merged = workspaceGrantedPermissions(space);
      const updatedWsPerms: WorkspacePermissions = { ...merged };
      for (const key of permissionKeys) {
        if (targetPerms[key]) updatedWsPerms[key] = true;
      }
      this.store.put('workspaces', {
        ...space,
        mode: targetMode === 'execute' ? (space.mode === 'full' ? 'full' : 'execute') : space.mode === 'chat' ? targetMode : space.mode,
        permissions: updatedWsPerms,
      });
      this.store.log('permission.change', { workspace: space.id, chatId: chat.id, preset: input.preset, granted: true });
    } else if (space && input.preset === 'custom' && input.permissions) {
      const granted = workspaceGrantedPermissions(space);
      const excess = requestedExceedsGranted(input.permissions, granted);
      if (excess.length) {
        throw new Error('Деякі вибрані права виходять за межі дозволів робочого простору: ' + excess.join(', '));
      }
    } else if (space && input.preset === 'full') {
      const granted = workspaceGrantedPermissions(space);
      if (!granted.create && !granted.edit && !granted.terminal) {
        throw new Error('Робочий простір не має дозволів на зміну або виконання; підтвердіть розширення прав простору.');
      }
    }

    const updated: Chat = {
      ...chat,
      permissionPolicy: {
        preset: input.preset,
        permissions: input.permissions,
        updatedAt: Date.now(),
      },
    };
    this.store.put('chats', updated);
    this.store.log('chat.permission.changed', { chatId: chat.id, preset: input.preset });
    return updated;
  }

  async deleteProject(input: {
    id: string;
    mode: 'keep_chats' | 'delete_chats';
    memoryMode?: 'keep' | 'forget' | 'select';
    keepIds?: string[];
    cancelActive?: boolean;
  }): Promise<void> {
    const project = this.get(input.id);
    const projectChats = this.store.list('chats').filter(c => c.projectId === project.id);
    const unfinishedPlans = this.store.list('plans').filter(
      p => (p.projectId === project.id || projectChats.some(c => c.id === p.chatId)) && !['completed', 'failed', 'cancelled'].includes(p.status),
    );
    const activeChats = projectChats.filter(c => this.isChatLocked(c.id));
    if ((activeChats.length > 0 || unfinishedPlans.length > 0) && !input.cancelActive) {
      throw new Error('Проєкт має активні або незавершені завдання. Підтвердіть їх скасування.');
    }

    const memMode = input.memoryMode ?? (input.mode === 'delete_chats' ? 'forget' : 'keep');
    if (input.mode === 'delete_chats') {
      for (const chat of projectChats) {
        const intent = {
          chat: chat.id,
          mode: (memMode === 'select' ? 'select' : memMode) as 'keep' | 'forget' | 'select',
          keepIds: memMode === 'select' ? input.keepIds : undefined,
          cancelActive: input.cancelActive,
        };
        if (!chat.deleting) {
          this.lifecycle.begin(intent);
        }
        await this.cleanChatCallback(intent);
      }
    } else {
      this.store.transaction(() => {
        for (const chat of projectChats) {
          this.store.put('chats', { ...chat, projectId: null });
        }
      });
    }

    const keepSet = new Set(input.keepIds ?? []);
    const projectMemories = this.store.list('memory').filter(m => m.projectId === project.id);
    this.store.transaction(() => {
      for (const mem of projectMemories) {
        const hasIndependentOtherOrigin = (mem.sources ?? []).some(
          s => s.projectId && s.projectId !== project.id,
        );
        if (hasIndependentOtherOrigin) continue;
        if (memMode === 'forget' || (memMode === 'select' && !keepSet.has(mem.id))) {
          this.store.removeMemory(mem.id);
        } else {
          this.store.replaceMemory({
            ...mem,
            sources: (mem.sources ?? []).map(s => s.projectId === project.id ? { ...s, retained: true } : s),
            updatedAt: Date.now(),
          });
        }
      }
      this.store.remove('projects', project.id);
      this.store.log('project.deleted', { projectId: project.id, mode: input.mode, memoryMode: memMode });
    });
  }
}

export { permissionKeys };
