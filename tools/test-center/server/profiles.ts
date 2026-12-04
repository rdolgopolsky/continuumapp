import type { ProfileDefinition, TestDependency, TestRegistrySnapshot } from '../shared/types';

function pickFileIds(
  registry: TestRegistrySnapshot,
  predicate: (filePath: string, categoryId: string, deps: TestDependency[]) => boolean
): { itemIds: string[]; dependencies: TestDependency[] } {
  const itemIds: string[] = [];
  const deps = new Set<TestDependency>();
  for (const category of registry.categories) {
    for (const file of category.files) {
      if (predicate(file.filePath, category.id, file.dependencies)) {
        for (const test of file.tests) {
          itemIds.push(test.id);
        }
        for (const dep of file.dependencies) {
          deps.add(dep);
        }
      }
    }
  }
  return { itemIds, dependencies: Array.from(deps) };
}

export function buildBuiltInProfiles(registry: TestRegistrySnapshot): ProfileDefinition[] {
  const now = Date.now();

  const quickCheck = pickFileIds(
    registry,
    (filePath, categoryId, deps) =>
      categoryId === 'typescript' ||
      (filePath.startsWith('tests/unit/') && !deps.includes('ollama') && !filePath.includes('-live.'))
  );

  const browserVision = pickFileIds(
    registry,
    (_filePath, categoryId) =>
      categoryId === 'browser' || categoryId === 'vision' || categoryId === 'browser-vision'
  );

  const agentRuntime = pickFileIds(
    registry,
    (_filePath, categoryId) =>
      categoryId === 'agent-execution' ||
      categoryId === 'long-horizon' ||
      categoryId === 'adaptive-parameters' ||
      categoryId === 'adaptive-task-budget' ||
      categoryId === 'skills-engine' ||
      categoryId === 'autonomy'
  );

  const architecture = pickFileIds(
    registry,
    (_filePath, categoryId) =>
      categoryId === 'typescript' ||
      categoryId === 'production-build' ||
      categoryId === 'unit-tests' ||
      categoryId === 'integration-tests' ||
      categoryId === 'workspace-terminal'
  );

  const security = pickFileIds(
    registry,
    (filePath, categoryId) =>
      categoryId === 'security' ||
      filePath.endsWith('storage.test.ts') ||
      filePath.endsWith('agent-execution.test.ts') ||
      filePath.endsWith('skills.test.ts')
  );

  const fullRegression = pickFileIds(
    registry,
    (_filePath, categoryId) => categoryId !== 'practical-benchmarks'
  );

  const practicalBenchmarks = pickFileIds(
    registry,
    (_filePath, categoryId) => categoryId === 'practical-benchmarks'
  );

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
