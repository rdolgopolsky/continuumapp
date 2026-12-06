import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fullWorkspacePermissions } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { ProcessManager } from '../../src/main/terminal';
import { Runtime } from '../../src/main/runtime';
import { pickWorkspace } from '../../src/main/workspaces';
import { recordAgentEvidence, recordTestEvidence } from '../test-evidence';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

const testModel = process.env.CONTINUUM_MODEL?.trim() || 'qwen3.5:9b';

describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Реальне агентне виконання qwen3.5:9b через Ollama', () => {
  it('Сценарій A (Git): ініціалізує git, створює .gitignore без .env і робить перший коміт', async () => {
    const dir = tempDir('live-git-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'sample-app', version: '1.0.0', private: true }, null, 2));
    writeFileSync(join(dir, 'index.js'), 'export const appName = "ContinuumSample";\n');
    writeFileSync(join(dir, '.env'), 'SECRET_TOKEN=super-secret-do-not-commit\n');
    mkdirSync(join(dir, 'node_modules'));
    writeFileSync(join(dir, 'node_modules', 'dummy.js'), 'module.exports = 1;\n');

    const store = new Store(':memory:');
    store.settings({ ...store.settings(), model: testModel });
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    const pm = new ProcessManager(() => undefined);
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, async () => true, () => undefined, pm);

    try {
      const chat = runtime.chat(space.id, 'Ініціалізація Git');
      await runtime.send(
        chat.id,
        'Ініціалізуй Git у цьому робочому просторі, створи .gitignore (обов’язково додай .env та node_modules), налаштуй локально user.name і user.email у цьому репозиторії та зроби перший коміт усіх дозволених файлів проєкту. Переконайся через git status, що .env і node_modules не потрапили до коміту.',
        [],
      );

      recordAgentEvidence('Git', runtime.runs(chat.id), runtime.plans(chat.id));
      const gitProbe = (...args: string[]) => spawnSync('git.exe', args, { cwd: dir, encoding: 'utf8', windowsHide: true });
      const nameConfigured = gitProbe('config', '--local', '--get', 'user.name').status === 0;
      const emailConfigured = gitProbe('config', '--local', '--get', 'user.email').status === 0;
      const index = gitProbe('ls-files');
      recordTestEvidence({ label: 'Git — стан репозиторію', nameConfigured, emailConfigured, indexExitCode: index.status,
        indexFiles: index.stdout?.trim().split(/\r?\n/u).filter(Boolean).slice(0, 16),
        headExitCode: gitProbe('rev-parse', '--verify', 'HEAD').status });
      expect(existsSync(join(dir, '.git'))).toBe(true);
      expect(existsSync(join(dir, '.gitignore'))).toBe(true);
      const gitignore = readFileSync(join(dir, '.gitignore'), 'utf8');
      expect(gitignore).toContain('.env');
      expect(gitignore).toContain('node_modules');
      expect(nameConfigured, 'Локальний user.name').toBe(true);
      expect(emailConfigured, 'Локальний user.email').toBe(true);

      const logOut = execFileSync('git.exe', ['log', '--oneline'], { cwd: dir, encoding: 'utf8' });
      expect(logOut.trim().length).toBeGreaterThan(0);

      const tracked = execFileSync('git.exe', ['ls-files'], { cwd: dir, encoding: 'utf8' });
      expect(tracked).toContain('index.js');
      expect(tracked).toContain('.gitignore');
      expect(tracked).not.toContain('.env');
      expect(tracked).not.toContain('node_modules');

      const runs = runtime.runs(chat.id);
      expect(runs.length).toBe(1);
      expect(runs[0].operations.some(op => op.tool === 'terminal_run' && op.status === 'completed'), 'Агент виконав команду через термінал').toBe(true);
      expect(runtime.messages(chat.id).at(-1)?.content).not.toContain('не маю прямого доступу');
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 120000);

  it('Сценарій B (Багатокрокове програмування): знаходить помилку у файлах, виправляє patch-ем і перевіряє тестом', async () => {
    const dir = tempDir('live-code-');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'calc-fixture', type: 'module', scripts: { test: 'node --test' } }, null, 2));
    writeFileSync(join(dir, 'math.js'), 'export function sumTotal(prices) {\n  return prices.reduce((acc, price) => acc - price, 0);\n}\n');
    writeFileSync(join(dir, 'math.test.js'), 'import assert from "node:assert/strict";\nimport test from "node:test";\nimport { sumTotal } from "./math.js";\ntest("sumTotal adds all prices", () => { assert.equal(sumTotal([10, 20, 5]), 35); });\n');

    const store = new Store(':memory:');
    store.settings({ ...store.settings(), model: testModel });
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    const pm = new ProcessManager(() => undefined);
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, async () => true, () => undefined, pm);

    try {
      const chat = runtime.chat(space.id, 'Виправлення помилки');
      await runtime.send(
        chat.id,
        'У проєкті падає тест. Прочитай файли, знайди й виправ першопричину помилки та запусти npm test щоб переконатися, що тест проходить.',
        [],
      );

      recordAgentEvidence('Багатокрокове програмування', runtime.runs(chat.id), runtime.plans(chat.id));
      const result = execFileSync(process.execPath, ['--test'], { cwd: dir, encoding: 'utf8' });
      expect(result).toContain('pass 1');
      const runs = runtime.runs(chat.id);
      expect(runs[0].operations.some(op => op.tool === 'workspace_read' || op.tool === 'workspace_list')).toBe(true);
      expect(runs[0].operations.some(op => op.tool === 'workspace_apply_patch' || op.tool === 'workspace_write')).toBe(true);
      expect(runs[0].operations.some(op => op.tool === 'terminal_run' && op.status === 'completed'), 'Агент виконав команду через термінал').toBe(true);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 120000);

  it('Сценарій C (Автономна пропозиція): відповідь «зроби» успадковує workspaceId і виконує запропоноване завдання', async () => {
    const dir = tempDir('live-auto-handoff-');
    writeFileSync(join(dir, 'notes.txt'), 'Draft note\n');
    const store = new Store(':memory:');
    store.settings({ ...store.settings(), model: testModel });
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'full', permissions: fullWorkspacePermissions(true) });
    const pm = new ProcessManager(() => undefined);
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, async () => true, () => undefined, pm);

    try {
      const delivered = runtime.deliverAutonomousMessage(
        'Пропоную ініціалізувати Git у проєкті ' + space.name + ', створити файл .gitignore з рядком .env та виконати перший коміт.',
        { action: 'SEND_MESSAGE', reason: 'Пропозиція ініціалізації Git', workspaceId: space.id },
      );
      expect(delivered.chat.workspace).toBe(space.id);

      await runtime.send(delivered.chat.id, 'зроби', []);
      recordAgentEvidence('Погоджена пропозиція', runtime.runs(delivered.chat.id), runtime.plans(delivered.chat.id));
      expect(runtime.runs(delivered.chat.id).at(-1)?.workspaceId).toBe(space.id);
      expect(existsSync(join(dir, '.git'))).toBe(true);
      expect(existsSync(join(dir, '.gitignore'))).toBe(true);
      expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toContain('.env');
      expect(execFileSync('git.exe', ['rev-parse', '--verify', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim()).toMatch(/^[a-f0-9]{40,64}$/u);
      expect(store.list('tasks').some(task => task.status === 'done')).toBe(true);
    } finally {
      pm.stopAll();
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
    }
  }, 120000);
});
