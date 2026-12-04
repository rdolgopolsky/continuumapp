import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type {
  CategoryId,
  TestCaseItem,
  TestCategory,
  TestDependency,
  TestFileItem,
  TestKind,
  TestRegistrySnapshot,
} from '../shared/types';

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
    emptyReason: 'Окремий набір тестів Git ще не створений (сценарій Git входить до agent-live.test.ts).',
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
    emptyReason: 'Окремий файл тестів Execution Continuity ще не створений (перевірки входять до task-budget.test.ts та long-horizon.spec.ts).',
  },
  {
    id: 'context-budget',
    name: 'Context Budget Management',
    description: 'Оцінка токенів, стискання контексту та збереження початкового завдання.',
    emptyReason: 'Окремий файл тестів Context Budget Management ще не створений (перевірки входять до long-horizon.test.ts).',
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
    id: 'skills-engine',
    name: 'Skills Engine',
    description: 'Специфікація SKILL.md, ZIP-безпека, Progressive Disclosure і вибір навичок.',
    emptyReason: 'У цій категорії ще немає тестів рушія навичок.',
  },
  {
    id: 'memory',
    name: 'Memory',
    description: 'Повнотекстовий індекс FTS5, семантичний пошук і профілі пам’яті.',
    emptyReason: 'Окремий файл тестів Memory ще не створений (FTS5 і векторний пошук перевіряються у storage.test.ts та runtime.integration.test.ts).',
  },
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
    id: 'practical-benchmarks',
    name: 'Practical Agent Benchmarks',
    description: 'Комплексні практичні завдання для агента з незалежною перевіркою результату.',
    emptyReason: 'У цій категорії ще немає практичних бенчмарків.',
  },
];

const FILE_CATEGORY_MAP: Record<string, CategoryId> = {
  'tests/unit/desktop-ux.test.ts': 'unit-tests',
  'tests/unit/runtime.integration.test.ts': 'integration-tests',
  'tests/unit/agent-execution.test.ts': 'agent-execution',
  'tests/unit/agent-live.test.ts': 'agent-execution',
  'tests/unit/storage.test.ts': 'workspace-terminal',
  'tests/unit/long-horizon.test.ts': 'long-horizon',
  'tests/unit/long-horizon-live.test.ts': 'long-horizon',
  'tests/unit/task-budget.test.ts': 'adaptive-task-budget',
  'tests/unit/adaptive-params.test.ts': 'adaptive-parameters',
  'tests/unit/adaptive-live.test.ts': 'adaptive-parameters',
  'tests/unit/skills.test.ts': 'skills-engine',
  'tests/unit/skills-live.test.ts': 'skills-engine',
  'tests/unit/autonomous-behavior.test.ts': 'autonomy',
  'tests/unit/task-autonomy.test.ts': 'autonomy',
  'tests/unit/browser-session.test.ts': 'browser',
  'tests/unit/browser-verification.test.ts': 'browser',
  'tests/unit/vision.test.ts': 'vision',
  'tests/unit/web.test.ts': 'security',
  'tests/e2e/browser.spec.ts': 'browser',
  'tests/e2e/browser-agent-live.spec.ts': 'browser-vision',
  'tests/e2e/block-puzzle-live.spec.ts': 'practical-benchmarks',
  'tests/e2e/desktop.spec.ts': 'desktop-e2e',
  'tests/e2e/desktop-ux.spec.ts': 'desktop-e2e',
  'tests/e2e/agent-ux.spec.ts': 'desktop-e2e',
  'tests/e2e/adaptive.spec.ts': 'desktop-e2e',
  'tests/e2e/autonomy.spec.ts': 'web-e2e',
  'tests/e2e/long-horizon.spec.ts': 'web-e2e',
  'tests/e2e/skills.spec.ts': 'web-e2e',
};

function classifyFile(relPath: string, kind: TestKind): CategoryId {
  const mapped = FILE_CATEGORY_MAP[relPath];
  if (mapped) return mapped;
  const lower = relPath.toLowerCase();
  if (lower.includes('git')) return 'git';
  if (lower.includes('continuity')) return 'execution-continuity';
  if (lower.includes('context-budget')) return 'context-budget';
  if (lower.includes('task-budget')) return 'adaptive-task-budget';
  if (lower.includes('adaptive')) return 'adaptive-parameters';
  if (lower.includes('long-horizon')) return 'long-horizon';
  if (lower.includes('skill')) return 'skills-engine';
  if (lower.includes('memory')) return 'memory';
  if (lower.includes('autonom')) return 'autonomy';
  if (lower.includes('browser') && lower.includes('vision')) return 'browser-vision';
  if (lower.includes('vision')) return 'vision';
  if (lower.includes('browser')) return 'browser';
  if (lower.includes('security') || lower.includes('web.test')) return 'security';
  if (lower.includes('workspace') || lower.includes('terminal')) return 'workspace-terminal';
  if (lower.includes('agent')) return 'agent-execution';
  if (lower.includes('integration')) return 'integration-tests';
  if (lower.includes('benchmark') || lower.includes('puzzle')) return 'practical-benchmarks';
  if (kind === 'playwright') {
    return lower.includes('web') ? 'web-e2e' : 'desktop-e2e';
  }
  return 'unit-tests';
}

function detectDependencies(content: string, kind: TestKind, relPath: string): {
  dependencies: TestDependency[];
  envFlags: string[];
  heavyOllama: boolean;
} {
  const deps = new Set<TestDependency>();
  const envMatches = Array.from(new Set(content.match(/CONTINUUM_[A-Z0-9_]+/g) ?? [])).sort();
  if (
    envMatches.includes('CONTINUUM_LIVE_TESTS') ||
    envMatches.includes('CONTINUUM_WINDOWS_BROWSER_TESTS') ||
    /qwen3\.5|11434|ollama/iu.test(content)
  ) {
    if (!relPath.endsWith('adaptive-params.test.ts') && !relPath.endsWith('long-horizon.test.ts') && !relPath.endsWith('vision.test.ts') && !relPath.endsWith('storage.test.ts')) {
      deps.add('ollama');
    } else if (envMatches.includes('CONTINUUM_LIVE_TESTS')) {
      deps.add('ollama');
    }
  }
  if (/electron\.launch|_electron/iu.test(content)) {
    deps.add('electron');
    deps.add('windows-session');
  }
  if (kind === 'playwright' || /chromium|playwright/iu.test(content)) {
    deps.add('chromium');
  }
  if (envMatches.includes('CONTINUUM_EMBED_SERVER') || /11735|embeddinggemma/iu.test(content)) {
    deps.add('embeddings');
  }
  const heavyOllama =
    deps.has('ollama') &&
    (relPath.includes('-live.') ||
      relPath.includes('autonomy') ||
      relPath.includes('autonomous') ||
      relPath.includes('task-budget') ||
      relPath.includes('block-puzzle') ||
      relPath.includes('runtime.integration') ||
      kind === 'playwright');
  return {
    dependencies: Array.from(deps),
    envFlags: envMatches,
    heavyOllama,
  };
}

function extractTestTitles(content: string): string[] {
  const titles: string[] = [];
  const pattern = /^\s*(?:it|test)(?:\.(?:skip|only))?\(\s*(['"`])((?:\\.|(?!\1)[^\r\n])+)\1/gmu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    const raw = match[2].replace(/\\(['"`\\])/g, '$1').trim();
    if (raw) titles.push(raw);
  }
  return titles;
}

function scanTestFiles(
  rootDir: string,
  subdir: string,
  suffix: string,
  kind: TestKind
): TestFileItem[] {
  const dirPath = resolve(rootDir, subdir);
  if (!existsSync(dirPath)) return [];
  const entries = readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(suffix))
    .sort((a, b) => a.name.localeCompare(b.name));

  const files: TestFileItem[] = [];
  for (const entry of entries) {
    const absPath = join(dirPath, entry.name);
    const relPath = relative(rootDir, absPath).replace(/\\/g, '/');
    const content = readFileSync(absPath, 'utf8');
    const categoryId = classifyFile(relPath, kind);
    const { dependencies, envFlags, heavyOllama } = detectDependencies(content, kind, relPath);
    const titles = extractTestTitles(content);
    const effectiveTitles = titles.length > 0 ? titles : [entry.name];
    const fileId = `${kind}:${relPath}`;
    const estimatedTimeoutMs = kind === 'playwright'
      ? (relPath.includes('block-puzzle') ? 1_260_000 : 180_000)
      : heavyOllama
        ? 300_000
        : 60_000;

    const tests: TestCaseItem[] = effectiveTitles.map((title, index) => ({
      id: `${fileId}::${index}::${title}`,
      fileId,
      categoryId,
      title,
      kind,
      filePath: relPath,
      testName: title,
      dependencies,
      envFlags,
      estimatedTimeoutMs,
      heavyOllama,
    }));

    files.push({
      id: fileId,
      categoryId,
      filePath: relPath,
      name: entry.name,
      kind,
      dependencies,
      envFlags,
      tests,
      heavyOllama,
    });
  }
  return files;
}

function scanBenchmarks(rootDir: string): TestFileItem[] {
  const dirPath = resolve(rootDir, 'tools/test-center/benchmarks');
  if (!existsSync(dirPath)) return [];
  const entries = readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name));

  const files: TestFileItem[] = [];
  for (const entry of entries) {
    const absPath = join(dirPath, entry.name);
    const relPath = relative(rootDir, absPath).replace(/\\/g, '/');
    try {
      const parsed = JSON.parse(readFileSync(absPath, 'utf8')) as {
        id?: string;
        name?: string;
        timeoutMs?: number;
      };
      const benchId = parsed.id ?? entry.name.replace(/\.json$/u, '');
      const name = parsed.name ?? benchId;
      const timeoutMs = typeof parsed.timeoutMs === 'number' ? parsed.timeoutMs : 1_260_000;
      const fileId = `benchmark:${benchId}`;
      const deps: TestDependency[] = ['ollama', 'chromium'];
      files.push({
        id: fileId,
        categoryId: 'practical-benchmarks',
        filePath: relPath,
        name,
        kind: 'benchmark',
        dependencies: deps,
        envFlags: ['CONTINUUM_LIVE_TESTS'],
        heavyOllama: true,
        tests: [
          {
            id: `benchmark:${benchId}::run`,
            fileId,
            categoryId: 'practical-benchmarks',
            title: name,
            kind: 'benchmark',
            filePath: relPath,
            testName: name,
            dependencies: deps,
            envFlags: ['CONTINUUM_LIVE_TESTS'],
            estimatedTimeoutMs: timeoutMs,
            heavyOllama: true,
          },
        ],
      });
    } catch {
    }
  }
  return files;
}

export function buildTestRegistry(rootDir: string): TestRegistrySnapshot {
  const filesByCategory = new Map<CategoryId, TestFileItem[]>();
  for (const meta of CATEGORIES) {
    filesByCategory.set(meta.id, []);
  }

  const tsFile: TestFileItem = {
    id: 'typecheck:tsconfig.json',
    categoryId: 'typescript',
    filePath: 'tsconfig.json',
    name: 'tsc --noEmit (strict)',
    kind: 'typecheck',
    dependencies: [],
    envFlags: [],
    heavyOllama: false,
    tests: [
      {
        id: 'typecheck:tsconfig.json::strict',
        fileId: 'typecheck:tsconfig.json',
        categoryId: 'typescript',
        title: 'Перевірка TypeScript strict mode (tsc --noEmit)',
        kind: 'typecheck',
        filePath: 'tsconfig.json',
        testName: 'Перевірка TypeScript strict mode (tsc --noEmit)',
        dependencies: [],
        envFlags: [],
        estimatedTimeoutMs: 120_000,
        heavyOllama: false,
      },
    ],
  };
  filesByCategory.get('typescript')?.push(tsFile);

  const buildFile: TestFileItem = {
    id: 'build:package.json',
    categoryId: 'production-build',
    filePath: 'package.json',
    name: 'npm run build (tsc + Vite + esbuild)',
    kind: 'build',
    dependencies: [],
    envFlags: [],
    heavyOllama: false,
    tests: [
      {
        id: 'build:package.json::production',
        fileId: 'build:package.json',
        categoryId: 'production-build',
        title: 'Повна виробнича збірка Continuum',
        kind: 'build',
        filePath: 'package.json',
        testName: 'Повна виробнича збірка Continuum',
        dependencies: [],
        envFlags: [],
        estimatedTimeoutMs: 180_000,
        heavyOllama: false,
      },
    ],
  };
  filesByCategory.get('production-build')?.push(buildFile);

  const discoveredFiles = [
    ...scanTestFiles(rootDir, 'tests/unit', '.test.ts', 'vitest'),
    ...scanTestFiles(rootDir, 'tests/e2e', '.spec.ts', 'playwright'),
    ...scanBenchmarks(rootDir),
  ];

  for (const file of discoveredFiles) {
    const list = filesByCategory.get(file.categoryId);
    if (list) list.push(file);
  }

  let totalFiles = 0;
  let totalTests = 0;
  const categories: TestCategory[] = CATEGORIES.map((meta) => {
    const files = filesByCategory.get(meta.id) ?? [];
    const catTests = files.reduce((sum, file) => sum + file.tests.length, 0);
    totalFiles += files.length;
    totalTests += catTests;
    return {
      id: meta.id,
      name: meta.name,
      description: meta.description,
      empty: catTests === 0,
      emptyReason: catTests === 0 ? meta.emptyReason : null,
      files,
      totalTests: catTests,
    };
  });

  return {
    generatedAt: Date.now(),
    categories,
    totalFiles,
    totalTests,
  };
}

export function flattenRegistryTests(registry: TestRegistrySnapshot): Map<string, TestCaseItem> {
  const map = new Map<string, TestCaseItem>();
  for (const category of registry.categories) {
    for (const file of category.files) {
      for (const item of file.tests) {
        map.set(item.id, item);
      }
    }
  }
  return map;
}
