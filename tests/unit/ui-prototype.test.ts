import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import {
  collectAllFolderPaths,
  createStandardVfs,
  findVfsNode,
  insertVfsNode,
  removeVfsNode,
  renameVfsNode,
} from '../../tools/ui-prototype/src/fixtures/files';
import {
  SETTINGS_CATEGORIES,
  SETTINGS_SEARCH_INDEX,
  searchSettingsMetadata,
  validateSettingNumber,
} from '../../tools/ui-prototype/src/fixtures/settings-meta';
import { createInitialTerminals, simulateTerminalCommand } from '../../tools/ui-prototype/src/fixtures/terminals';
import { buildScenarioState, SCENARIO_LIST } from '../../tools/ui-prototype/src/scenarios/presets';
import { PROTOTYPE_STORAGE_KEY } from '../../tools/ui-prototype/src/state/storage';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function walkFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFiles(full));
    } else if (entry.isFile()) {
      result.push(full);
    }
  }
  return result;
}

test('Перевіряє сувору типізацію TypeScript та ізольовану збірку прототипу UI 2.0', () => {
  const root = process.cwd();
  const tscBin = resolve(root, 'node_modules/typescript/bin/tsc');
  const viteBin = resolve(root, 'node_modules/vite/bin/vite.js');
  const outDir = mkdtempSync(join(tmpdir(), 'continuum-ui2-build-'));
  tempDirs.push(outDir);

  execFileSync(process.execPath, [tscBin, '--noEmit', '-p', 'tools/ui-prototype/tsconfig.json'], {
    cwd: root,
    stdio: 'pipe',
  });

  execFileSync(
    process.execPath,
    [viteBin, 'build', '--config', 'tools/ui-prototype/vite.config.ts', '--outDir', outDir, '--emptyOutDir'],
    { cwd: root, stdio: 'pipe' },
  );
});

test('Гарантує ізоляцію від production-сервісів, відсутність коментарів, any та range-повзунків', () => {
  const protoSrc = resolve(process.cwd(), 'tools/ui-prototype/src');
  const files = walkFiles(protoSrc);
  expect(files.length).toBeGreaterThan(20);

  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    expect(text).not.toMatch(/from\s+['"]\.\.\/\.\.\/\.\.\/src\//u);
    expect(text).not.toMatch(/\bnode-pty\b|\belectron\b/u);
    expect(text).not.toMatch(/continuum-inspector-width|continuum-files:|continuum-terminal:/u);
    expect(text).not.toMatch(/type=["']range["']/u);
    expect(text).not.toMatch(/:\s*any\b|\bas\s+any\b/u);

    if (file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.scss')) {
      expect(text).not.toMatch(/^\s*\/\//mu);
      expect(text).not.toMatch(/\/\*[\s\S]*?\*\//u);
    }
  }

  const sharedSrc = resolve(process.cwd(), 'shared/ui');
  const sharedFiles = walkFiles(sharedSrc);
  expect(sharedFiles.length).toBeGreaterThan(15);
  for (const file of sharedFiles) {
    const text = readFileSync(file, 'utf8');
    expect(text).not.toMatch(/from\s+['"](?:\.\.\/)+src\//u);
    expect(text).not.toMatch(/from\s+['"](?:\.\.\/)+tools\//u);
    expect(text).not.toMatch(/\bnode-pty\b|\belectron\b/u);
    expect(text).not.toMatch(/continuum-inspector-width|continuum-files:|continuum-terminal:/u);
    expect(text).not.toMatch(/type=["']range["']/u);
    expect(text).not.toMatch(/:\s*any\b|\bas\s+any\b/u);
    if (file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.scss')) {
      expect(text).not.toMatch(/^\s*\/\//mu);
      expect(text).not.toMatch(/\/\*[\s\S]*?\*\//u);
    }
  }

  const tokensScss = readFileSync(resolve(sharedSrc, 'styles/tokens.scss'), 'utf8');
  const darkBlock = tokensScss.split('.c2-shell[data-theme="light"]')[0] ?? '';
  const lightBlock = tokensScss.split('.c2-shell[data-theme="light"]')[1] ?? '';
  const darkColorVars = darkBlock.match(/--c2-(?:bg|text|border|focus|accent|success|warning|danger|info|diff|shadow|backdrop)[\w-]*/gu) ?? [];
  for (const token of darkColorVars) {
    expect(lightBlock).toContain(token);
  }
});

test('Перевіряє симулятор віртуальної файлової системи, термінала, збереження стану та 20 сценаріїв', () => {
  expect(PROTOTYPE_STORAGE_KEY).toBe('continuum-ui2-prototype:v1');
  expect(SCENARIO_LIST).toHaveLength(20);

  for (const entry of SCENARIO_LIST) {
    const snapshot = buildScenarioState(entry.id);
    expect(snapshot.scenarioId).toBe(entry.id);
    expect(snapshot.chats.length).toBeGreaterThan(0);
    expect(snapshot.models.every(m => m.fixtureNote.includes('fixture'))).toBe(true);
  }

  let vfs = createStandardVfs();
  expect(collectAllFolderPaths(vfs)).toContain('src/engine');
  vfs = insertVfsNode(vfs, 'src', {
    id: 'test-new',
    path: 'src/helper.ts',
    name: 'helper.ts',
    kind: 'file',
    content: 'export const ok = true;\n',
    savedContent: 'export const ok = true;\n',
  });
  expect(findVfsNode(vfs, 'src/helper.ts')?.name).toBe('helper.ts');

  vfs = renameVfsNode(vfs, 'src/helper.ts', 'utils.ts');
  expect(findVfsNode(vfs, 'src/utils.ts')?.name).toBe('utils.ts');
  expect(findVfsNode(vfs, 'src/helper.ts')).toBeUndefined();

  vfs = removeVfsNode(vfs, 'src/utils.ts');
  expect(findVfsNode(vfs, 'src/utils.ts')).toBeUndefined();

  const terminals = createInitialTerminals();
  expect(terminals.length).toBeGreaterThanOrEqual(3);

  const pwdRes = simulateTerminalCommand('pwd', terminals[0].cwd, vfs);
  expect(pwdRes.outputLines[0]).toContain('continuum-arcade');

  const lsRes = simulateTerminalCommand('ls', terminals[0].cwd, vfs);
  expect(lsRes.outputLines.some(line => line.includes('src/'))).toBe(true);

  const cdRes = simulateTerminalCommand('cd src', terminals[0].cwd, vfs);
  expect(cdRes.nextCwd).toBe('D:\\Demo\\continuum-arcade\\src');

  const clearRes = simulateTerminalCommand('clear', terminals[0].cwd, vfs);
  expect(clearRes.clear).toBe(true);
});

test('Перевіряє 7 категорій налаштувань, пошук, валідацію та відповідність production-контрактам', () => {
  expect(SETTINGS_CATEGORIES.map(c => c.id)).toEqual([
    'general',
    'models',
    'memory',
    'autonomy',
    'workspace',
    'security',
    'developer',
  ]);

  const productionKeys = [
    'model',
    'embeddingModel',
    'context',
    'tokens',
    'temperature',
    'keepAlive',
    'thinking',
    'theme',
    'autonomous',
    'interval',
    'backgroundTokens',
    'dailyLimit',
    'notifications',
    'quietStart',
    'quietEnd',
    'gameMode',
    'tray',
    'autoStart',
    'browserAutoOpen',
    'maxIterations',
    'maxTaskSeconds',
    'maxTaskTokens',
    'taskBudgetMode',
    'taskInitialTokens',
    'maxToolCalls',
    'maxStageRetries',
    'adaptiveMode',
    'minContext',
    'maxContext',
    'maxOutputPerCall',
    'minTemperature',
    'maxTemperature',
    'thinkingMode',
    'vramBudgetMb',
    'allowCpuOffload',
    'keepModelWarm',
    'autoCalibrateNewModels',
    'developerMode',
    'backgroundMaxContext',
    'backgroundMaxCallsPerCycle',
  ];

  const indexedKeys = new Set(SETTINGS_SEARCH_INDEX.map(entry => entry.productionKey));
  for (const key of productionKeys) {
    expect(indexedKeys.has(key)).toBe(true);
  }

  expect(searchSettingsMetadata('vramBudgetMb').some(e => e.id === 'setting-vram-budget')).toBe(true);
  expect(searchSettingsMetadata('allowCpuOffload').some(e => e.id === 'setting-cpu-offload')).toBe(true);
  expect(searchSettingsMetadata('Автономність').length).toBeGreaterThan(3);
  expect(searchSettingsMetadata('неіснуючий_запит_123')).toEqual([]);

  expect(validateSettingNumber('14336', 1024, 65536, true).valid).toBe(true);
  expect(validateSettingNumber('500', 1024, 65536, true).valid).toBe(false);
  expect(validateSettingNumber('12.5', 1, 60, true).valid).toBe(false);
  expect(validateSettingNumber('0.65', 0, 2, false).valid).toBe(true);
  expect(validateSettingNumber('abc', 0, 2, false).valid).toBe(false);
});
