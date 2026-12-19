
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CategoryId, ProfileDefinition, TestCaseItem, TestRegistrySnapshot } from '../shared/types';
import { recommendationPath, recommendationSchema } from './metadata';
import { flattenRegistryTests, resolveRegistryItem } from './registry';

function selection(items: TestCaseItem[]): Pick<ProfileDefinition, 'itemIds' | 'dependencies'> {
  return {
    itemIds: [...new Set(items.map(({ id }) => id))],
    dependencies: [...new Set(items.flatMap(({ dependencies }) => dependencies))],
  };
}

export function buildBuiltInProfiles(registry: TestRegistrySnapshot): ProfileDefinition[] {
  const now = Date.now();
  const items = [...flattenRegistryTests(registry).values()];
  const select = (predicate: (item: TestCaseItem) => boolean) => selection(items.filter(predicate));
  const inCategories = (...ids: CategoryId[]) => (item: TestCaseItem) =>
    (item.categories ?? [item.categoryId]).some((id) => ids.includes(id));
  const practical = inCategories('practical-benchmarks');

  const quickCheck = select((item) => item.kind === 'typecheck' || (item.testType === 'unit' && item.dependencies.length === 0));
  const browserVision = select(inCategories('browser', 'vision', 'browser-vision'));
  const agentRuntime = select(inCategories('agent-execution', 'long-horizon', 'execution-continuity', 'context-budget', 'adaptive-parameters', 'adaptive-task-budget', 'resource-management', 'hardware-calibration', 'model-selection', 'skills-engine', 'autonomy', 'memory', 'git', 'project-management', 'background-isolation'));
  const architecture = select(inCategories('typescript', 'production-build', 'unit-tests', 'integration-tests', 'workspace-terminal'));
  const security = select(inCategories('security'));
  const fullRegression = select((item) => !practical(item));
  const practicalBenchmarks = select(practical);

  return [
    {
      id: 'quick-check',
      name: 'Quick Check',
      description: 'TypeScript strict та швидкі детерміновані unit-тести без локальної моделі.',
      builtIn: true,
      itemIds: quickCheck.itemIds,
      dependencies: quickCheck.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'browser-vision',
      name: 'Browser & Vision',
      description: 'Усі браузерні тести, мультимодальний Vision та спільні сценарії Browser + Vision.',
      builtIn: true,
      itemIds: browserVision.itemIds,
      dependencies: browserVision.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'agent-runtime',
      name: 'Agent Runtime',
      description: 'Виконання агента, довготривалі плани, адаптивні параметри, бюджет, навички й автономність.',
      builtIn: true,
      itemIds: agentRuntime.itemIds,
      dependencies: agentRuntime.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'architecture',
      name: 'Architecture',
      description: 'TypeScript, виробнича збірка, модульні, інтеграційні та workspace-перевірки.',
      builtIn: true,
      itemIds: architecture.itemIds,
      dependencies: architecture.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'security',
      name: 'Security',
      description: 'Авторизація Web API, межі шляхів, захист секретів, junction та безпека скілів.',
      builtIn: true,
      itemIds: security.itemIds,
      dependencies: security.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'full-regression',
      name: 'Full Regression',
      description: 'Усі перевірки збірки, unit, integration, live та E2E-тести без важких практичних бенчмарків.',
      builtIn: true,
      itemIds: fullRegression.itemIds,
      dependencies: fullRegression.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'practical-benchmarks',
      name: 'Practical Benchmarks',
      description: 'Складні агентні завдання на реальних проєктах із незалежною перевіркою результату.',
      builtIn: true,
      itemIds: practicalBenchmarks.itemIds,
      dependencies: practicalBenchmarks.dependencies,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'custom-selection',
      name: 'Custom Selection',
      description: 'Довільний вибір категорій, окремих файлів або конкретних тестів користувачем.',
      builtIn: true,
      itemIds: [],
      dependencies: [],
      createdAt: now,
      updatedAt: now,
    },
  ];
}



export function buildRegistryProfiles(rootDir: string, registry: TestRegistrySnapshot, custom: ProfileDefinition[] = []): ProfileDefinition[] {
  const items = flattenRegistryTests(registry);
  const profiles = buildBuiltInProfiles(registry);
  for (const [id, relativePath] of [
    ['continuum-focused', 'tools/test-center/focused-tests.json'],
    ['calibration-live', 'tools/test-center/calibration-live-tests.json'],
    ['background-autonomy-ab', 'tools/test-center/background-autonomy-ab-tests.json'],
    ['background-isolation', 'tools/test-center/background-isolation-tests.json'],
    ['hybrid-visual', 'tools/test-center/hybrid-visual-tests.json'],
    ['hybrid-deterministic', 'tools/test-center/hybrid-deterministic-tests.json'],
    ['workspace-ide-deterministic', 'tools/test-center/workspace-ide-tests.json'],
    ['workspace-ide-visual', 'tools/test-center/workspace-ide-visual-tests.json'],
    ['workspace-terminal-windows', 'tools/test-center/workspace-terminal-windows-tests.json'],
    ['workspace-ide-recheck', 'tools/test-center/workspace-ide-recheck-tests.json'],
    ['workspace-architecture', 'tools/test-center/workspace-architecture-tests.json'],
    ['ui-prototype-visual', 'tools/test-center/ui-prototype-visual-tests.json'],
    ['ui-prototype-deterministic', 'tools/test-center/ui-prototype-deterministic-tests.json'],
    ['ui2-visual-parity', 'tools/test-center/ui2-visual-parity-tests.json'],
    ['ui2-windows-native', 'tools/test-center/ui2-windows-native-tests.json'],
    ['recommended', recommendationPath],
    ['runtime-baseline', 'tools/test-center/runtime-baseline-tests.json'],
    ['platform-core', 'tools/test-center/platform-core-tests.json'],
    ['runtime-stability', 'tools/test-center/runtime-stability-tests.json'],
    ['runtime-desktop', 'tools/test-center/runtime-desktop-tests.json'],
  ]) {
    const path = join(rootDir, relativePath);
    if (!existsSync(path)) continue;
    try {
      const definition = recommendationSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
      const recommended = new Map<string, TestCaseItem>();
      let valid = true;
      for (const { file, scenario } of definition.include) {
        const matches = [...items.values()].filter((item) => item.filePath === file &&
          (scenario === undefined || item.selection?.fullName === scenario || item.testName === scenario));
        if (!matches.length || (scenario && matches.length > 1)) {
          valid = false;
          registry.issues.push({ code: 'profile-mismatch', path: file, message: 'Некоректне посилання з рекомендованого набору: ' + (scenario ?? file) });
        }
        for (const item of matches) {
          if (recommended.has(item.id)) {
            registry.issues.push({ code: 'duplicate', path: file, message: 'Повтор у рекомендованому наборі: ' + item.testName });
          }
          recommended.set(item.id, item);
        }
      }
      if (valid) {
        profiles.unshift({
          id, builtIn: true, recommended: true, name: definition.name, description: definition.description,
          ...selection([...recommended.values()]), createdAt: registry.generatedAt, updatedAt: registry.generatedAt,
        });
      }
    } catch (error) {
      registry.issues.push({ code: 'invalid-reference', path: relativePath, message: String(error) });
    }
  }
  for (const profile of custom) {
    const resolved = profile.itemIds.flatMap((id) => {
      const item = resolveRegistryItem(items, id);
      if (item) return [item];
      registry.issues.push({ code: 'profile-mismatch', path: profile.name, message: 'Тест відсутній у реєстрі: ' + id });
      return [];
    });
    if (new Set(resolved.map(({ id }) => id)).size < resolved.length) {
      registry.issues.push({ code: 'duplicate', path: profile.name, message: 'Профіль містить повторювані сценарії.' });
    }
    profiles.push({ ...profile, ...selection(resolved) });
  }
  return profiles;
}
