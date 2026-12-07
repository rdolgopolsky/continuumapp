import type {
  DemoAuditLogItem,
  DemoAutonomyState,
  DemoExperimentItem,
  DemoInboxItem,
  DemoMemoryRecord,
  DemoSettings,
  DemoSkillItem,
  DemoTaskItem,
} from '../state/types';

export function createInitialInbox(): DemoInboxItem[] {
  return [
    {
      id: 'inb-1',
      group: 'Сьогодні',
      title: 'Аудит ігрового циклу завершено',
      preview: 'Підтверджено дельта-таймер у src/engine/loop.ts та підготовлено diff для перегляду.',
      source: 'Continuum Arcade',
      timestamp: '21:04',
      unread: true,
      chatId: 'chat-proj-1',
    },
    {
      id: 'inb-2',
      group: 'Сьогодні',
      title: 'Потрібен дозвіл на запуск тестів',
      preview: 'Агент очікує підтвердження команди vitest run у просторі проєкту.',
      source: 'Continuum Arcade',
      timestamp: '20:48',
      unread: true,
      chatId: 'chat-proj-2',
    },
    {
      id: 'inb-3',
      group: 'Раніше',
      title: 'Нічна консолідація пам’яті',
      preview: 'Стиснуто 4 епізодичні записи без зміни фактів користувача.',
      source: 'Автономність',
      timestamp: 'Вчора',
      unread: false,
    },
  ];
}

export function createInitialTasks(): DemoTaskItem[] {
  return [
    {
      id: 'tsk-1',
      title: 'Рефакторинг PlayerController та дельта-часу',
      project: 'Continuum Arcade',
      status: 'active',
      progress: 65,
      updatedAt: 'Щойно',
      summary: 'Виконано 2 з 3 етапів, триває перевірка модульних тестів.',
    },
    {
      id: 'tsk-2',
      title: 'Індексація нових довідкових матеріалів',
      project: 'Аналітика документів',
      status: 'queued',
      progress: 0,
      updatedAt: '5 хв тому',
      summary: 'Очікує вільного слота ресурсів після інтерактивного чату.',
    },
    {
      id: 'tsk-3',
      title: 'Оптимізація рендерингу HUD-шару',
      project: 'Continuum Arcade',
      status: 'paused',
      progress: 40,
      updatedAt: '18 хв тому',
      summary: 'Призупинено користувачем на 2-му етапі зі збереженою контрольною точкою.',
    },
    {
      id: 'tsk-4',
      title: 'Перевірка структури package.json та скриптів',
      project: 'Continuum Arcade',
      status: 'completed',
      progress: 100,
      updatedAt: '1 год тому',
      summary: 'Усі критерії приймання підтверджено на диску.',
    },
    {
      id: 'tsk-5',
      title: 'Перевірка зовнішньої документації API',
      project: 'Незалежний чат',
      status: 'failed',
      progress: 25,
      updatedAt: 'Вчора',
      summary: 'Зупинено: мережевий доступ вимкнено політикою дозволів.',
    },
  ];
}

export function createInitialMemories(): DemoMemoryRecord[] {
  return [
    {
      id: 'mem-1',
      title: 'Конвенція дельта-таймера у Continuum Arcade',
      content: 'Використовувати обмеження dt до 50 мс у GameLoop, щоб уникати стрибків фізики при перемиканні вкладок.',
      origin: 'Файловий аналіз',
      scope: 'Проєктна',
      projectName: 'Continuum Arcade',
      updatedAt: 'Сьогодні, 20:15',
      tags: ['typescript', 'game-loop', 'demo'],
    },
    {
      id: 'mem-2',
      title: 'Стиль інтерфейсу та мова документації',
      content: 'Інтерфейс користувача, повідомлення статусів і проєктна документація ведуться українською мовою.',
      origin: 'Діалог',
      scope: 'Глобальна',
      updatedAt: 'Вчора',
      tags: ['ui', 'ukrainian'],
    },
    {
      id: 'mem-3',
      title: 'Ізольований режим перевірок',
      content: 'Перед фінальним звітом перевіряти статичні типи, плоскі BEM-селектори та відсутність коментарів у коді.',
      origin: 'Автономний цикл',
      scope: 'Глобальна',
      updatedAt: '2 дні тому',
      tags: ['quality', 'scss'],
    },
  ];
}

export function createInitialSkills(): DemoSkillItem[] {
  return [
    {
      id: 'skill-bem',
      slug: 'bem-methodology',
      name: 'BEM & Flat SCSS',
      category: 'Архітектура',
      description: 'Плоскі BEM-селектори без вкладеності та використання семантичних токенів.',
      enabled: true,
      trust: 'built-in',
      markdown: '# BEM Methodology\n\n- Використовуйте `.block__element--modifier`.\n- Уникайте глибокої вкладеності.',
    },
    {
      id: 'skill-responsive',
      slug: 'responsive-qa',
      name: 'Responsive Layout QA',
      category: 'Тестування',
      description: 'Контроль відсутності горизонтального скролу та перевірка адаптивності від 2560px до 1024px.',
      enabled: true,
      trust: 'built-in',
      markdown: '# Responsive QA\n\n- Перевіряйте `scrollWidth <= clientWidth` на всіх ширинах.',
    },
    {
      id: 'skill-ts',
      slug: 'strict-typescript',
      name: 'Strict TypeScript Guard',
      category: 'Фронтенд',
      description: 'Заборона типу `any`, строгі контракти стану та безпечні перевірки null/undefined.',
      enabled: true,
      trust: 'verified',
      markdown: '# Strict TypeScript\n\n- Завжди типізуйте події та стейт явно.',
    },
    {
      id: 'skill-git',
      slug: 'git-workflow',
      name: 'Безпечний Git Workflow',
      category: 'Інструменти',
      description: 'Перевірка diff та захист сторонніх файлів перед створенням комітів.',
      enabled: false,
      trust: 'built-in',
      markdown: '# Git Workflow\n\n- Виключайте кеші та приватні дані.',
    },
  ];
}

export function createInitialAutonomy(): DemoAutonomyState {
  return {
    enabled: false,
    statusLabel: 'Призупинено (вмикається вручну)',
    nextCycleLabel: 'Очікує дозволу користувача',
    quietHours: '23:00 – 07:00',
    intervalMinutes: 10,
    backgroundTasks: [
      { id: 'bg-1', title: 'Перевірка узгодженості пам’яті проєкту', status: 'Готово до циклу' },
      { id: 'bg-2', title: 'Індексація змін у docs/ (лише читання)', status: 'У черзі' },
    ],
    policies: [
      { id: 'pol-1', title: 'Негайне переривання при інтерактивному запиті', allowed: true },
      { id: 'pol-2', title: 'Блокування доступу до термінала та dev-серверів', allowed: true },
      { id: 'pol-3', title: 'Ізоляція архівних проєктів від фонового читання', allowed: true },
    ],
    recentDecisions: [
      { id: 'dec-1', time: '19:40', decision: 'Пропущено фонову консолідацію', reason: 'Активний інтерактивний діалог у чаті' },
      { id: 'dec-2', time: '18:30', decision: 'Оновлено індекс пам’яті проєкту', reason: 'Вільний слот ресурсів VRAM' },
    ],
  };
}

export function createInitialExperiments(): DemoExperimentItem[] {
  return [
    {
      id: 'exp-1',
      title: 'Адаптивний бюджет контексту v2',
      status: 'Активний',
      description: 'Динамічне стиснення великих результатів читання файлів зі збереженням контрольних точок.',
      enabled: true,
      metricsSummary: 'Економія ~28% токенів у довгих сесіях (fixture)',
    },
    {
      id: 'exp-2',
      title: 'Двофазне планування етапів',
      status: 'Спостереження',
      description: 'Автоматичне розбиття складних етапів плану при наближенні до ліміту контексту.',
      enabled: true,
      metricsSummary: '94% етапів без повторних спроб (fixture)',
    },
    {
      id: 'exp-3',
      title: 'Прогностичне підвантаження проєктних навичок',
      status: 'Вимкнено',
      description: 'Попереднє ранжування релевантних навичок до початку виконання плану.',
      enabled: false,
      metricsSummary: 'Не активовано',
    },
  ];
}

export function createInitialAuditLogs(): DemoAuditLogItem[] {
  return [
    {
      id: 'log-1',
      time: '21:08:12',
      severity: 'info',
      category: 'Editor',
      message: 'Автозбереження чернетки src/player.ts у пам’яті прототипу',
      detail: 'Перевірено демонстраційний хеш ревізії without disk write.',
    },
    {
      id: 'log-2',
      time: '21:06:45',
      severity: 'success',
      category: 'ExecutionPlan',
      message: 'Завершено етап «Аналіз інтерфейсу PlayerController»',
      detail: 'Підтверджено 2 критерії приймання на демонстраційних даних.',
    },
    {
      id: 'log-3',
      time: '21:04:19',
      severity: 'warning',
      category: 'Resources',
      message: 'Навантаження VRAM наблизилося до програмного орієнтира',
      detail: 'Демонстраційне попередження для перевірки UI стану.',
    },
    {
      id: 'log-4',
      time: '20:51:03',
      severity: 'error',
      category: 'Permissions',
      message: 'Заблоковано запис у read-only файл LICENSE',
      detail: 'Політика безпеки заборонила зміну захищеного демонстраційного файла.',
    },
  ];
}

export function createInitialSettings(): DemoSettings {
  return {
    language: 'Українська',
    tray: true,
    autoStart: false,
    browserAutoOpen: false,
    notifications: true,
    defaultTheme: 'dark',
    density: 'compact',
    defaultModel: 'qwen3.5:9b',
    embeddingModel: 'embeddinggemma',
    resourceMode: 'auto',
    allowCpuOffload: false,
    keepModelWarm: true,
    autoCalibrateNewModels: false,
    autonomous: false,
    gameMode: false,
    interval: 10,
    quietStart: 23,
    quietEnd: 8,
    dailyLimit: 5,
    backgroundTokens: 512,
    backgroundMaxCallsPerCycle: 4,
    editorAutoSave: true,
    terminalShell: 'PowerShell 7 / Windows PowerShell (ConPTY)',
    developerMode: false,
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
  };
}
