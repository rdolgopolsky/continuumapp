
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { discoverDeclarations } from '../server/discovery';
import { metadataPath, recommendationPath } from '../server/metadata';
import { buildRegistryProfiles } from '../server/profiles';
import { buildTestRegistry, flattenRegistryTests, resolveRegistryItem } from '../server/registry';

const roots: string[] = [];

function makeRepository(): string {
  const root = mkdtempSync(join(tmpdir(), 'continuum-registry-'));
  roots.push(root);
  return root;
}

function write(root: string, file: string, text: string): void {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('читає AST без імпорту тесту та знаходить вкладені, умовні й параметризовані сценарії', () => {
  const source = [
    "import { describe, it as scenario, beforeAll } from 'vitest';",
    "throw new Error('top-level execution');",
    "beforeAll(() => { throw new Error('hook execution'); });",
    'const example = "' + "it('not a scenario', () => {})" + '";',
    "describe('пам’ять', () => {",
    "  scenario('зберігає', () => {});",
    "  for (const type of ['текст', 'зображення'] as const) {",
    "    scenario('відновлює ' + type, () => {});",
    '  }',
    "  scenario.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('живий', () => {});",
    "  scenario.each([[1], [2]])('параметр %i', () => {});",
    '});',
  ].join('\n');

  const cases = discoverDeclarations(source, 'tests/nested/memory.test.ts', 'vitest');
  expect(cases.map(({ fullName }) => fullName)).toEqual([
    'пам’ять зберігає', 'пам’ять відновлює текст', 'пам’ять відновлює зображення',
    'пам’ять живий', 'пам’ять параметр %i',
  ]);
  expect(cases[3].envFlags).toEqual(['CONTINUUM_LIVE_TESTS']);
  expect(cases[4].group).toBe(true);
});

test('відображає нові файли, підхоплює метадані сценарію та прибирає повтори у профілях', () => {
  const root = makeRepository();
  const file = 'tests/unit/nested/flow.spec.ts';
  const declaration = "import { describe, it } from 'vitest'; describe('план', () => { it('відновлює', () => {}); });";
  write(root, file, declaration);
  const initial = buildTestRegistry(root);
  const item = [...flattenRegistryTests(initial).values()][0];
  expect(initial.totalFiles).toBe(1);
  expect(initial.categories.find(({ id }) => id === 'uncategorized')?.totalTests).toBe(1);

  write(root, file, "import { test } from 'vitest'; test('новий', () => {});\n" + declaration);
  write(root, metadataPath, JSON.stringify({
    [file]: {
      testType: 'unit',
      categories: ['memory'],
      cases: { 'план відновлює': { categories: ['execution-continuity', 'context-budget'], requiredRegression: true } },
    },
  }));
  write(root, recommendationPath, JSON.stringify({ name: 'Перевірка плану', description: '', include: [{ file, scenario: 'план відновлює' }] }));
  write(root, 'tools/test-center/focused-tests.json', JSON.stringify({ name: 'Цільова перевірка', description: '', include: [{ file, scenario: 'новий' }] }));

  const registry = buildTestRegistry(root);
  const items = flattenRegistryTests(registry);
  const current = items.get(item.id);
  expect(registry.totalTests).toBe(2);
  expect(registry.issues).toEqual([]);
  expect(current?.categories).toEqual(expect.arrayContaining(['memory', 'execution-continuity', 'context-budget', 'unit-tests']));
  expect(current?.requiredRegression).toBe(true);
  expect(resolveRegistryItem(items, item.fileId + '::0::відновлює')?.id).toBe(item.id);

  const profiles = buildRegistryProfiles(root, registry);
  expect(profiles.find(({ id }) => id === 'agent-runtime')?.itemIds).toHaveLength(2);
  expect(profiles.find(({ recommended }) => recommended)?.itemIds).toEqual([item.id]);
  const targeted = profiles.find(({ id }) => id === 'continuum-focused');
  expect(targeted?.recommended).toBe(true);
  expect(targeted?.itemIds).toEqual([...items.values()].filter(entry => entry.testName === 'новий').map(entry => entry.id));
});

test('перевіряє застарілі посилання, проблемні залежності, дублікати та невідповідні профілі', () => {
  const root = makeRepository();
  const file = 'tests/unit/current.test.ts';
  write(root, file, "import { test } from 'vitest'; test('та сама назва', () => {}); test('та сама назва', () => {});");
  write(root, 'tests/unit/unlisted.test.ts', "import { test } from 'vitest'; test('автовиявлення', () => {});");
  write(root, 'tests/e2e/syntax.spec.ts', 'test(');
  write(root, 'tools/test-center/benchmarks/broken.json', '{}');
  write(root, metadataPath, JSON.stringify({
    [file]: { testType: 'desktop-e2e', categories: ['unknown'], modelCapabilities: ['vision'], cases: { missing: {} } },
    'tests/unit/deleted.test.ts': { categories: ['memory'] },
    'tests/unit/unlisted.test.ts': { dependencies: ['unknown'] },
  }));
  write(root, recommendationPath, JSON.stringify({ name: 'Застарілий профіль', description: '', include: [{ file, scenario: 'відсутній сценарій' }] }));

  const registry = buildTestRegistry(root);
  const profiles = buildRegistryProfiles(root, registry);
  const codes = new Set(registry.issues.map(({ code }) => code));
  expect(codes).toEqual(new Set(['missing-test', 'uncategorized', 'invalid-reference', 'deleted-file', 'duplicate', 'dependency', 'profile-mismatch']));
  expect(profiles.some(({ recommended }) => recommended)).toBe(false);
  expect(registry.totalTests).toBe(2);
});
