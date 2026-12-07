import type {
  DemoChat,
  DemoMessage,
  DemoModel,
  DemoProject,
  PermissionMap,
  PermissionPreset,
} from '../state/types';

export const PRESET_LABELS: Record<PermissionPreset, string> = {
  none: 'Без доступу',
  read_only: 'Тільки читання',
  ask: 'За дозволом',
  full: 'Повний доступ',
  custom: 'Власні дозволи',
};

export const PRESET_DESCRIPTIONS: Record<PermissionPreset, string> = {
  none: 'Агент лише відповідає в чаті без доступу до файлів і команд.',
  read_only: 'Дозволено читання файлів, пошук і перегляд Git без змін.',
  ask: 'Читання дозволене, зміни файлів та команди вимагають підтвердження.',
  full: 'Повний доступ у межах прив’язаної папки проєкту.',
  custom: 'Тонке налаштування 13 окремих дозволів робочої папки.',
};

export const PERMISSION_LABELS: Array<[keyof PermissionMap, string]> = [
  ['read', 'Читання файлів'],
  ['search', 'Пошук по дереву'],
  ['create', 'Створення файлів'],
  ['edit', 'Редагування файлів'],
  ['mkdir', 'Створення папок'],
  ['move', 'Перейменування / переміщення'],
  ['delete', 'Видалення файлів'],
  ['terminal', 'Команди термінала'],
  ['git', 'Операції Git'],
  ['install', 'Встановлення залежностей'],
  ['devServer', 'Запуск dev-серверів'],
  ['tests', 'Запуск тестів і збірок'],
  ['network', 'Доступ до мережі'],
];

export function resolvePresetPermissions(preset: PermissionPreset): PermissionMap {
  if (preset === 'none') {
    return {
      read: false, search: false, create: false, edit: false, mkdir: false,
      move: false, delete: false, terminal: false, git: false, install: false,
      devServer: false, tests: false, network: false,
    };
  }
  if (preset === 'read_only') {
    return {
      read: true, search: true, create: false, edit: false, mkdir: false,
      move: false, delete: false, terminal: false, git: false, install: false,
      devServer: false, tests: false, network: false,
    };
  }
  if (preset === 'ask') {
    return {
      read: true, search: true, create: false, edit: false, mkdir: false,
      move: false, delete: false, terminal: false, git: false, install: false,
      devServer: false, tests: false, network: false,
    };
  }
  return {
    read: true, search: true, create: true, edit: true, mkdir: true,
    move: true, delete: true, terminal: true, git: true, install: true,
    devServer: true, tests: true, network: false,
  };
}

export function createDemoModels(): DemoModel[] {
  return [
    {
      id: 'qwen3.5:9b',
      shortName: 'Qwen 3.5 · 9B',
      fullTag: 'qwen3.5:9b-q4_K_M',
      quantization: 'Q4_K_M',
      params: '9B',
      capabilities: ['Tools', 'Vision', 'Thinking'],
      compatibility: 'Сумісна',
      calibration: 'Відкалібровано',
      selectable: true,
      fixtureNote: 'Демо-модель (fixture)',
    },
    {
      id: 'qwen3.5:35b-a3b',
      shortName: 'Qwen 3.5 · 35B MoE',
      fullTag: 'qwen3.5:35b-a3b-q4_K_M',
      quantization: 'Q4_K_M',
      params: '35B MoE',
      capabilities: ['Tools', 'Thinking'],
      compatibility: 'Потрібен offload',
      calibration: 'Оцінка',
      selectable: true,
      warning: 'Частковий CPU offload у цьому fixture',
      fixtureNote: 'Демо-модель (fixture)',
    },
    {
      id: 'llama3.3:8b',
      shortName: 'Llama 3.3 · 8B',
      fullTag: 'llama3.3:8b-instruct-q5_K_M',
      quantization: 'Q5_K_M',
      params: '8B',
      capabilities: ['Tools'],
      compatibility: 'Сумісна',
      calibration: 'Відкалібровано',
      selectable: true,
      fixtureNote: 'Демо-модель (fixture)',
    },
    {
      id: 'deepseek-r1:14b',
      shortName: 'DeepSeek R1 · 14B',
      fullTag: 'deepseek-r1:14b-q4_0',
      quantization: 'Q4_0',
      params: '14B',
      capabilities: ['Thinking'],
      compatibility: 'Обмежений VRAM',
      calibration: 'Не відкалібровано',
      selectable: true,
      warning: 'Без підтвердженої підтримки Tools (fixture)',
      fixtureNote: 'Демо-модель (fixture)',
    },
    {
      id: 'qwen2.5:72b',
      shortName: 'Qwen 2.5 · 72B',
      fullTag: 'qwen2.5:72b-q4_0',
      quantization: 'Q4_0',
      params: '72B',
      capabilities: ['Tools'],
      compatibility: 'Несумісна',
      calibration: 'Не відкалібровано',
      selectable: false,
      warning: 'Недостатньо пам’яті у демонстраційному профілі',
      fixtureNote: 'Демо-модель (fixture)',
    },
  ];
}

export function createDemoProjects(): DemoProject[] {
  return [
    {
      id: 'proj-arcade',
      name: 'Continuum Arcade',
      folderPath: 'D:\\Demo\\continuum-arcade',
      instructions: 'Дотримуватися строгого TypeScript, детермінованого ігрового циклу та чистих модулів без циклічних залежностей.',
      defaultModel: 'qwen3.5:9b',
      description: 'Демонстраційний аркадний рушій на TypeScript + Vite.',
      memoryScope: 'global_and_project',
      defaultMemoryPolicy: 'normal',
      defaultPermissionPreset: 'ask',
      skillIds: ['skill-bem', 'skill-ts'],
      extraFolders: ['D:\\Demo\\shared-assets'],
      references: ['Архітектурна нотатка v1.2'],
      pinned: true,
      collapsed: false,
      archived: false,
    },
    {
      id: 'proj-docs',
      name: 'Аналітика документів',
      folderPath: 'D:\\Demo\\docs-analytics',
      instructions: 'Формувати структуровані підсумки українською мовою.',
      defaultModel: 'llama3.3:8b',
      description: 'Обробка демонстраційних специфікацій.',
      memoryScope: 'project_only',
      defaultMemoryPolicy: 'read-only',
      defaultPermissionPreset: 'read_only',
      skillIds: [],
      extraFolders: [],
      references: [],
      pinned: false,
      collapsed: false,
      archived: false,
    },
    {
      id: 'proj-archived',
      name: 'Старий прототип 2025',
      folderPath: null,
      instructions: '',
      defaultModel: 'qwen3.5:9b',
      description: 'Архівний проєкт без папки.',
      memoryScope: 'none',
      defaultMemoryPolicy: 'isolated',
      defaultPermissionPreset: 'none',
      skillIds: [],
      extraFolders: [],
      references: [],
      pinned: false,
      collapsed: true,
      archived: true,
    },
  ];
}

export function createDemoChats(many = false): DemoChat[] {
  const base: DemoChat[] = [
    {
      id: 'chat-proj-1',
      title: 'Оптимізація ігрового циклу',
      projectId: 'proj-arcade',
      folderPath: 'D:\\Demo\\continuum-arcade',
      temporary: false,
      pinned: true,
      archived: false,
      unread: false,
      running: false,
      modelId: 'qwen3.5:9b',
      permissionPreset: 'ask',
      customPermissions: resolvePresetPermissions('ask'),
      memoryPolicy: 'normal',
      pinnedSkillIds: ['skill-ts'],
      updatedAtLabel: '21:05',
    },
    {
      id: 'chat-proj-2',
      title: 'Перевірка інтерфейсу HUD',
      projectId: 'proj-arcade',
      folderPath: 'D:\\Demo\\continuum-arcade',
      temporary: false,
      pinned: false,
      archived: false,
      unread: true,
      running: false,
      modelId: 'qwen3.5:9b',
      permissionPreset: 'read_only',
      customPermissions: resolvePresetPermissions('read_only'),
      memoryPolicy: 'normal',
      pinnedSkillIds: [],
      updatedAtLabel: '20:42',
    },
    {
      id: 'chat-docs-1',
      title: 'Підсумок специфікації UI',
      projectId: 'proj-docs',
      folderPath: 'D:\\Demo\\docs-analytics',
      temporary: false,
      pinned: false,
      archived: false,
      unread: false,
      running: false,
      modelId: 'llama3.3:8b',
      permissionPreset: 'read_only',
      customPermissions: resolvePresetPermissions('read_only'),
      memoryPolicy: 'read-only',
      pinnedSkillIds: [],
      updatedAtLabel: '19:15',
    },
    {
      id: 'chat-indep-1',
      title: 'Ідеї архітектури дизайн-системи',
      projectId: null,
      folderPath: null,
      temporary: false,
      pinned: false,
      archived: false,
      unread: false,
      running: false,
      modelId: 'qwen3.5:9b',
      permissionPreset: 'none',
      customPermissions: resolvePresetPermissions('none'),
      memoryPolicy: 'normal',
      pinnedSkillIds: ['skill-bem'],
      updatedAtLabel: '18:20',
    },
    {
      id: 'chat-archived-1',
      title: 'Завершена міграція токенів',
      projectId: null,
      folderPath: null,
      temporary: false,
      pinned: false,
      archived: true,
      unread: false,
      running: false,
      modelId: 'llama3.3:8b',
      permissionPreset: 'none',
      customPermissions: resolvePresetPermissions('none'),
      memoryPolicy: 'isolated',
      pinnedSkillIds: [],
      updatedAtLabel: 'Вчора',
    },
  ];

  if (!many) return base;

  const extra: DemoChat[] = Array.from({ length: 24 }, (_, idx) => ({
    id: `chat-extra-${idx + 1}`,
    title: `Сценарій перевірки #${idx + 1}: дуже довга назва чату для перевірки ellipsis у бічній панелі`,
    projectId: idx % 3 === 0 ? 'proj-arcade' : null,
    folderPath: idx % 3 === 0 ? 'D:\\Demo\\continuum-arcade' : null,
    temporary: false,
    pinned: idx === 0,
    archived: false,
    unread: idx % 5 === 0,
    running: idx === 1,
    modelId: 'qwen3.5:9b',
    permissionPreset: idx % 3 === 0 ? 'read_only' : 'none',
    customPermissions: resolvePresetPermissions(idx % 3 === 0 ? 'read_only' : 'none'),
    memoryPolicy: 'normal',
    pinnedSkillIds: [],
    updatedAtLabel: `${10 + (idx % 12)}:${String((idx * 7) % 60).padStart(2, '0')}`,
  }));

  return [...base, ...extra];
}

export function createLongHistoryMessages(chatId: string): DemoMessage[] {
  return [
    {
      id: 'msg-lh-1',
      chatId,
      role: 'user',
      content: 'Проаналізуй `src/main.ts` та `src/player.ts` і запропонуй спосіб зробити ігровий цикл незалежним від частоти кадрів.',
      timestamp: '20:55',
    },
    {
      id: 'msg-lh-2',
      chatId,
      role: 'agent',
      content: `Я переглянув структуру ігрового циклу. Основна проблема полягала у фіксованому кроці \`0.016\` с без урахування реального часу між кадрами.

### Що варто змінити

1. Обчислити \`deltaSec\` через \`performance.now()\` з обмеженням верхньої межі до \`0.05\` с.
2. Передати \`PlayerConfig\` через конструктор \`PlayerController\`.
3. Винести логіку підрахунку комбо у чисту функцію \`applyHit\`.

| Модуль | Призначення | Статус |
|---|---|---|
| \`src/engine/loop.ts\` | Дельта-таймер та \`requestAnimationFrame\` | Оновлено |
| \`src/player.ts\` | Конфігурована швидкість та стрибок | Оновлено |
| \`src/game.ts\` | Система комбо-очок | Новий файл |

\`\`\`ts
const dt = Math.min(0.05, (now - this.lastTime) / 1000);
this.player.update(dt, moveAxis);
\`\`\``,
      timestamp: '20:56',
      run: {
        id: 'run-lh-1',
        chatId,
        status: 'completed',
        summary: 'Завершено аналіз та підготовку патча за 4 кроки',
        elapsedLabel: '3.2 с',
        inferenceParams: {
          profile: 'simple_code',
          numCtx: 16384,
          numPredict: 2048,
          temperature: 0.2,
          thinking: 'auto',
        },
        operations: [
          { id: 'op-1', label: 'Аналізує структуру проєкту', status: 'completed', durationLabel: '0.4 с' },
          { id: 'op-2', label: 'Читає package.json', target: 'package.json', status: 'completed', durationLabel: '0.2 с' },
          { id: 'op-3', label: 'Редагує src/player.ts', target: 'src/player.ts', status: 'completed', durationLabel: '1.4 с' },
          { id: 'op-4', label: 'Перевіряє результат', status: 'completed', durationLabel: '1.2 с' },
        ],
      },
    },
    {
      id: 'msg-lh-3',
      chatId,
      role: 'user',
      content: 'Добре, додай також обмеження комбо до x5 та перевір сумісність із HUD.',
      timestamp: '21:01',
    },
    {
      id: 'msg-lh-4',
      chatId,
      role: 'agent',
      content: `Обмеження множника комбо до \`x5\` вже додано в [src/game.ts](c2://file/src/game.ts) і сумісно з \`HudOverlay\`:

- Початковий множник: \`1\`.
- Максимальний множник: \`Math.min(nextCombo, 5)\`.
- Усі модульні тести проходять у демонстраційній збірці.`,
      timestamp: '21:02',
    },
  ];
}
