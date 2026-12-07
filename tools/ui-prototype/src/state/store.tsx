import { createContext, useContext, useEffect, useReducer } from 'react';
import type { Dispatch, ReactNode } from 'react';
import { BROWSER_FIXTURE_PAGES } from '../fixtures/browser';
import { resolvePresetPermissions } from '../fixtures/data';
import {
  collectAllFolderPaths,
  findVfsNode,
  insertVfsNode,
  removeVfsNode,
  renameVfsNode,
  updateVfsFileContent,
} from '../fixtures/files';
import { simulateTerminalCommand } from '../fixtures/terminals';
import { buildScenarioState, SCENARIO_LIST } from '../scenarios/presets';
import {
  clearPersistedPreferences,
  loadPersistedPreferences,
  readBootQueryParams,
  savePersistedPreferences,
} from './storage';
import type {
  ActiveScenarioId,
  DemoAttachment,
  DemoProject,
  LayoutState,
  MemoryPolicy,
  PermissionMap,
  PermissionPreset,
  PrimaryScreen,
  PrototypeState,
  ResourceTelemetryState,
  RightMode,
  ThemeMode,
  ToastItem,
  ViewportPresetId,
} from './types';

export type PrototypeAction =
  | { type: 'LOAD_SCENARIO'; scenarioId: ActiveScenarioId }
  | { type: 'RESET_ALL' }
  | { type: 'SET_THEME'; theme: ThemeMode }
  | { type: 'SET_SCREEN'; screen: PrimaryScreen }
  | { type: 'SET_VIEWPORT_PRESET'; preset: ViewportPresetId }
  | { type: 'SET_DEMO_HUD_OPEN'; open: boolean }
  | { type: 'SET_DEMO_HUD_VISIBLE'; visible: boolean }
  | { type: 'PATCH_LAYOUT'; patch: Partial<LayoutState> }
  | { type: 'SET_RESOURCE_TELEMETRY_STATE'; state: ResourceTelemetryState }
  | { type: 'TOGGLE_OLLAMA' }
  | { type: 'SELECT_CHAT'; chatId: string }
  | { type: 'CREATE_CHAT'; projectId: string | null; temporary?: boolean }
  | { type: 'UPDATE_CHAT'; chatId: string; patch: Partial<PrototypeState['chats'][number]> }
  | { type: 'DELETE_CHAT'; chatId: string }
  | { type: 'TOGGLE_PROJECT_COLLAPSE'; projectId: string }
  | { type: 'OPEN_PROJECT_DIALOG'; projectId: string | null }
  | { type: 'CLOSE_PROJECT_DIALOG' }
  | { type: 'SAVE_PROJECT'; project: DemoProject }
  | { type: 'DELETE_PROJECT'; projectId: string }
  | { type: 'SET_COMPOSER_TEXT'; text: string }
  | { type: 'ADD_ATTACHMENT'; attachment: DemoAttachment }
  | { type: 'REMOVE_ATTACHMENT'; id: string }
  | { type: 'SET_CHAT_MODEL'; modelId: string }
  | { type: 'SET_CHAT_PERMISSIONS'; preset: PermissionPreset; customPermissions?: PermissionMap }
  | { type: 'SET_CHAT_MEMORY_POLICY'; policy: MemoryPolicy }
  | { type: 'TOGGLE_CHAT_SKILL'; skillId: string }
  | { type: 'SET_CHAT_FOLDER'; folderPath: string | null }
  | { type: 'SEND_MESSAGE' }
  | { type: 'STOP_ACTIVE_RUN' }
  | { type: 'RESPOND_APPROVAL'; approved: boolean }
  | { type: 'PLAN_ACTION'; action: 'pause' | 'resume' | 'cancel' }
  | { type: 'TOGGLE_EXPAND_FOLDER'; path: string }
  | { type: 'COLLAPSE_ALL_FOLDERS' }
  | { type: 'SELECT_VFS_PATH'; path: string | null }
  | { type: 'CREATE_VFS_ENTRY'; parentPath: string | null; kind: 'file' | 'folder'; name: string }
  | { type: 'RENAME_VFS_ENTRY'; path: string; newName: string }
  | { type: 'DELETE_VFS_ENTRY'; path: string }
  | { type: 'OPEN_EDITOR_FILE'; path: string }
  | { type: 'CLOSE_EDITOR_TAB'; path: string }
  | { type: 'SET_ACTIVE_EDITOR_TAB'; path: string }
  | { type: 'UPDATE_EDITOR_CONTENT'; path: string; content: string }
  | { type: 'SAVE_EDITOR_FILE'; path: string; reason?: string }
  | { type: 'UPDATE_EDITOR_CURSOR'; path: string; line: number; col: number }
  | { type: 'RESOLVE_FILE_CONFLICT'; path: string; mode: 'compare' | 'reload' | 'overwrite' }
  | { type: 'SELECT_DIFF'; id: string }
  | { type: 'CREATE_TERMINAL'; cwd?: string }
  | { type: 'SELECT_TERMINAL'; id: string }
  | { type: 'RENAME_TERMINAL'; id: string; title: string }
  | { type: 'CLEAR_TERMINAL'; id: string }
  | { type: 'CLOSE_TERMINAL'; id: string }
  | { type: 'RUN_TERMINAL_COMMAND'; id: string; command: string }
  | { type: 'BROWSER_NAVIGATE'; pageKey: 'arcade' | 'tokens' | 'docs' }
  | { type: 'BROWSER_HISTORY'; direction: 'back' | 'forward' | 'reload' }
  | { type: 'BROWSER_NEW_TAB' }
  | { type: 'BROWSER_SELECT_TAB'; id: string }
  | { type: 'BROWSER_CLOSE_TAB'; id: string }
  | { type: 'BROWSER_SET_VIEWPORT'; width: number }
  | { type: 'BROWSER_TOGGLE_ALLOW_AGENT' }
  | { type: 'MARK_INBOX_READ'; id: string }
  | { type: 'TOGGLE_SKILL_ENABLED'; id: string }
  | { type: 'TOGGLE_AUTONOMY' }
  | { type: 'TOGGLE_EXPERIMENT'; id: string }
  | { type: 'PATCH_SETTINGS'; patch: Partial<PrototypeState['settings']> }
  | { type: 'RESET_DEVELOPER_SETTINGS' }
  | { type: 'SIMULATE_MODEL_CALIBRATION'; modelId: string }
  | { type: 'PUSH_TOAST'; toast: Omit<ToastItem, 'id'> }
  | { type: 'DISMISS_TOAST'; id: string };

let seq = 1;
function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now()}-${seq}`;
}

function addToast(state: PrototypeState, tone: ToastItem['tone'], message: string): PrototypeState {
  const id = nextId('toast');
  return {
    ...state,
    toasts: [...state.toasts.slice(-2), { id, tone, message }],
  };
}

function createInitialState(): PrototypeState {
  const boot = readBootQueryParams();
  const persisted = loadPersistedPreferences();
  const validIds = new Set(SCENARIO_LIST.map(s => s.id));
  const scenarioId: ActiveScenarioId =
    boot.scenario && validIds.has(boot.scenario)
      ? boot.scenario
      : persisted.scenarioId && validIds.has(persisted.scenarioId)
        ? persisted.scenarioId
        : 'project-chat';

  const base = buildScenarioState(scenarioId, {
    theme: boot.theme ?? persisted.theme,
    demoHudVisible: boot.demoHidden ? false : true,
  });

  if (boot.scenario) {
    return {
      ...base,
      screen: boot.screen ?? base.screen,
      layout: {
        ...base.layout,
        rightMode: boot.rightMode ?? base.layout.rightMode,
        rightOpen: boot.rightOpen ?? base.layout.rightOpen,
        terminalOpen: boot.terminalOpen ?? base.layout.terminalOpen,
      },
    };
  }

  return {
    ...base,
    screen: boot.screen ?? persisted.screen ?? base.screen,
    activeChatId:
      persisted.activeChatId && base.chats.some(c => c.id === persisted.activeChatId)
        ? persisted.activeChatId
        : base.activeChatId,
    expandedPaths: persisted.expandedPaths ?? base.expandedPaths,
    activeTerminalId:
      persisted.activeTerminalId && base.terminals.some(t => t.id === persisted.activeTerminalId)
        ? persisted.activeTerminalId
        : base.activeTerminalId,
    activeBrowserTabId:
      persisted.activeBrowserTabId && base.browserTabs.some(b => b.id === persisted.activeBrowserTabId)
        ? persisted.activeBrowserTabId
        : base.activeBrowserTabId,
    layout: {
      ...base.layout,
      ...(persisted.layout ?? {}),
      rightMode: boot.rightMode ?? persisted.layout?.rightMode ?? base.layout.rightMode,
      rightOpen: boot.rightOpen ?? persisted.layout?.rightOpen ?? base.layout.rightOpen,
      terminalOpen: boot.terminalOpen ?? persisted.layout?.terminalOpen ?? base.layout.terminalOpen,
    },
  };
}

function prototypeReducer(state: PrototypeState, action: PrototypeAction): PrototypeAction extends never ? never : PrototypeState {
  switch (action.type) {
    case 'LOAD_SCENARIO': {
      const next = buildScenarioState(action.scenarioId, {
        theme: state.theme,
        demoHudVisible: state.demoHudVisible,
      });
      next.demoHudOpen = state.demoHudOpen;
      next.viewportPreset = state.viewportPreset;
      return addToast(next, 'info', `Завантажено сценарій: ${SCENARIO_LIST.find(s => s.id === action.scenarioId)?.label ?? action.scenarioId}`);
    }

    case 'RESET_ALL': {
      clearPersistedPreferences();
      const fresh = buildScenarioState('project-chat', { theme: 'dark', demoHudVisible: true });
      return addToast(fresh, 'success', 'Демонстраційний стан повністю скинуто.');
    }

    case 'SET_THEME':
      return {
        ...state,
        theme: action.theme,
        settings: { ...state.settings, defaultTheme: action.theme },
      };

    case 'SET_SCREEN':
      return { ...state, screen: action.screen };

    case 'SET_VIEWPORT_PRESET':
      return { ...state, viewportPreset: action.preset };

    case 'SET_DEMO_HUD_OPEN':
      return { ...state, demoHudOpen: action.open };

    case 'SET_DEMO_HUD_VISIBLE':
      return { ...state, demoHudVisible: action.visible };

    case 'PATCH_LAYOUT':
      return { ...state, layout: { ...state.layout, ...action.patch } };

    case 'SET_RESOURCE_TELEMETRY_STATE':
      return { ...state, resourceTelemetryState: action.state };

    case 'TOGGLE_OLLAMA': {
      const nextOnline = !state.ollamaOnline;
      return {
        ...state,
        ollamaOnline: nextOnline,
        resourceTelemetryState: nextOnline ? 'normal' : 'unavailable',
      };
    }

    case 'SELECT_CHAT':
      return {
        ...state,
        screen: 'chat',
        activeChatId: action.chatId,
        chats: state.chats.map(c => (c.id === action.chatId ? { ...c, unread: false } : c)),
      };

    case 'CREATE_CHAT': {
      const project = action.projectId ? state.projects.find(p => p.id === action.projectId) : undefined;
      const id = nextId('chat');
      const preset = project ? project.defaultPermissionPreset : 'none';
      const newChat = {
        id,
        title: action.temporary ? 'Тимчасовий чат' : project ? 'Новий чат проєкту' : 'Новий незалежний чат',
        projectId: project ? project.id : null,
        folderPath: project ? project.folderPath : null,
        temporary: Boolean(action.temporary),
        pinned: false,
        archived: false,
        unread: false,
        running: false,
        modelId: project?.defaultModel || state.settings.defaultModel,
        permissionPreset: preset,
        customPermissions: resolvePresetPermissions(preset),
        memoryPolicy: action.temporary ? 'isolated' as const : project?.defaultMemoryPolicy ?? 'normal',
        pinnedSkillIds: project ? [...project.skillIds] : [],
        updatedAtLabel: 'Щойно',
      };
      return {
        ...state,
        screen: 'chat',
        chats: [newChat, ...state.chats],
        activeChatId: id,
      };
    }

    case 'UPDATE_CHAT':
      return {
        ...state,
        chats: state.chats.map(c => (c.id === action.chatId ? { ...c, ...action.patch } : c)),
      };

    case 'DELETE_CHAT': {
      const remaining = state.chats.filter(c => c.id !== action.chatId);
      const nextActive = state.activeChatId === action.chatId ? (remaining[0]?.id ?? '') : state.activeChatId;
      return addToast(
        {
          ...state,
          chats: remaining,
          activeChatId: nextActive,
          messages: state.messages.filter(m => m.chatId !== action.chatId),
        },
        'info',
        'Демонстраційний чат видалено.',
      );
    }

    case 'TOGGLE_PROJECT_COLLAPSE':
      return {
        ...state,
        projects: state.projects.map(p => (p.id === action.projectId ? { ...p, collapsed: !p.collapsed } : p)),
      };

    case 'OPEN_PROJECT_DIALOG':
      return { ...state, projectDialogMode: { open: true, projectId: action.projectId } };

    case 'CLOSE_PROJECT_DIALOG':
      return { ...state, projectDialogMode: { open: false, projectId: null } };

    case 'SAVE_PROJECT': {
      const exists = state.projects.some(p => p.id === action.project.id);
      const projects = exists
        ? state.projects.map(p => (p.id === action.project.id ? action.project : p))
        : [action.project, ...state.projects];
      const nextChats = state.chats.map(c =>
        c.projectId === action.project.id ? { ...c, folderPath: action.project.folderPath } : c,
      );
      return addToast(
        {
          ...state,
          projects,
          chats: nextChats,
          projectDialogMode: { open: false, projectId: null },
        },
        'success',
        exists ? `Проєкт «${action.project.name}» оновлено.` : `Проєкт «${action.project.name}» створено.`,
      );
    }

    case 'DELETE_PROJECT': {
      const remaining = state.projects.filter(p => p.id !== action.projectId);
      const nextChats = state.chats.map(c =>
        c.projectId === action.projectId ? { ...c, projectId: null, folderPath: null } : c,
      );
      return addToast(
        {
          ...state,
          projects: remaining,
          chats: nextChats,
          projectDialogMode: { open: false, projectId: null },
        },
        'info',
        'Демонстраційний проєкт видалено (чати від’єднано без втрати історії).',
      );
    }

    case 'SET_COMPOSER_TEXT':
      return { ...state, composerText: action.text };

    case 'ADD_ATTACHMENT':
      return { ...state, composerAttachments: [...state.composerAttachments, action.attachment] };

    case 'REMOVE_ATTACHMENT':
      return {
        ...state,
        composerAttachments: state.composerAttachments.filter(a => a.id !== action.id),
      };

    case 'SET_CHAT_MODEL':
      return {
        ...state,
        chats: state.chats.map(c => (c.id === state.activeChatId ? { ...c, modelId: action.modelId } : c)),
      };

    case 'SET_CHAT_PERMISSIONS':
      return {
        ...state,
        chats: state.chats.map(c =>
          c.id === state.activeChatId
            ? {
                ...c,
                permissionPreset: action.preset,
                customPermissions: action.customPermissions ?? resolvePresetPermissions(action.preset),
              }
            : c,
        ),
      };

    case 'SET_CHAT_MEMORY_POLICY':
      return {
        ...state,
        chats: state.chats.map(c => (c.id === state.activeChatId ? { ...c, memoryPolicy: action.policy } : c)),
      };

    case 'TOGGLE_CHAT_SKILL':
      return {
        ...state,
        chats: state.chats.map(c => {
          if (c.id !== state.activeChatId) return c;
          const exists = c.pinnedSkillIds.includes(action.skillId);
          return {
            ...c,
            pinnedSkillIds: exists
              ? c.pinnedSkillIds.filter(id => id !== action.skillId)
              : [...c.pinnedSkillIds, action.skillId],
          };
        }),
      };

    case 'SET_CHAT_FOLDER':
      return {
        ...state,
        chats: state.chats.map(c =>
          c.id === state.activeChatId
            ? {
                ...c,
                folderPath: action.folderPath,
                permissionPreset: action.folderPath ? (c.permissionPreset === 'none' ? 'read_only' : c.permissionPreset) : 'none',
              }
            : c,
        ),
      };

    case 'SEND_MESSAGE': {
      const text = state.composerText.trim();
      if (!text && state.composerAttachments.length === 0) return state;
      const activeChat = state.chats.find(c => c.id === state.activeChatId);
      const userMsg = {
        id: nextId('msg-u'),
        chatId: state.activeChatId,
        role: 'user' as const,
        content: text || '(Надіслано вкладення)',
        timestamp: 'Щойно',
        attachments: state.composerAttachments.length ? [...state.composerAttachments] : undefined,
      };
      const replyMsg = {
        id: nextId('msg-a'),
        chatId: state.activeChatId,
        role: 'agent' as const,
        content: `Отримано ваш запит у демонстраційному режимі (${activeChat?.folderPath ? 'папка: `' + activeChat.folderPath + '`' : 'без робочої папки'}). Жодних реальних викликів Ollama або змін на диску не виконувалося.`,
        timestamp: 'Щойно',
        run: {
          id: nextId('run'),
          chatId: state.activeChatId,
          status: 'completed' as const,
          summary: 'Симульована відповідь готова за 0.6 с',
          elapsedLabel: '0.6 с',
          inferenceParams: {
            profile: 'chat',
            numCtx: 8192,
            numPredict: 1024,
            temperature: 0.25,
            thinking: 'off',
          },
          operations: [
            { id: nextId('op'), label: 'Перевіряє контекст демонстраційного чату', status: 'completed' as const, durationLabel: '0.2 с' },
            { id: nextId('op'), label: 'Формує структуровану відповідь', status: 'completed' as const, durationLabel: '0.4 с' },
          ],
        },
      };
      return {
        ...state,
        messages: [...state.messages, userMsg, replyMsg],
        composerText: '',
        composerAttachments: [],
      };
    }

    case 'STOP_ACTIVE_RUN':
      return addToast(
        {
          ...state,
          chats: state.chats.map(c => (c.id === state.activeChatId ? { ...c, running: false } : c)),
          messages: state.messages.map(m =>
            m.chatId === state.activeChatId && m.run && (m.run.status === 'running' || m.run.status === 'waiting')
              ? {
                  ...m,
                  run: {
                    ...m.run,
                    status: 'paused',
                    summary: 'Зупинено користувачем',
                    stopReason: 'user_cancelled',
                    operations: m.run.operations.map(op =>
                      op.status === 'running' || op.status === 'waiting' ? { ...op, status: 'completed' } : op,
                    ),
                  },
                }
              : m,
          ),
        },
        'info',
        'Симульоване виконання зупинено, модель розблокована.',
      );

    case 'RESPOND_APPROVAL':
      return {
        ...state,
        chats: state.chats.map(c => (c.id === state.activeChatId ? { ...c, running: false } : c)),
        messages: state.messages.map(m =>
          m.chatId === state.activeChatId && m.run?.approval
            ? {
                ...m,
                run: {
                  ...m.run,
                  status: action.approved ? 'completed' : 'failed',
                  summary: action.approved ? 'Дію дозволено та виконано (fixture)' : 'Дозвіл відхилено користувачем',
                  stopReason: action.approved ? 'completed' : 'permission_denied',
                  approval: {
                    ...m.run.approval,
                    status: action.approved ? 'approved' : 'denied',
                  },
                  operations: m.run.operations.map(op =>
                    op.status === 'waiting'
                      ? { ...op, status: action.approved ? 'completed' : 'failed', durationLabel: '0.9 с' }
                      : op,
                  ),
                },
              }
            : m,
        ),
      };

    case 'PLAN_ACTION':
      return {
        ...state,
        chats: state.chats.map(c =>
          c.id === state.activeChatId ? { ...c, running: action.action === 'resume' } : c,
        ),
        messages: state.messages.map(m => {
          if (m.chatId !== state.activeChatId || !m.run?.plan) return m;
          const nextStatus = action.action === 'pause' ? 'paused' : action.action === 'resume' ? 'running' : 'failed';
          return {
            ...m,
            run: {
              ...m.run,
              status: nextStatus === 'running' ? 'running' : nextStatus === 'paused' ? 'paused' : 'failed',
              summary: nextStatus === 'running' ? 'План відновлено' : nextStatus === 'paused' ? 'План призупинено' : 'План скасовано',
              plan: {
                ...m.run.plan,
                status: nextStatus,
              },
            },
          };
        }),
      };

    case 'TOGGLE_EXPAND_FOLDER': {
      const exists = state.expandedPaths.includes(action.path);
      return {
        ...state,
        expandedPaths: exists
          ? state.expandedPaths.filter(p => p !== action.path)
          : [...state.expandedPaths, action.path],
      };
    }

    case 'COLLAPSE_ALL_FOLDERS':
      return { ...state, expandedPaths: [] };

    case 'SELECT_VFS_PATH':
      return { ...state, selectedVfsPath: action.path };

    case 'CREATE_VFS_ENTRY': {
      const cleanName = action.name.trim();
      if (!cleanName) return state;
      const newPath = action.parentPath ? `${action.parentPath}/${cleanName}` : cleanName;
      if (findVfsNode(state.vfs, newPath)) {
        return addToast(state, 'warning', `Елемент «${cleanName}» уже існує.`);
      }
      const newNode =
        action.kind === 'folder'
          ? { id: nextId('dir'), path: newPath, name: cleanName, kind: 'folder' as const, children: [] }
          : {
              id: nextId('file'),
              path: newPath,
              name: cleanName,
              kind: 'file' as const,
              content: `// Демонстраційний файл ${cleanName}\n`,
              savedContent: `// Демонстраційний файл ${cleanName}\n`,
              gitStatus: 'U' as const,
            };
      const nextVfs = insertVfsNode(state.vfs, action.parentPath, newNode);
      const nextExpanded =
        action.parentPath && !state.expandedPaths.includes(action.parentPath)
          ? [...state.expandedPaths, action.parentPath]
          : state.expandedPaths;
      if (action.kind === 'file') {
        return addToast(
          {
            ...state,
            vfs: nextVfs,
            expandedPaths: nextExpanded,
            selectedVfsPath: newPath,
            editorTabs: [...state.editorTabs, { path: newPath, dirty: false, cursorLine: 1, cursorCol: 1 }],
            activeEditorPath: newPath,
            layout: { ...state.layout, rightOpen: true, rightMode: 'editor' },
          },
          'success',
          `Створено демонстраційний файл ${newPath}`,
        );
      }
      return {
        ...state,
        vfs: nextVfs,
        expandedPaths: [...nextExpanded, newPath],
        selectedVfsPath: newPath,
      };
    }

    case 'RENAME_VFS_ENTRY': {
      const clean = action.newName.trim();
      if (!clean || clean.includes('/') || clean.includes('\\')) return state;
      const parent = action.path.includes('/') ? action.path.slice(0, action.path.lastIndexOf('/')) : '';
      const nextPath = parent ? `${parent}/${clean}` : clean;
      if (nextPath === action.path) return state;
      if (findVfsNode(state.vfs, nextPath)) {
        return addToast(state, 'warning', `Назва «${clean}» уже зайнята.`);
      }
      const nextVfs = renameVfsNode(state.vfs, action.path, clean);
      const rebase = (p: string): string =>
        p === action.path || p.startsWith(action.path + '/') ? nextPath + p.slice(action.path.length) : p;
      return addToast(
        {
          ...state,
          vfs: nextVfs,
          expandedPaths: state.expandedPaths.map(rebase),
          selectedVfsPath: state.selectedVfsPath ? rebase(state.selectedVfsPath) : null,
          editorTabs: state.editorTabs.map(tab => ({ ...tab, path: rebase(tab.path) })),
          activeEditorPath: state.activeEditorPath ? rebase(state.activeEditorPath) : null,
        },
        'info',
        `Перейменовано на ${clean}`,
      );
    }

    case 'DELETE_VFS_ENTRY': {
      const nextVfs = removeVfsNode(state.vfs, action.path);
      const remainingTabs = state.editorTabs.filter(
        t => t.path !== action.path && !t.path.startsWith(action.path + '/'),
      );
      const activeStillExists = remainingTabs.some(t => t.path === state.activeEditorPath);
      return addToast(
        {
          ...state,
          vfs: nextVfs,
          selectedVfsPath: state.selectedVfsPath === action.path ? null : state.selectedVfsPath,
          editorTabs: remainingTabs,
          activeEditorPath: activeStillExists ? state.activeEditorPath : (remainingTabs.at(-1)?.path ?? null),
        },
        'info',
        `Видалено з віртуального дерева: ${action.path}`,
      );
    }

    case 'OPEN_EDITOR_FILE': {
      const existing = state.editorTabs.find(t => t.path === action.path);
      const tabs = existing
        ? state.editorTabs
        : [...state.editorTabs, { path: action.path, dirty: false, cursorLine: 1, cursorCol: 1 }];
      return {
        ...state,
        selectedVfsPath: action.path,
        editorTabs: tabs,
        activeEditorPath: action.path,
        layout: {
          ...state.layout,
          rightOpen: true,
          rightMode: 'editor',
        },
      };
    }

    case 'CLOSE_EDITOR_TAB': {
      const remaining = state.editorTabs.filter(t => t.path !== action.path);
      const nextActive =
        state.activeEditorPath === action.path ? (remaining.at(-1)?.path ?? null) : state.activeEditorPath;
      return {
        ...state,
        editorTabs: remaining,
        activeEditorPath: nextActive,
      };
    }

    case 'SET_ACTIVE_EDITOR_TAB':
      return { ...state, activeEditorPath: action.path, selectedVfsPath: action.path };

    case 'UPDATE_EDITOR_CONTENT': {
      const node = findVfsNode(state.vfs, action.path);
      if (!node || node.readOnly) return state;
      const dirty = (node.savedContent ?? '') !== action.content;
      return {
        ...state,
        vfs: updateVfsFileContent(state.vfs, action.path, current => ({ ...current, content: action.content })),
        editorTabs: state.editorTabs.map(tab => (tab.path === action.path ? { ...tab, dirty } : tab)),
      };
    }

    case 'SAVE_EDITOR_FILE': {
      const tab = state.editorTabs.find(t => t.path === action.path);
      const node = findVfsNode(state.vfs, action.path);
      if (!tab || !node || node.readOnly || tab.conflictDiskContent !== undefined || !tab.dirty) return state;
      return addToast(
        {
          ...state,
          vfs: updateVfsFileContent(state.vfs, action.path, current => ({
            ...current,
            savedContent: current.content ?? '',
          })),
          editorTabs: state.editorTabs.map(t =>
            t.path === action.path ? { ...t, dirty: false, lastSavedLabel: action.reason ?? 'Збережено' } : t,
          ),
        },
        'success',
        `${action.reason ?? 'Збережено'} у пам’яті: ${action.path}`,
      );
    }

    case 'UPDATE_EDITOR_CURSOR':
      return {
        ...state,
        editorTabs: state.editorTabs.map(t =>
          t.path === action.path ? { ...t, cursorLine: action.line, cursorCol: action.col } : t,
        ),
      };

    case 'RESOLVE_FILE_CONFLICT': {
      const tab = state.editorTabs.find(t => t.path === action.path);
      const node = findVfsNode(state.vfs, action.path);
      if (!tab || !node || tab.conflictDiskContent === undefined) return state;
      if (action.mode === 'compare') {
        const conflictDiffId = `diff-conflict-${action.path}`;
        const conflictDiff = {
          id: conflictDiffId,
          source: 'task' as const,
          path: action.path,
          status: 'M' as const,
          added: 2,
          removed: 2,
          before: tab.conflictDiskContent,
          after: node.content ?? '',
        };
        return {
          ...state,
          diffs: [conflictDiff, ...state.diffs.filter(d => d.id !== conflictDiffId)],
          activeDiffId: conflictDiffId,
          layout: { ...state.layout, rightOpen: true, rightMode: 'changes', diffSource: 'task' },
        };
      }
      if (action.mode === 'reload') {
        const disk = tab.conflictDiskContent;
        return addToast(
          {
            ...state,
            vfs: updateVfsFileContent(state.vfs, action.path, current => ({
              ...current,
              content: disk,
              savedContent: disk,
            })),
            editorTabs: state.editorTabs.map(t =>
              t.path === action.path ? { ...t, dirty: false, conflictDiskContent: undefined } : t,
            ),
          },
          'info',
          `Перечитано версію з диска (fixture): ${action.path}`,
        );
      }
      return addToast(
        {
          ...state,
          vfs: updateVfsFileContent(state.vfs, action.path, current => ({
            ...current,
            savedContent: current.content ?? '',
          })),
          editorTabs: state.editorTabs.map(t =>
            t.path === action.path ? { ...t, dirty: false, conflictDiskContent: undefined, lastSavedLabel: 'Перезаписано' } : t,
          ),
        },
        'success',
        `Локальну версію збережено поверх конфлікту: ${action.path}`,
      );
    }

    case 'SELECT_DIFF':
      return { ...state, activeDiffId: action.id };

    case 'CREATE_TERMINAL': {
      const id = nextId('term');
      const index = state.terminals.length + 1;
      const cwd = action.cwd ?? 'D:\\Demo\\continuum-arcade';
      const session = {
        id,
        title: `PowerShell ${index}`,
        cwd,
        status: 'ready' as const,
        lines: [
          `\x1b[36mPowerShell 7.4 (Нова симульована сесія #${index})\x1b[0m`,
          `\x1b[90mКаталог: ${cwd}\x1b[0m`,
        ],
      };
      return {
        ...state,
        terminals: [...state.terminals, session],
        activeTerminalId: id,
        layout: { ...state.layout, terminalOpen: true },
      };
    }

    case 'SELECT_TERMINAL':
      return { ...state, activeTerminalId: action.id };

    case 'RENAME_TERMINAL':
      return {
        ...state,
        terminals: state.terminals.map(t => (t.id === action.id ? { ...t, title: action.title.trim() || t.title } : t)),
      };

    case 'CLEAR_TERMINAL':
      return {
        ...state,
        terminals: state.terminals.map(t => (t.id === action.id ? { ...t, lines: [] } : t)),
      };

    case 'CLOSE_TERMINAL': {
      const remaining = state.terminals.filter(t => t.id !== action.id);
      const nextIdVal = state.activeTerminalId === action.id ? (remaining.at(-1)?.id ?? '') : state.activeTerminalId;
      return {
        ...state,
        terminals: remaining,
        activeTerminalId: nextIdVal,
        layout: remaining.length === 0 ? { ...state.layout, terminalOpen: false } : state.layout,
      };
    }

    case 'RUN_TERMINAL_COMMAND': {
      const target = state.terminals.find(t => t.id === action.id);
      if (!target) return state;
      const res = simulateTerminalCommand(action.command, target.cwd, state.vfs);
      return {
        ...state,
        terminals: state.terminals.map(t => {
          if (t.id !== action.id) return t;
          const promptLine = `\x1b[35mPS ${t.cwd}>\x1b[0m ${action.command}`;
          const nextLines = res.clear ? [] : [...t.lines, promptLine, ...res.outputLines];
          return {
            ...t,
            cwd: res.nextCwd ?? t.cwd,
            lines: nextLines,
          };
        }),
      };
    }

    case 'BROWSER_NAVIGATE': {
      const page = BROWSER_FIXTURE_PAGES[action.pageKey];
      return {
        ...state,
        browserTabs: state.browserTabs.map(tab => {
          if (tab.id !== state.activeBrowserTabId) return tab;
          const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), action.pageKey];
          return {
            ...tab,
            title: page.title,
            url: page.url,
            pageKey: action.pageKey,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
          };
        }),
      };
    }

    case 'BROWSER_HISTORY':
      return {
        ...state,
        browserTabs: state.browserTabs.map(tab => {
          if (tab.id !== state.activeBrowserTabId) return tab;
          if (action.direction === 'reload') return { ...tab };
          const delta = action.direction === 'back' ? -1 : 1;
          const nextIdx = Math.max(0, Math.min(tab.history.length - 1, tab.historyIndex + delta));
          const key = tab.history[nextIdx];
          const page = BROWSER_FIXTURE_PAGES[key];
          return { ...tab, historyIndex: nextIdx, pageKey: key, title: page.title, url: page.url };
        }),
      };

    case 'BROWSER_NEW_TAB': {
      const id = nextId('btab');
      const page = BROWSER_FIXTURE_PAGES.docs;
      return {
        ...state,
        browserTabs: [
          ...state.browserTabs,
          {
            id,
            title: page.title,
            url: page.url,
            pageKey: 'docs',
            history: ['docs'],
            historyIndex: 0,
            allowedForAgent: false,
            viewportWidth: 1280,
          },
        ],
        activeBrowserTabId: id,
      };
    }

    case 'BROWSER_SELECT_TAB':
      return { ...state, activeBrowserTabId: action.id };

    case 'BROWSER_CLOSE_TAB': {
      if (state.browserTabs.length <= 1) return state;
      const remaining = state.browserTabs.filter(t => t.id !== action.id);
      return {
        ...state,
        browserTabs: remaining,
        activeBrowserTabId: state.activeBrowserTabId === action.id ? remaining[0].id : state.activeBrowserTabId,
      };
    }

    case 'BROWSER_SET_VIEWPORT':
      return {
        ...state,
        browserTabs: state.browserTabs.map(t =>
          t.id === state.activeBrowserTabId ? { ...t, viewportWidth: action.width } : t,
        ),
      };

    case 'BROWSER_TOGGLE_ALLOW_AGENT':
      return {
        ...state,
        browserTabs: state.browserTabs.map(t =>
          t.id === state.activeBrowserTabId ? { ...t, allowedForAgent: !t.allowedForAgent } : t,
        ),
      };

    case 'MARK_INBOX_READ':
      return {
        ...state,
        inbox: state.inbox.map(item => (item.id === action.id ? { ...item, unread: false } : item)),
      };

    case 'TOGGLE_SKILL_ENABLED':
      return {
        ...state,
        skills: state.skills.map(s => (s.id === action.id ? { ...s, enabled: !s.enabled } : s)),
      };

    case 'TOGGLE_AUTONOMY': {
      const enabled = !state.autonomy.enabled;
      return {
        ...state,
        autonomy: {
          ...state.autonomy,
          enabled,
          statusLabel: enabled ? 'Активний цикл (fixture)' : 'Призупинено (вмикається вручну)',
          nextCycleLabel: enabled ? `Через ${state.autonomy.intervalMinutes} хв` : 'Очікує дозволу користувача',
        },
      };
    }

    case 'TOGGLE_EXPERIMENT':
      return {
        ...state,
        experiments: state.experiments.map(exp =>
          exp.id === action.id
            ? { ...exp, enabled: !exp.enabled, status: !exp.enabled ? 'Активний' : 'Вимкнено' }
            : exp,
        ),
      };

    case 'PATCH_SETTINGS': {
      const nextSettings = { ...state.settings, ...action.patch };
      const autonomousChanged = typeof action.patch.autonomous === 'boolean';
      return {
        ...state,
        settings: nextSettings,
        theme: action.patch.defaultTheme ?? state.theme,
        autonomy: autonomousChanged
          ? {
              ...state.autonomy,
              enabled: nextSettings.autonomous,
              statusLabel: nextSettings.autonomous ? 'Активний цикл (fixture)' : 'Призупинено (вмикається вручну)',
              nextCycleLabel: nextSettings.autonomous ? `Через ${nextSettings.interval} хв` : 'Очікує дозволу користувача',
            }
          : state.autonomy,
      };
    }

    case 'RESET_DEVELOPER_SETTINGS':
      return addToast(
        {
          ...state,
          settings: {
            ...state.settings,
            developerMode: false,
            resourceMode: 'auto',
            context: 8192,
            tokens: 1536,
            minContext: 4096,
            maxContext: 16384,
            maxOutputPerCall: 2048,
            temperature: 0.65,
            minTemperature: 0.1,
            maxTemperature: 0.75,
            thinkingMode: 'auto',
            thinking: false,
            taskBudgetMode: 'fixed',
            maxTaskTokens: 16384,
            taskInitialTokens: 16384,
            maxTaskSeconds: 300,
            maxIterations: 16,
            maxToolCalls: 60,
            maxStageRetries: 2,
            vramBudgetMb: 14336,
            keepAlive: 60,
            backgroundMaxContext: 8192,
          },
        },
        'info',
        'Параметри розробника скинуто до автоматичного режиму.',
      );

    case 'SIMULATE_MODEL_CALIBRATION':
      return addToast(
        {
          ...state,
          models: state.models.map(m =>
            m.id === action.modelId ? { ...m, calibration: 'Відкалібровано' } : m,
          ),
        },
        'success',
        `Демо-калібрування завершено для ${action.modelId} (fixture).`,
      );

    case 'PUSH_TOAST':
      return addToast(state, action.toast.tone, action.toast.message);

    case 'DISMISS_TOAST':
      return {
        ...state,
        toasts: state.toasts.filter(t => t.id !== action.id),
      };
  }
}

interface StoreContextValue {
  state: PrototypeState;
  dispatch: Dispatch<PrototypeAction>;
  openRightMode: (mode: RightMode) => void;
  expandAllFolders: () => void;
}

const PrototypeContext = createContext<StoreContextValue | null>(null);

export function PrototypeProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(prototypeReducer, undefined, createInitialState);

  useEffect(() => {
    savePersistedPreferences(state);
  }, [
    state.scenarioId,
    state.theme,
    state.screen,
    state.activeChatId,
    state.layout,
    state.expandedPaths,
    state.activeTerminalId,
    state.activeBrowserTabId,
  ]);

  useEffect(() => {
    if (!state.toasts.length) return;
    const latest = state.toasts[0];
    const timer = window.setTimeout(() => {
      dispatch({ type: 'DISMISS_TOAST', id: latest.id });
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [state.toasts]);

  const openRightMode = (mode: RightMode) => {
    dispatch({ type: 'PATCH_LAYOUT', patch: { rightOpen: true, rightMode: mode } });
  };

  const expandAllFolders = () => {
    const all = collectAllFolderPaths(state.vfs);
    for (const path of all) {
      if (!state.expandedPaths.includes(path)) {
        dispatch({ type: 'TOGGLE_EXPAND_FOLDER', path });
      }
    }
  };

  return (
    <PrototypeContext.Provider value={{ state, dispatch, openRightMode, expandAllFolders }}>
      {children}
    </PrototypeContext.Provider>
  );
}

export function usePrototype(): StoreContextValue {
  const ctx = useContext(PrototypeContext);
  if (!ctx) throw new Error('usePrototype must be used inside PrototypeProvider');
  return ctx;
}
