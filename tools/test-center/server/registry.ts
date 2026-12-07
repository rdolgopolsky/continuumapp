
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { saveBenchmarkSchema } from '../shared/schemas';
import { playwrightTestDir } from '../shared/test-layout';
import type { CategoryId, RegistryIssue, TestCaseItem, TestCategory, TestDependency, TestFileItem, TestKind, TestRegistrySnapshot, TestType } from '../shared/types';
import { discoverDeclarations, repositoryTestFiles, type Declaration, type SourceKind } from './discovery';
import { fileMetadataSchema, metadataPath, type TestMetadata } from './metadata';

interface CategoryMeta {
  id: CategoryId;
  name: string;
  description: string;
  emptyReason: string;
}

const CATEGORIES: CategoryMeta[] = [
  {
    id: 'typescript',
    name: 'TypeScript',
    description: 'Статична перевірка типів у строгому режимі (tsc --noEmit).',
    emptyReason: 'Перевірка TypeScript не налаштована.',
  },
  {
    id: 'production-build',
    name: 'Production Build',
    description: 'Повна виробнича збірка Continuum (TypeScript, Vite, esbuild).',
    emptyReason: 'Перевірка Production Build не налаштована.',
  },
  {
    id: 'unit-tests',
    name: 'Unit Tests',
    description: 'Модульні тести ядра, утиліт і десктопної інтеграції.',
    emptyReason: 'У цій категорії ще немає окремих модульних тестів.',
  },
  {
    id: 'integration-tests',
    name: 'Integration Tests',
    description: 'Інтеграційні перевірки сховища, runtime та локальних сервісів.',
    emptyReason: 'У цій категорії ще немає окремих інтеграційних тестів.',
  },
  {
    id: 'agent-execution',
    name: 'Agent Execution',
    description: 'Агентний цикл, файлові патчі, дозволи інструментів і виконання команд.',
    emptyReason: 'У цій категорії ще немає тестів виконання агента.',
  },
  {
    id: 'workspace-terminal',
    name: 'Workspace & Terminal',
    description: 'Межі робочих просторів, ревізії файлів і термінальні перевірки.',
    emptyReason: 'У цій категорії ще немає окремих тестів простору й термінала.',
  },
  {
    id: 'git',
    name: 'Git',
    description: 'Операції Git, ініціалізація репозиторію та безпечний коміт.',
    emptyReason: 'Сценарії для цієї категорії відсутні.',
  },
  {
    id: 'long-horizon',
    name: 'Long-Horizon Task Execution',
    description: 'Багатокрокові плани виконання, етапи, перевірка доказів і фінальна верифікація.',
    emptyReason: 'У цій категорії ще немає тестів довготривалих планів.',
  },
  {
    id: 'execution-continuity',
    name: 'Execution Continuity',
    description: 'Безперервність виконання, контрольні точки та відновлення після перезапуску.',
    emptyReason: 'Сценарії для цієї категорії відсутні.',
  },
  {
    id: 'context-budget',
    name: 'Context Budget Management',
    description: 'Оцінка токенів, стискання контексту та збереження початкового завдання.',
    emptyReason: 'Сценарії для цієї категорії відсутні.',
  },
  {
    id: 'adaptive-parameters',
    name: 'Adaptive Parameters',
    description: 'Профілі генерації, гістерезис num_ctx, VRAM-орієнтир та автоескалації.',
    emptyReason: 'У цій категорії ще немає тестів адаптивних параметрів.',
  },
  {
    id: 'adaptive-task-budget',
    name: 'Adaptive Task Budget',
    description: 'Фіксований, адаптивний і необмежений токенові бюджети завдання.',
    emptyReason: 'У цій категорії ще немає тестів бюджету завдання.',
  },
  {
    id: 'resource-management',
    name: 'Resource Management',
    description: 'Інтелектуальний контролер ресурсів, телеметрія та планувальник пріоритетів.',
    emptyReason: 'У цій категорії ще немає тестів керування ресурсами.',
  },
  {
    id: 'hardware-calibration',
    name: 'Hardware & Calibration',
    description: 'Визначення обладнання, сумісність локальних моделей і кероване калібрування.',
    emptyReason: 'У цій категорії ще немає тестів обладнання та калібрування.',
  },
  {
    id: 'model-selection',
    name: 'Model Selection & Locking',
    description: 'Вибір моделі в чаті, блокування під час виконання та неперервність digest.',
    emptyReason: 'У цій категорії ще немає тестів вибору й блокування моделі.',
  },
  {
    id: 'skills-engine',
    name: 'Skills Engine',
    description: 'Специфікація SKILL.md, ZIP-безпека, Progressive Disclosure і вибір навичок.',
    emptyReason: 'У цій категорії ще немає тестів рушія навичок.',
  },
  {
    id: 'memory',
    name: 'Memory',
    description: 'Повнотекстовий індекс FTS5, семантичний пошук і профілі пам’яті.',
    emptyReason: 'Сценарії для цієї категорії відсутні.',
  },
  { id: 'chat-lifecycle', name: 'Chat Lifecycle', description: 'Історія, закріплення, архів, експорт і видалення чатів.', emptyReason: 'Сценарії керування чатами відсутні.' },
  { id: 'memory-retention', name: 'Memory Retention', description: 'Вибіркове збереження, походження і похідні спогади.', emptyReason: 'Сценарії збереження пам’яті відсутні.' },
  { id: 'memory-privacy', name: 'Memory Privacy', description: 'Політики читання, запису й передавання контексту.', emptyReason: 'Сценарії приватності пам’яті відсутні.' },
  { id: 'temporary-chats', name: 'Temporary Chats', description: 'Тимчасова історія, інструменти, термін і перетворення.', emptyReason: 'Сценарії тимчасових чатів відсутні.' },
  { id: 'storage-persistence', name: 'Storage & Persistence', description: 'SQLite, пошукові індекси, міграція та відновлення очищення.', emptyReason: 'Сценарії збереження даних відсутні.' },
  {
    id: 'autonomy',
    name: 'Autonomy',
    description: 'Фонові автономні цикли, квоти, тихі години, завдання та доставка у Вхідні.',
    emptyReason: 'У цій категорії ще немає тестів автономності.',
  },
  {
    id: 'browser',
    name: 'Browser',
    description: 'Playwright-контексти, вкладки, DPAPI-відновлення та перевірка DOM.',
    emptyReason: 'У цій категорії ще немає браузерних тестів.',
  },
  {
    id: 'vision',
    name: 'Vision',
    description: 'Мультимодальні зображення, перевірка можливостей /api/show і відновлення вкладень.',
    emptyReason: 'У цій категорії ще немає тестів Vision.',
  },
  {
    id: 'browser-vision',
    name: 'Browser + Vision',
    description: 'Спільні сценарії браузера й візуального аналізу сторінок через скриншоти.',
    emptyReason: 'У цій категорії ще немає комбінованих тестів Browser + Vision.',
  },
  {
    id: 'security',
    name: 'Security',
    description: 'Локальна авторизація, захист API, Origin, одноразові ключі та межі ізоляції.',
    emptyReason: 'У цій категорії ще немає окремих тестів безпеки.',
  },
  {
    id: 'project-management',
    name: 'Project Management & UX',
    description: 'Проєкти, групування і перенесення чатів, проєктна пам’ять, вкладення та портальні меню.',
    emptyReason: 'У цій категорії ще немає тестів проєктів.',
  },
  {
    id: 'background-isolation',
    name: 'Background Isolation',
    description: 'Пріоритет інтерактивних викликів, ізоляція фонової автономності, консолідації та миттєве відкликання прав.',
    emptyReason: 'У цій категорії ще немає тестів фонової ізоляції.',
  },
  {
    id: 'ui-ux',
    name: 'UI/UX',
    description: 'Загальна композиція інтерфейсу, консистенція тем та візуальна ієрархія.',
    emptyReason: 'У цій категорії ще немає UI/UX тестів.',
  },
  {
    id: 'chat-layout',
    name: 'Chat Layout',
    description: 'Трипанельна структура, компактний Chat Header, breadcrumbs та Empty State.',
    emptyReason: 'У цій категорії ще немає тестів Chat Layout.',
  },
  {
    id: 'message-composer',
    name: 'Message Composer',
    description: 'Нижня панель введення, авторозширення, вкладення, drag-drop і вставка зображень.',
    emptyReason: 'У цій категорії ще немає тестів Message Composer.',
  },
  {
    id: 'model-selector',
    name: 'Model Selector',
    description: 'Короткі назви моделей, єдине відображення сумісності, пошук, можливості й Model Locking.',
    emptyReason: 'У цій категорії ще немає тестів Model Selector.',
  },
  {
    id: 'chat-settings',
    name: 'Chat Settings',
    description: 'Popover налаштувань чату: робочі папки, пам’ять, навички та продуктивність.',
    emptyReason: 'У цій категорії ще немає тестів Chat Settings.',
  },
  {
    id: 'chat-permissions',
    name: 'Chat Permissions',
    description: 'Компактний вибір дозволів чату, ескалація, миттєве відкликання та усунення дублікатів.',
    emptyReason: 'У цій категорії ще немає тестів Chat Permissions.',
  },
  {
    id: 'workspace-inspector',
    name: 'Workspace Inspector',
    description: 'Вкладки правої панелі (Файли, Активність, Ресурси), зміна ширини, згортання та перемикання з браузером.',
    emptyReason: 'У цій категорії ще немає тестів Workspace Inspector.',
  },
  {
    id: 'responsive-layout',
    name: 'Responsive Layout',
    description: 'Адаптивність інтерфейсу на різних розмірах вікна без горизонтального скролу.',
    emptyReason: 'У цій категорії ще немає тестів Responsive Layout.',
  },
  {
    id: 'accessibility',
    name: 'Accessibility',
    description: 'Клавіатурна навігація, ARIA-ролі, accessible names і повернення фокуса.',
    emptyReason: 'У цій категорії ще немає тестів доступності.',
  },
  {
    id: 'overlay-positioning',
    name: 'Overlay Positioning',
    description: 'Портальні меню, collision detection, flip/shift, Escape і outside click.',
    emptyReason: 'У цій категорії ще немає тестів Overlay Positioning.',
  },
  {
    id: 'visual-acceptance',
    name: 'Visual Acceptance',
    description: 'Детерміновані скриншоти ключових станів інтерфейсу в темній, світлій і компактній темах.',
    emptyReason: 'У цій категорії ще немає сценаріїв Visual Acceptance.',
  },
  {
    id: 'ui-prototype',
    name: 'UI Prototype',
    description: 'Ізольований інтерактивний прототип Continuum UI 2.0, сценарії та ізоляція від production.',
    emptyReason: 'У цій категорії ще немає тестів UI Prototype.',
  },
  {
    id: 'design-system',
    name: 'Design System',
    description: 'Токени темної/світлої тем, типографіка, радіуси, компоненти та Component Gallery.',
    emptyReason: 'У цій категорії ще немає тестів Design System.',
  },
  {
    id: 'application-shell',
    name: 'Application Shell',
    description: 'Композиція оболонки, splitters без повзунків, Status Bar, Header і Sidebar.',
    emptyReason: 'У цій категорії ще немає тестів Application Shell.',
  },
  {
    id: 'file-explorer',
    name: 'File Explorer',
    description: 'Вкладене дерево файлів, компактний toolbar, F2 rename, видалення й контекстні меню.',
    emptyReason: 'У цій категорії ще немає тестів File Explorer.',
  },
  {
    id: 'editor-ui',
    name: 'Editor UI',
    description: 'Вкладки редактора, dirty state, автозбереження, конфлікти та Diff Viewer.',
    emptyReason: 'У цій категорії ще немає тестів Editor UI.',
  },
  {
    id: 'terminal-ui',
    name: 'Terminal UI',
    description: 'Нижня термінальна панель, компактні вкладки, незалежні буфери та симуляція команд.',
    emptyReason: 'У цій категорії ще немає тестів Terminal UI.',
  },
  {
    id: 'desktop-e2e',
    name: 'Desktop E2E',
    description: 'Наскрізні сценарії Electron у звичайному сеансі Windows.',
    emptyReason: 'У цій категорії ще немає Desktop E2E тестів.',
  },
  {
    id: 'web-e2e',
    name: 'Web E2E',
    description: 'Наскрізні вебсценарії з HTTP/SSE-сервером і браузером.',
    emptyReason: 'У цій категорії ще немає Web E2E тестів.',
  },
  {
    id: 'live-ollama',
    name: 'Live Ollama',
    description: 'Сценарії з реальною локальною моделлю.',
    emptyReason: 'Немає сценаріїв із реальною Ollama.',
  },
  {
    id: 'test-center',
    name: 'Test Center',
    description: 'Реєстр, запуск, звіти та профілі Test Center.',
    emptyReason: 'Сценарії Test Center відсутні.',
  },
  {
    id: 'uncategorized',
    name: 'Uncategorized',
    description: 'Тести без визначеної категорії.',
    emptyReason: 'Усі виявлені тести категоризовано.',
  },
  {
    id: 'practical-benchmarks',
    name: 'Practical Agent Benchmarks',
    description: 'Комплексні практичні завдання для агента з незалежною перевіркою результату.',
    emptyReason: 'У цій категорії ще немає практичних бенчмарків.',
  },
];


const CATEGORY_IDS = new Set<string>(CATEGORIES.map(({ id }) => id));
const TYPE_CATEGORIES: Partial<Record<TestType, CategoryId>> = {
  unit: 'unit-tests',
  integration: 'integration-tests',
  'desktop-e2e': 'desktop-e2e',
  'web-e2e': 'web-e2e',
  benchmark: 'practical-benchmarks',
};

function readMetadata(rootDir: string, issues: RegistryIssue[]) {
  const files = new Map<string, ReturnType<typeof fileMetadataSchema.parse>>();
  const path = join(rootDir, metadataPath);
  if (!existsSync(path)) return files;
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Очікується об’єкт із шляхами тестових файлів.');
    for (const [filePath, entry] of Object.entries(value)) {
      const result = fileMetadataSchema.safeParse(entry);
      if (result.success) {
        files.set(filePath, result.data);
      } else {
        for (const issue of result.error.issues) {
          const code = issue.path.some((key) => key === 'dependencies' || key === 'envFlags')
            ? 'dependency' : issue.message.includes('Повторювані') ? 'duplicate' : 'invalid-reference';
          issues.push({ code, path: filePath, message: issue.path.join('.') + ' — ' + issue.message });
        }
      }
    }
  } catch (error) {
    issues.push({ code: 'invalid-reference', path: metadataPath, message: String(error) });
  }
  return files;
}

function sourceKind(file: string, source: string): SourceKind | undefined {
  if (file.startsWith(playwrightTestDir + '/') && !/\bfrom\s*['"]vitest['"]/u.test(source)) return 'playwright';
  if (/\bfrom\s*['"]@playwright\/test['"]/u.test(source)) return;
  return 'vitest';
}

function dependenciesFor(flags: string[]): TestDependency[] {
  const result: TestDependency[] = [];
  if (flags.includes('CONTINUUM_LIVE_TESTS') || flags.includes('CONTINUUM_WINDOWS_BROWSER_TESTS')) result.push('ollama');
  if (flags.includes('CONTINUUM_EMBED_SERVER')) result.push('embeddings');
  if (flags.includes('CONTINUUM_WINDOWS_BROWSER_TESTS')) result.push('windows-session', 'chromium');
  return result;
}

function createSourceItems(filePath: string, source: string, kind: SourceKind, metadata: ReturnType<typeof fileMetadataSchema.parse> | undefined, issues: RegistryIssue[]): TestCaseItem[] {
  let declarations: Declaration[];
  try {
    declarations = discoverDeclarations(source, filePath, kind);
  } catch (error) {
    issues.push({ code: 'missing-test', path: filePath, message: error instanceof Error ? error.message.split('\n')[0] : String(error) });
    return [];
  }

  if (!declarations.length) {
    const name = basename(filePath);
    declarations.push({ title: name, fullName: name, line: 0, envFlags: [], group: true });
    issues.push({ code: 'missing-test', path: filePath, message: 'Окремі декларації не розпізнано. Доступний запуск файлу.' });
  }
  const matchedCases = new Set<string>();
  const duplicates = new Set<string>();
  const defaults: TestMetadata = metadata ?? {};
  const importsElectron = /\b_electron\b/u.test(source);
  const importsChromium = /\bchromium\b/u.test(source);
  const defaultType: TestType = kind === 'vitest' ? 'unit' : importsElectron ? 'desktop-e2e' : 'web-e2e';
  const defaultBrowser: TestDependency[] = kind === 'playwright'
    ? importsElectron ? ['electron', 'windows-session', ...(importsChromium ? ['chromium' as const] : [])] : ['chromium']
    : [];

  if (kind === 'vitest') {
    const groups = declarations.filter(({ group }) => group);
    if (groups.length > 1) {
      declarations = [...declarations.filter(({ group }) => !group), {
        title: 'Динамічні сценарії файлу', fullName: 'Динамічні сценарії файлу', line: groups[0].line,
        group: true, envFlags: [...new Set(groups.flatMap(({ envFlags }) => envFlags))],
      }];
    }
  }
  const items = declarations.flatMap((declaration): TestCaseItem[] => {
    const { title, fullName, line, group } = declaration;
    const selector = metadata?.cases?.[fullName] ? fullName : title;
    const override = metadata?.cases?.[selector];
    if (override) matchedCases.add(selector);
    const resolved = { ...defaults, ...override };
    let testType = resolved.testType ?? defaultType;
    const validType = kind === 'vitest' ? ['unit', 'integration'].includes(testType)
      : ['desktop-e2e', 'web-e2e', 'benchmark'].includes(testType);
    if (!validType) {
      issues.push({ code: 'profile-mismatch', path: filePath, message: title + ' — тип несумісний із ' + kind + '.' });
      testType = defaultType;
    }

    const flags = [...new Set([...declaration.envFlags, ...(resolved.envFlags ?? [])])];
    const capabilities = resolved.modelCapabilities ?? [];
    const specifiedDependencies = resolved.dependencies ?? defaultBrowser;
    const dependencies = [...new Set([...specifiedDependencies, ...dependenciesFor(flags), ...(testType === 'desktop-e2e' ? ['electron', 'windows-session'] as const : [])])];
    if (resolved.dependencies && dependencies.some((dep) => !specifiedDependencies.includes(dep))) {
      issues.push({ code: 'dependency', path: filePath, message: title + ' — метадані пропускають залежність, потрібну для типу або прапорця сценарію.' });
    }
    if ((capabilities.length || resolved.model) && !dependencies.includes('ollama')) {
      issues.push({ code: 'dependency', path: filePath, message: title + ' — можливості або назву моделі вказано без залежності Ollama.' });
      dependencies.push('ollama');
    }

    const categoryIds = [...(defaults.categories ?? []), ...(override?.categories ?? [])];
    const categories = categoryIds.filter((id): id is CategoryId => CATEGORY_IDS.has(id));
    for (const id of categoryIds.filter((id) => !CATEGORY_IDS.has(id))) {
      issues.push({ code: 'invalid-reference', path: filePath, message: title + ' — невідома категорія ' + id + '.' });
    }
    const typeCategory = TYPE_CATEGORIES[testType];
    if (typeCategory) categories.push(typeCategory);
    const heavyOllama = dependencies.includes('ollama');
    if (heavyOllama) categories.push('live-ollama');

    const fileId = kind + ':' + filePath;
    const discriminator = group ? 'group:' + line + ':' + fullName : fullName;
    if (duplicates.has(discriminator)) {
      issues.push({ code: 'duplicate', path: filePath, message: 'Повтор сценарію ' + fullName + '.' });
      return [];
    }
    duplicates.add(discriminator);
    if (group && line) issues.push({ code: 'dynamic-group', path: filePath, message: title + ' — сценарії доступні групою.' });
    return [{
      id: fileId + '::' + createHash('sha256').update(discriminator).digest('hex').slice(0, 24),
      fileId,
      categoryId: categories[0] ?? 'uncategorized',
      categories: [...new Set(categories)],
      filePath,
      title: resolved.name ?? title,
      kind,
      testName: title,
      testType,
      dependencies,
      envFlags: flags,
      estimatedTimeoutMs: resolved.timeoutMs ?? (declaration.timeoutMs ? declaration.timeoutMs + 15_000 : kind === 'playwright' ? 180_000 : heavyOllama ? 300_000 : 60_000),
      resourceLimits: { workers: 1 },
      heavyOllama,
      modelCapabilities: capabilities,
      minContext: resolved.minContext,
      model: resolved.model,
      requiredRegression: resolved.requiredRegression ?? false,
      selection: {
        line: line || undefined, fullName: group ? undefined : fullName, group,
        vitestName: group ? undefined : declaration.namePath?.join(' > '),
        excludedVitestNames: group && kind === 'vitest' ? declarations.filter((candidate) => !candidate.group)
          .flatMap((candidate) => candidate.namePath?.join(' > ') ?? []) : undefined,
      },
    }];
  });

  if (!defaults.categories?.some((id) => CATEGORY_IDS.has(id)) && !defaults.testType) {
    const unclassified = items.filter((item) => {
      const entry = metadata?.cases?.[item.selection?.fullName ?? item.testName] ?? metadata?.cases?.[item.testName];
      return !entry?.categories?.some((id) => CATEGORY_IDS.has(id)) && !entry?.testType;
    });
    if (unclassified.length) {
      for (const item of unclassified) item.categories?.push('uncategorized');
      issues.push({ code: 'uncategorized', path: filePath, message: 'Без явної категоризації: ' + unclassified.length + '.' });
    }
  }
  for (const key of Object.keys(metadata?.cases ?? {})) {
    if (!matchedCases.has(key)) issues.push({ code: 'invalid-reference', path: filePath, message: 'Сценарій із метаданих відсутній: ' + key });
    if (declarations.filter((declaration) => (declaration.fullName === key || declaration.title === key)).length > 1) {
      issues.push({ code: 'duplicate', path: filePath, message: 'Неоднозначне посилання на сценарій: ' + key });
    }
  }
  return items;
}

function scanBenchmarks(rootDir: string, issues: RegistryIssue[]): TestCaseItem[] {
  const relativeDir = 'tools/test-center/benchmarks';
  const dir = join(rootDir, relativeDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    if (!entry.isFile() || !entry.name.endsWith('.json')) return [];
    const filePath = relativeDir + '/' + entry.name;
    try {
      const scenario = saveBenchmarkSchema.parse(JSON.parse(readFileSync(join(rootDir, filePath), 'utf8')));
      if (entry.name !== scenario.id + '.json') {
        issues.push({ code: 'invalid-reference', path: filePath, message: 'Ідентифікатор бенчмарку має збігатися з назвою файлу.' });
        return [];
      }
      if (scenario.attachments.length) {
        issues.push({ code: 'invalid-reference', path: filePath, message: 'Поточний виконавець бенчмарків не завантажує вкладення.' });
        return [];
      }
      if (new Set(scenario.checks.map(({ id }) => id)).size !== scenario.checks.length) {
        issues.push({ code: 'duplicate', path: filePath, message: 'Повторювані ідентифікатори перевірок бенчмарку.' });
        return [];
      }
      const fileId = 'benchmark:' + scenario.id;
      const deps: TestDependency[] = ['ollama', 'chromium'];
      return [{
        id: fileId + '::run', fileId, categoryId: 'practical-benchmarks', categories: ['practical-benchmarks', 'live-ollama'],
        title: scenario.name, testName: scenario.name, filePath, kind: 'benchmark', testType: 'benchmark',
        dependencies: deps, envFlags: ['CONTINUUM_LIVE_TESTS'], model: scenario.model,
        estimatedTimeoutMs: scenario.timeoutMs, resourceLimits: { workers: 1, ...scenario.limits },
        modelCapabilities: scenario.allowedTools.length ? ['tools'] : [],
        requiredRegression: false, heavyOllama: true,
      } satisfies TestCaseItem];
    } catch (error) {
      issues.push({ code: 'missing-test', path: filePath, message: 'Некоректний бенчмарк: ' + String(error) });
      return [];
    }
  });
}

function staticItem(kind: Extract<TestKind, 'typecheck' | 'build'>, filePath: string, categoryId: CategoryId, suffix: string, title: string, timeout: number): TestCaseItem {
  const fileId = kind + ':' + filePath;
  return {
    id: fileId + '::' + suffix, fileId, categoryId, categories: [categoryId], filePath,
    title, testName: title, kind, testType: 'static', dependencies: [], envFlags: [],
    estimatedTimeoutMs: timeout, resourceLimits: { workers: 1 }, heavyOllama: false,
    modelCapabilities: [], requiredRegression: true,
  };
}

export function buildTestRegistry(rootDir: string): TestRegistrySnapshot {
  const issues: RegistryIssue[] = [];
  const metadata = readMetadata(rootDir, issues);
  const sourceFiles = repositoryTestFiles(rootDir);
  const discovered: TestCaseItem[] = [];
  for (const file of sourceFiles) {
    let source: string;
    try {
      source = readFileSync(join(rootDir, file), 'utf8');
    } catch {
      issues.push({ code: 'missing-test', path: file, message: 'Файл тесту недоступний для читання.' });
      continue;
    }
    const kind = sourceKind(file, source);
    if (!kind) {
      issues.push({ code: 'missing-test', path: file, message: 'Playwright-сценарій поза testDir ' + playwrightTestDir + '.' });
      continue;
    }
    discovered.push(...createSourceItems(file, source, kind, metadata.get(file), issues));
  }
  for (const file of metadata.keys()) {
    if (!sourceFiles.includes(file)) {
      const valid = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\\:]+$/u.test(file);
      issues.push({
        code: valid && !existsSync(join(rootDir, file)) ? 'deleted-file' : 'invalid-reference',
        path: file, message: 'Запис метаданих не відповідає жодному виявленому тестовому файлу.',
      });
    }
  }
  for (const check of [
    staticItem('typecheck', 'tsconfig.json', 'typescript', 'strict', 'Перевірка TypeScript strict mode (tsc --noEmit)', 120_000),
    staticItem('build', 'package.json', 'production-build', 'production', 'Повна виробнича збірка Continuum', 180_000),
  ]) {
    if (existsSync(join(rootDir, check.filePath))) discovered.push(check);
  }
  discovered.push(...scanBenchmarks(rootDir, issues));

  const unique = new Map<string, TestCaseItem>();
  for (const item of discovered) {
    if (unique.has(item.id)) issues.push({ code: 'duplicate', path: item.filePath, message: 'Повтор ідентифікатора ' + item.id });
    else unique.set(item.id, item);
  }

  const filesByCategory = new Map<CategoryId, Map<string, TestFileItem>>();
  for (const item of unique.values()) {
    for (const category of item.categories ?? [item.categoryId]) {
      const files = filesByCategory.get(category) ?? new Map<string, TestFileItem>();
      filesByCategory.set(category, files);
      const file = files.get(item.fileId) ?? {
        id: item.fileId, categoryId: category, filePath: item.filePath, name: basename(item.filePath),
        kind: item.kind, dependencies: [], envFlags: [], tests: [], heavyOllama: false,
      };
      files.set(file.id, file);
      file.tests.push(item);
      file.dependencies = [...new Set([...file.dependencies, ...item.dependencies])];
      file.envFlags = [...new Set([...file.envFlags, ...item.envFlags])];
      file.heavyOllama ||= item.heavyOllama;
    }
  }
  const categories: TestCategory[] = CATEGORIES.map((meta) => {
    const files = [...(filesByCategory.get(meta.id)?.values() ?? [])];
    return {
      ...meta, files, empty: files.length === 0, emptyReason: files.length ? null : meta.emptyReason,
      totalTests: files.reduce((count, file) => count + file.tests.length, 0),
    };
  });
  return { generatedAt: Date.now(), categories, totalFiles: new Set([...unique.values()].map((item) => item.fileId)).size, totalTests: unique.size, issues };
}

export function flattenRegistryTests(registry: TestRegistrySnapshot): Map<string, TestCaseItem> {
  return new Map(registry.categories.flatMap(({ files }) => files.flatMap(({ tests }) => tests.map((item) => [item.id, item]))));
}

export function resolveRegistryItem(items: Map<string, TestCaseItem>, id: string): TestCaseItem | undefined {
  const direct = items.get(id);
  if (direct) return direct;
  const legacy = /^((?:vitest|playwright):.+?)::\d+::(.+)$/u.exec(id);
  if (!legacy) return;
  const matches = [...items.values()].filter((item) => item.fileId === legacy[1] && item.testName === legacy[2]);
  if (matches.length === 1) return matches[0];
}
