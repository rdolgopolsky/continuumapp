import { createInitialBrowserTabs } from '../fixtures/browser';
import {
  createDemoChats,
  createDemoModels,
  createDemoProjects,
  createLongHistoryMessages,
  resolvePresetPermissions,
} from '../fixtures/data';
import { createInitialDiffs, createStandardVfs } from '../fixtures/files';
import {
  createInitialAuditLogs,
  createInitialAutonomy,
  createInitialExperiments,
  createInitialInbox,
  createInitialMemories,
  createInitialSettings,
  createInitialSkills,
  createInitialTasks,
} from '../fixtures/secondary';
import { createInitialTerminals } from '../fixtures/terminals';
import type { ActiveScenarioId, PrototypeState } from '../state/types';

export interface ScenarioDescriptor {
  id: ActiveScenarioId;
  label: string;
}

export const SCENARIO_LIST: ScenarioDescriptor[] = [
  { id: 'new-independent-chat', label: '1. Новий незалежний чат' },
  { id: 'project-chat', label: '2. Проєктний чат' },
  { id: 'long-history', label: '3. Чат із довгою історією' },
  { id: 'active-run', label: '4. Активний AgentRun' },
  { id: 'execution-plan', label: '5. Багатоетапний ExecutionPlan' },
  { id: 'agent-error', label: '6. Помилка агента' },
  { id: 'permission-request', label: '7. Запит додаткового дозволу' },
  { id: 'paused-task', label: '8. Призупинене завдання' },
  { id: 'file-explorer', label: '9. Відкритий File Explorer' },
  { id: 'multi-tab-editor', label: '10. Редактор із декількома вкладками' },
  { id: 'dirty-editor', label: '11. Редактор із незбереженими змінами' },
  { id: 'file-conflict', label: '12. Конфлікт файлу' },
  { id: 'live-file-activity', label: '13. Активна файлова операція агента' },
  { id: 'diff-viewer', label: '14. Diff Viewer' },
  { id: 'browser-workspace', label: '15. Інтегрований браузер' },
  { id: 'multi-terminal', label: '16. Декілька терміналів' },
  { id: 'resource-warning', label: '17. Ресурсне попередження' },
  { id: 'ollama-offline', label: '18. Недоступність Ollama' },
  { id: 'large-project', label: '19. Великий проєкт (багато файлів)' },
  { id: 'large-chat-list', label: '20. Великий список чатів' },
];

export function buildScenarioState(
  scenarioId: ActiveScenarioId,
  overrides?: { theme?: 'dark' | 'light'; demoHudVisible?: boolean },
): PrototypeState {
  const projects = createDemoProjects();
  const chats = createDemoChats(scenarioId === 'large-chat-list');
  const models = createDemoModels();
  const vfs = createStandardVfs({
    large: scenarioId === 'large-project',
    liveActivity: scenarioId === 'live-file-activity',
  });

  const base: PrototypeState = {
    scenarioId,
    theme: overrides?.theme ?? 'dark',
    screen: 'chat',
    viewportPreset: 'auto',
    demoHudOpen: true,
    demoHudVisible: overrides?.demoHudVisible ?? true,
    ollamaOnline: scenarioId !== 'ollama-offline',
    resourceTelemetryState: scenarioId === 'resource-warning' ? 'warning' : scenarioId === 'ollama-offline' ? 'unavailable' : 'normal',
    layout: {
      sidebarOpen: true,
      sidebarWidth: 256,
      rightOpen: true,
      rightWidth: 480,
      rightExpanded: false,
      rightMode: 'files',
      explorerSplitWidth: 210,
      explorerBesideEditor: true,
      terminalOpen: false,
      terminalHeight: 240,
      autoSaveOnBlur: true,
      followAgent: false,
      diffSource: 'task',
      diffSideBySide: true,
    },
    projects,
    chats,
    activeChatId: 'chat-proj-1',
    messages: createLongHistoryMessages('chat-proj-1'),
    composerText: '',
    composerAttachments: [],
    models,
    vfs,
    expandedPaths: ['src', 'src/engine', 'src/ui'],
    selectedVfsPath: 'src/main.ts',
    editorTabs: [
      { path: 'src/main.ts', dirty: false, cursorLine: 5, cursorCol: 14 },
      { path: 'src/player.ts', dirty: false, cursorLine: 11, cursorCol: 3 },
      { path: 'package.json', dirty: false, cursorLine: 1, cursorCol: 1 },
    ],
    activeEditorPath: 'src/main.ts',
    diffs: createInitialDiffs(),
    activeDiffId: 'diff-task-player',
    terminals: createInitialTerminals(),
    activeTerminalId: 'term-ps-1',
    browserTabs: createInitialBrowserTabs(),
    activeBrowserTabId: 'btab-1',
    inbox: createInitialInbox(),
    tasks: createInitialTasks(),
    memories: createInitialMemories(),
    skills: createInitialSkills(),
    autonomy: createInitialAutonomy(),
    experiments: createInitialExperiments(),
    auditLogs: createInitialAuditLogs(),
    settings: createInitialSettings(),
    projectDialogMode: { open: false, projectId: null },
    toasts: [],
  };

  if (scenarioId === 'new-independent-chat') {
    base.activeChatId = 'chat-indep-1';
    base.messages = [];
    base.layout.rightOpen = false;
    base.layout.terminalOpen = false;
  } else if (scenarioId === 'project-chat') {
    base.activeChatId = 'chat-proj-1';
    base.layout.rightOpen = true;
    base.layout.rightMode = 'editor';
  } else if (scenarioId === 'long-history') {
    base.activeChatId = 'chat-proj-1';
    const extra = createLongHistoryMessages('chat-proj-1');
    base.messages = [
      ...extra,
      {
        id: 'msg-lh-5',
        chatId: 'chat-proj-1',
        role: 'user',
        content: 'Підготуй стислу таблицю результатів перевірки.',
        timestamp: '21:05',
      },
      {
        id: 'msg-lh-6',
        chatId: 'chat-proj-1',
        role: 'agent',
        content: 'Готово. Обидва модулі проходять типізацію без зауважень, продуктивність циклу стабільна на 60 FPS.',
        timestamp: '21:06',
      },
    ];
    base.layout.rightOpen = false;
  } else if (scenarioId === 'active-run') {
    base.chats = base.chats.map(c => (c.id === 'chat-proj-1' ? { ...c, running: true } : c));
    base.messages = [
      {
        id: 'msg-ar-1',
        chatId: 'chat-proj-1',
        role: 'user',
        content: 'Онови фізику стрибка та перевір збірку проєкту.',
        timestamp: '21:08',
      },
      {
        id: 'msg-ar-2',
        chatId: 'chat-proj-1',
        role: 'agent',
        content: 'Виконую оновлення параметрів гравця та готую перевірку збірки…',
        timestamp: '21:08',
        run: {
          id: 'run-active-1',
          chatId: 'chat-proj-1',
          status: 'running',
          summary: 'Редагує src/player.ts',
          elapsedLabel: '4.1 с',
          inferenceParams: {
            profile: 'refactoring',
            numCtx: 16384,
            numPredict: 2048,
            temperature: 0.2,
            thinking: 'on',
          },
          operations: [
            { id: 'op-a1', label: 'Аналізує структуру проєкту', status: 'completed', durationLabel: '0.5 с' },
            { id: 'op-a2', label: 'Читає package.json', target: 'package.json', status: 'completed', durationLabel: '0.2 с' },
            { id: 'op-a3', label: 'Редагує src/player.ts', target: 'src/player.ts', status: 'running' },
            { id: 'op-a4', label: 'Запускає збірку', status: 'pending' },
          ],
        },
      },
    ];
  } else if (scenarioId === 'execution-plan') {
    base.chats = base.chats.map(c => (c.id === 'chat-proj-1' ? { ...c, running: true } : c));
    base.messages = [
      {
        id: 'msg-ep-1',
        chatId: 'chat-proj-1',
        role: 'user',
        content: 'Реалізуй дельта-таймер, систему комбо та інтеграцію з HUD за планом.',
        timestamp: '21:04',
      },
      {
        id: 'msg-ep-2',
        chatId: 'chat-proj-1',
        role: 'agent',
        content: 'Виконую багатоетапний план із перевіркою критеріїв після кожного етапу.',
        timestamp: '21:05',
        run: {
          id: 'run-plan-1',
          chatId: 'chat-proj-1',
          status: 'running',
          summary: 'Етап 2 з 4 · Оновлення PlayerController та комбо',
          elapsedLabel: '18 с',
          inferenceParams: {
            profile: 'architecture_planning',
            numCtx: 24576,
            numPredict: 3072,
            temperature: 0.2,
            thinking: 'on',
          },
          operations: [
            { id: 'op-p1', label: 'Аналізує структуру проєкту', status: 'completed', durationLabel: '0.8 с' },
            { id: 'op-p2', label: 'Редагує src/player.ts', target: 'src/player.ts', status: 'completed', durationLabel: '2.1 с' },
            { id: 'op-p3', label: 'Перевіряє результат', target: 'tests/player.test.ts', status: 'running' },
          ],
          plan: {
            id: 'plan-1',
            title: 'Стабілізація ігрового рушія',
            status: 'running',
            progressPercent: 50,
            elapsedLabel: '18 с',
            tokensUsed: 4280,
            tokensBudget: 16000,
            stages: [
              { id: 'st-1', title: 'Аудит ігрового циклу та дельта-часу', status: 'completed' },
              { id: 'st-2', title: 'Рефакторинг PlayerController і комбо', status: 'completed' },
              { id: 'st-3', title: 'Оновлення HUD-оверлею', status: 'running' },
              { id: 'st-4', title: 'Фінальна перевірка збірки та тестів', status: 'pending' },
            ],
            pendingCriteria: ['Оновити відображення комбо у src/ui/hud.tsx', 'Підтвердити npm run build без помилок'],
          },
        },
      },
    ];
    base.layout.rightMode = 'activity';
  } else if (scenarioId === 'agent-error') {
    base.messages = [
      {
        id: 'msg-err-1',
        chatId: 'chat-proj-1',
        role: 'user',
        content: 'Онови файл ліцензії та виконай збірку.',
        timestamp: '21:00',
      },
      {
        id: 'msg-err-2',
        chatId: 'chat-proj-1',
        role: 'agent',
        content: 'Виконання зупинено через помилку доступу до read-only ресурсу.',
        timestamp: '21:01',
        run: {
          id: 'run-err-1',
          chatId: 'chat-proj-1',
          status: 'failed',
          summary: 'Помилка: файл LICENSE доступний лише для читання',
          elapsedLabel: '1.4 с',
          stopReason: 'permission_denied',
          inferenceParams: {
            profile: 'tool_execution',
            numCtx: 8192,
            numPredict: 1024,
            temperature: 0.15,
            thinking: 'off',
          },
          operations: [
            { id: 'op-e1', label: 'Читає LICENSE', target: 'LICENSE', status: 'completed', durationLabel: '0.2 с' },
            { id: 'op-e2', label: 'Запис у LICENSE', target: 'LICENSE', status: 'failed', error: 'Відмовлено: захищений або read-only файл' },
          ],
        },
      },
    ];
  } else if (scenarioId === 'permission-request') {
    base.chats = base.chats.map(c =>
      c.id === 'chat-proj-1'
        ? { ...c, running: true, permissionPreset: 'ask', customPermissions: resolvePresetPermissions('ask') }
        : c,
    );
    base.messages = [
      {
        id: 'msg-pr-1',
        chatId: 'chat-proj-1',
        role: 'user',
        content: 'Запусти модульні тести для перевірки змін.',
        timestamp: '21:06',
      },
      {
        id: 'msg-pr-2',
        chatId: 'chat-proj-1',
        role: 'agent',
        content: 'Очікую вашого підтвердження перед виконанням команди тестів.',
        timestamp: '21:06',
        run: {
          id: 'run-perm-1',
          chatId: 'chat-proj-1',
          status: 'waiting',
          summary: 'Очікує дозволу на запуск тестів',
          elapsedLabel: '2.0 с',
          inferenceParams: {
            profile: 'tool_execution',
            numCtx: 8192,
            numPredict: 1024,
            temperature: 0.2,
            thinking: 'auto',
          },
          operations: [
            { id: 'op-pr1', label: 'Читає tests/player.test.ts', target: 'tests/player.test.ts', status: 'completed', durationLabel: '0.3 с' },
            { id: 'op-pr2', label: 'Запускає збірку й тести', target: 'npm test', status: 'waiting' },
          ],
          approval: {
            id: 'apr-1',
            tool: 'terminal_run_tests',
            summary: 'Агент запитує разовий дозвіл на запуск тестової команди у демонстраційному проєкті.',
            commandOrPath: 'npm test -- tests/player.test.ts',
            status: 'pending',
          },
        },
      },
    ];
  } else if (scenarioId === 'paused-task') {
    base.messages = [
      {
        id: 'msg-pt-1',
        chatId: 'chat-proj-1',
        role: 'user',
        content: 'Проведи повний рефакторинг фізики та тестів.',
        timestamp: '20:50',
      },
      {
        id: 'msg-pt-2',
        chatId: 'chat-proj-1',
        role: 'agent',
        content: 'План призупинено на етапі 2. Контрольну точку збережено, ви можете продовжити виконання в будь-який момент.',
        timestamp: '20:52',
        run: {
          id: 'run-paused-1',
          chatId: 'chat-proj-1',
          status: 'paused',
          summary: 'Призупинено на етапі 2 з 3',
          elapsedLabel: '12 с',
          stopReason: 'user_cancelled',
          inferenceParams: {
            profile: 'refactoring',
            numCtx: 16384,
            numPredict: 2048,
            temperature: 0.2,
            thinking: 'auto',
          },
          operations: [
            { id: 'op-pt1', label: 'Аналізує структуру проєкту', status: 'completed', durationLabel: '0.6 с' },
            { id: 'op-pt2', label: 'Редагує src/engine/physics.ts', target: 'src/engine/physics.ts', status: 'completed', durationLabel: '1.8 с' },
          ],
          plan: {
            id: 'plan-paused-1',
            title: 'Оновлення фізики та тестів',
            status: 'paused',
            progressPercent: 33,
            elapsedLabel: '12 с',
            tokensUsed: 3100,
            tokensBudget: 12000,
            stages: [
              { id: 'pst-1', title: 'Аналіз гравітації', status: 'completed' },
              { id: 'pst-2', title: 'Оновлення колізій', status: 'paused' },
              { id: 'pst-3', title: 'Перевірка тестів', status: 'pending' },
            ],
            pendingCriteria: ['Завершити оновлення колізій'],
          },
        },
      },
    ];
  } else if (scenarioId === 'file-explorer') {
    base.layout.rightOpen = true;
    base.layout.rightMode = 'files';
  } else if (scenarioId === 'multi-tab-editor') {
    base.layout.rightOpen = true;
    base.layout.rightWidth = 640;
    base.layout.rightMode = 'editor';
    base.editorTabs = [
      { path: 'src/main.ts', dirty: false, cursorLine: 4, cursorCol: 10 },
      { path: 'src/player.ts', dirty: false, cursorLine: 15, cursorCol: 8 },
      { path: 'src/engine/loop.ts', dirty: false, cursorLine: 9, cursorCol: 2 },
      { path: 'src/game.ts', dirty: false, cursorLine: 1, cursorCol: 1 },
      { path: 'package.json', dirty: false, cursorLine: 2, cursorCol: 4 },
      { path: 'LICENSE', dirty: false, cursorLine: 1, cursorCol: 1 },
    ];
    base.activeEditorPath = 'src/player.ts';
  } else if (scenarioId === 'dirty-editor') {
    base.layout.rightOpen = true;
    base.layout.rightWidth = 620;
    base.layout.rightMode = 'editor';
    base.vfs = base.vfs.map(node => {
      if (node.path !== 'src' || !node.children) return node;
      return {
        ...node,
        children: node.children.map(child =>
          child.path === 'src/player.ts'
            ? { ...child, content: (child.savedContent ?? '') + '\nexport const PLAYER_VERSION = 2;\n' }
            : child,
        ),
      };
    });
    base.editorTabs = [
      { path: 'src/player.ts', dirty: true, cursorLine: 25, cursorCol: 1 },
      { path: 'src/main.ts', dirty: false, cursorLine: 1, cursorCol: 1 },
    ];
    base.activeEditorPath = 'src/player.ts';
  } else if (scenarioId === 'file-conflict') {
    base.layout.rightOpen = true;
    base.layout.rightWidth = 620;
    base.layout.rightMode = 'editor';
    const localEdit = '// Локальні незбережені правки користувача\nexport const PLAYER_SPEED = 300;\n';
    const diskEdit = '// Версія, оновлена агентом на диску\nexport const PLAYER_SPEED = 260;\nexport const JUMP_BOOST = 1.15;\n';
    base.vfs = base.vfs.map(node => {
      if (node.path !== 'src' || !node.children) return node;
      return {
        ...node,
        children: node.children.map(child =>
          child.path === 'src/player.ts'
            ? { ...child, content: localEdit, savedContent: diskEdit }
            : child,
        ),
      };
    });
    base.editorTabs = [
      { path: 'src/player.ts', dirty: true, conflictDiskContent: diskEdit, cursorLine: 2, cursorCol: 1 },
      { path: 'src/main.ts', dirty: false, cursorLine: 1, cursorCol: 1 },
    ];
    base.activeEditorPath = 'src/player.ts';
  } else if (scenarioId === 'live-file-activity') {
    base.layout.rightOpen = true;
    base.layout.rightWidth = 640;
    base.layout.rightMode = 'editor';
    base.layout.followAgent = true;
    base.activeEditorPath = 'src/player.ts';
    base.chats = base.chats.map(c => (c.id === 'chat-proj-1' ? { ...c, running: true } : c));
  } else if (scenarioId === 'diff-viewer') {
    base.layout.rightOpen = true;
    base.layout.rightWidth = 660;
    base.layout.rightMode = 'changes';
  } else if (scenarioId === 'browser-workspace') {
    base.layout.rightOpen = true;
    base.layout.rightWidth = 540;
    base.layout.rightMode = 'browser';
  } else if (scenarioId === 'multi-terminal') {
    base.layout.terminalOpen = true;
    base.layout.terminalHeight = 260;
  } else if (scenarioId === 'resource-warning') {
    base.layout.rightOpen = true;
    base.layout.rightMode = 'resources';
    base.resourceTelemetryState = 'warning';
  } else if (scenarioId === 'ollama-offline') {
    base.ollamaOnline = false;
    base.layout.rightOpen = true;
    base.layout.rightMode = 'resources';
    base.resourceTelemetryState = 'unavailable';
  } else if (scenarioId === 'large-project') {
    base.layout.rightOpen = true;
    base.layout.rightMode = 'files';
    base.expandedPaths = ['src', 'src/modules', 'src/engine'];
  } else if (scenarioId === 'large-chat-list') {
    base.layout.sidebarOpen = true;
    base.layout.rightOpen = false;
  }

  return base;
}
