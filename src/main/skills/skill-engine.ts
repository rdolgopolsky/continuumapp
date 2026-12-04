import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import type {
  DiscoveredLocalSkill,
  SkillActivationMode,
  SkillDetail,
  SkillOrigin,
  SkillRecord,
  SkillResource,
  SkillRevision,
  SkillScope,
  SkillTrust,
} from '../../contracts';
import type { Store } from '../database';
import { redactSecrets } from '../workspaces';
import { normalizeSkillSlug, parseSkillDocument, serializeSkillDocument } from './skill-parser';
import { extractFrontmatterQuickInfo, validateSkill } from './skill-validator';
import { createZip, readSafeZip, validateZipEntryPath } from './skill-zip';

const MAX_RESOURCE_FILES = 150;
const MAX_RESOURCE_SIZE = 1 * 1024 * 1024;
const MAX_TOTAL_SKILL_SIZE = 5 * 1024 * 1024;

function isInsideRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

function assertSafeRealPath(root: string, target: string): string {
  const realRoot = realpathSync.native(root);
  const realTarget = realpathSync.native(target);
  if (!isInsideRoot(realRoot, realTarget)) {
    throw new Error('Шлях виходить за межі дозволеної директорії навички.');
  }
  return realTarget;
}

function classifyResourceKind(relPath: string): SkillResource['kind'] {
  const top = relPath.split('/')[0]?.toLowerCase() ?? '';
  if (top === 'references') return 'reference';
  if (top === 'scripts') return 'script';
  if (top === 'assets') return 'asset';
  return 'other';
}

function collectSafeFolderFiles(folderRoot: string): Array<{ relPath: string; buffer: Buffer }> {
  const rootStat = lstatSync(folderRoot, { throwIfNoEntry: false });
  if (!rootStat || !rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('Неприпустима папка навички або виявлено символічне посилання / junction.');
  }
  const realRoot = realpathSync.native(folderRoot);
  if (realRoot.toLowerCase() !== normalize(folderRoot).toLowerCase()) {
    throw new Error('Папка навички не може бути перенаправленням або junction.');
  }

  const collected: Array<{ relPath: string; buffer: Buffer }> = [];
  let totalBytes = 0;

  function walk(currentDir: string, relPrefix: string) {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (collected.length >= MAX_RESOURCE_FILES) {
        throw new Error(`Перевищено ліміт кількості файлів у навичці (${MAX_RESOURCE_FILES}).`);
      }
      if (entry.name.startsWith('.') && entry.name !== '.skillignore') continue;
      if (entry.name === 'node_modules') continue;
      const fullPath = join(currentDir, entry.name);
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        throw new Error('Символічні посилання та junction у папці навички заборонені: ' + entry.name);
      }
      assertSafeRealPath(realRoot, fullPath);
      const relPath = relPrefix ? relPrefix + '/' + entry.name : entry.name;
      if (stat.isDirectory()) {
        walk(fullPath, relPath);
      } else if (stat.isFile()) {
        if (stat.size > MAX_RESOURCE_SIZE) {
          throw new Error(`Файл «${relPath}» перевищує ліміт 1 МіБ.`);
        }
        totalBytes += stat.size;
        if (totalBytes > MAX_TOTAL_SKILL_SIZE) {
          throw new Error('Загальний розмір навички перевищує ліміт 5 МіБ.');
        }
        collected.push({ relPath: validateZipEntryPath(relPath), buffer: readFileSync(fullPath) });
      }
    }
  }

  walk(folderRoot, '');
  return collected;
}

function buildResourcesAndScriptContents(files: Array<{ relPath: string; buffer: Buffer }>): {
  resources: SkillResource[];
  scriptContents: Record<string, string>;
} {
  const resources: SkillResource[] = [];
  const scriptContents: Record<string, string> = {};
  for (const file of files) {
    if (file.relPath === 'SKILL.md') continue;
    const kind = classifyResourceKind(file.relPath);
    resources.push({ path: file.relPath, kind, size: file.buffer.length });
    if (kind === 'script' && !file.buffer.includes(0)) {
      scriptContents[file.relPath] = file.buffer.toString('utf8');
    }
  }
  resources.sort((a, b) => a.path.localeCompare(b.path));
  return { resources, scriptContents };
}

export function resolveBuiltinSkillsDir(): string | null {
  const dirCandidates = typeof __dirname !== 'undefined'
    ? [
        join(__dirname, '..', 'skills'),
        join(__dirname, '..', '..', 'skills'),
        join(__dirname, '..', '..', '..', 'skills'),
      ]
    : [];
  const candidates = [
    process.env.CONTINUUM_SKILLS_DIR ?? '',
    ...dirCandidates,
    join(process.cwd(), 'skills'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!existsSync(candidate) || !statSync(candidate).isDirectory()) continue;
    const hasSkillBundle = readdirSync(candidate, { withFileTypes: true }).some(
      entry => entry.isDirectory() && existsSync(join(candidate, entry.name, 'SKILL.md')),
    );
    if (hasSkillBundle) return candidate;
  }
  return null;
}

export function defaultCodexSkillDirectories(): Array<{ dir: string; source: 'codex' | 'agents' }> {
  const home = homedir();
  const candidates: Array<{ dir: string; source: 'codex' | 'agents' }> = [
    { dir: join(home, '.agents', 'skills'), source: 'agents' },
    { dir: join(home, '.codex', 'skills', '.system'), source: 'codex' },
    { dir: join(home, '.codex', 'skills'), source: 'codex' },
  ];
  return candidates.filter(item => existsSync(item.dir));
}

export class SkillEngine {
  constructor(
    private readonly dataDirectory: string,
    private readonly store: Store,
  ) {}

  private profileSkillsRoot(): string {
    const dir = join(this.dataDirectory, 'skills', this.store.profile);
    mkdirSync(dir, { recursive: true });
    return realpathSync.native(dir);
  }

  private skillDirectory(slug: string): string {
    const clean = normalizeSkillSlug(slug);
    if (!clean) throw new Error('Неприпустимий ідентифікатор навички.');
    const root = this.profileSkillsRoot();
    const target = resolve(root, clean);
    if (!isInsideRoot(root, target)) throw new Error('Неприпустимий шлях навички.');
    return target;
  }

  private ensureUniqueSlug(desired: string): string {
    const base = normalizeSkillSlug(desired) || 'skill';
    const existing = new Set(this.list().map(s => s.slug));
    if (!existing.has(base)) return base;
    let suffix = 2;
    while (existing.has(`${base}-${suffix}`.slice(0, 64))) {
      suffix++;
    }
    return `${base}-${suffix}`.slice(0, 64);
  }

  ensureBuiltinSeeded() {
    const seededKey = 'skillsBuiltinSeeded:' + this.store.profile;
    const builtinDir = resolveBuiltinSkillsDir();
    if (!builtinDir) return;
    const existingBySlug = new Map(this.list().map(s => [s.slug, s]));
    const alreadySeededOnce = Boolean(this.store.get<boolean>(seededKey));

    const entries = readdirSync(builtinDir, { withFileTypes: true }).filter(e => e.isDirectory());
    for (const entry of entries) {
      const slug = normalizeSkillSlug(entry.name);
      if (!slug) continue;
      const skillFolder = join(builtinDir, entry.name);
      const skillFile = join(skillFolder, 'SKILL.md');
      if (!existsSync(skillFile)) continue;

      const existing = existingBySlug.get(slug);
      if (existing) {
        const targetDir = this.skillDirectory(existing.slug);
        if (!existsSync(join(targetDir, 'SKILL.md'))) {
          mkdirSync(targetDir, { recursive: true });
          cpSync(skillFolder, targetDir, { recursive: true, force: true });
        }
        continue;
      }
      if (alreadySeededOnce) continue;

      const files = collectSafeFolderFiles(skillFolder);
      this.installFromFiles(files, slug, 'builtin', skillFolder, 'builtin', 'global');
    }
    if (!alreadySeededOnce && entries.length > 0) {
      this.store.set(seededKey, true);
    }
  }

  list(): SkillRecord[] {
    return this.store.list('skills').sort((a, b) => a.name.localeCompare(b.name));
  }

  findByIdOrSlug(idOrSlug: string): SkillRecord | undefined {
    const norm = normalizeSkillSlug(idOrSlug);
    return this.list().find(item => item.id === idOrSlug || item.slug === norm);
  }

  detail(id: string): SkillDetail {
    const skill = this.store.item('skills', id);
    const dir = this.skillDirectory(skill.slug);
    const skillFile = join(dir, 'SKILL.md');
    if (!existsSync(skillFile)) {
      throw new Error('Файл SKILL.md відсутній на диску для навички «' + skill.name + '».');
    }
    assertSafeRealPath(dir, skillFile);
    const markdown = readFileSync(skillFile, 'utf8');
    const parsed = parseSkillDocument(markdown, skill.slug);
    return { skill, markdown, body: parsed.body };
  }

  readResource(skillId: string, relPath: string): string {
    const skill = this.store.item('skills', skillId);
    const dir = this.skillDirectory(skill.slug);
    const cleanRel = validateZipEntryPath(relPath);
    const full = resolve(dir, cleanRel);
    if (!isInsideRoot(dir, full)) throw new Error('Вихід за межі папки навички заборонено.');
    const stat = lstatSync(full, { throwIfNoEntry: false });
    if (!stat || !stat.isFile() || stat.isSymbolicLink()) {
      throw new Error('Ресурс не знайдено або є перенаправленням: ' + cleanRel);
    }
    assertSafeRealPath(dir, full);
    if (stat.size > MAX_RESOURCE_SIZE) {
      throw new Error('Ресурс завеликий для читання.');
    }
    const buf = readFileSync(full);
    if (buf.includes(0)) throw new Error('Бінарний ресурс не можна читати як текст.');
    return redactSecrets(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  }

  resolveSafeScriptPath(skillId: string, scriptRelPath: string): { skill: SkillRecord; fullPath: string; relPath: string } {
    const skill = this.store.item('skills', skillId);
    if (!skill.enabled || skill.mode === 'disabled') {
      throw new Error(`Навичка «${skill.name}» вимкнена.`);
    }
    if (skill.trust === 'untrusted') {
      throw new Error(`Навичка «${skill.name}» ще не перевірена користувачем (untrusted). Виконання скриптів заблоковано.`);
    }
    const cleanRel = validateZipEntryPath(scriptRelPath);
    if (!cleanRel.startsWith('scripts/')) {
      throw new Error('Дозволено запускати лише файли з каталогу scripts/.');
    }
    const ext = cleanRel.toLowerCase().split('.').at(-1) ?? '';
    if (!['js', 'mjs', 'cjs'].includes(ext)) {
      throw new Error(`Скрипт «${cleanRel}» має непідтримуване розширення (.${ext}). Дозволено лише .js, .mjs, .cjs.`);
    }
    const dir = this.skillDirectory(skill.slug);
    const full = resolve(dir, cleanRel);
    if (!isInsideRoot(dir, full)) throw new Error('Вихід за межі директорії навички заборонено.');
    const stat = lstatSync(full, { throwIfNoEntry: false });
    if (!stat || !stat.isFile() || stat.isSymbolicLink()) {
      throw new Error('Скрипт не знайдено або є символічним посиланням.');
    }
    assertSafeRealPath(dir, full);
    if (skill.compatibility.securityFlags.some(flag => flag.startsWith(cleanRel + ':'))) {
      throw new Error('Скрипт позначено сканером безпеки як потенційно небезпечний і заблоковано.');
    }
    return { skill, fullPath: full, relPath: cleanRel };
  }

  private installFromFiles(
    files: Array<{ relPath: string; buffer: Buffer }>,
    suggestedSlug: string,
    origin: SkillOrigin,
    sourcePath: string | undefined,
    trust: SkillTrust,
    scope: SkillScope,
  ): SkillDetail {
    const skillMdFile = files.find(f => f.relPath === 'SKILL.md');
    if (!skillMdFile) {
      throw new Error('У наборі файлів навички відсутній обов’язковий файл SKILL.md.');
    }
    const markdown = new TextDecoder('utf-8', { fatal: true }).decode(skillMdFile.buffer);
    const preliminary = parseSkillDocument(markdown, normalizeSkillSlug(suggestedSlug));
    const slug = this.ensureUniqueSlug(preliminary.frontmatter.name || suggestedSlug);
    const parsed = parseSkillDocument(markdown, slug);
    const { resources, scriptContents } = buildResourcesAndScriptContents(files);
    const compatibility = validateSkill(parsed, parsed.frontmatter.name || slug, resources, scriptContents);
    if (!compatibility.compatible && compatibility.errors.length > 0) {
      throw new Error('Помилка специфікації Agent Skills: ' + compatibility.errors.join(' '));
    }

    const dir = this.skillDirectory(slug);
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const file of files) {
      const target = resolve(dir, file.relPath);
      if (!isInsideRoot(dir, target)) throw new Error('Неприпустимий шлях файлу навички.');
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, file.buffer);
    }

    const now = new Date().toISOString();
    const quick = extractFrontmatterQuickInfo(parsed.frontmatter);
    const record: SkillRecord = {
      id: randomUUID(),
      slug,
      name: parsed.frontmatter.name || slug,
      description: parsed.frontmatter.description,
      category: quick.category,
      tags: quick.tags,
      origin,
      sourcePath,
      scope,
      workspaceIds: [],
      mode: 'auto',
      trust,
      enabled: true,
      version: 1,
      frontmatter: parsed.frontmatter,
      compatibility,
      resources,
      usage: {
        activations: 0,
        manualActivations: 0,
        autoActivations: 0,
        completedRuns: 0,
        failedRuns: 0,
        totalTokensLoaded: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.store.put('skills', record);
    this.store.put('skillRevisions', {
      id: randomUUID(),
      skillId: record.id,
      version: 1,
      markdown,
      reason: origin === 'builtin' ? 'Початкова вбудована версія' : `Імпорт (${origin})`,
      createdAt: now,
    });
    this.store.log('skill.installed', { id: record.id, slug: record.slug, origin, trust, compatibility: compatibility.status });
    return { skill: record, markdown, body: parsed.body };
  }

  create(input: {
    name: string;
    description: string;
    category?: string;
    body: string;
    scope?: SkillScope;
    workspaceIds?: string[];
    compatibility?: string;
    license?: string;
    allowedTools?: string[];
    origin?: SkillOrigin;
    trust?: SkillTrust;
  }): SkillDetail {
    const slug = this.ensureUniqueSlug(input.name);
    const markdown = serializeSkillDocument(
      {
        name: slug,
        description: input.description.trim(),
        license: input.license?.trim() || undefined,
        compatibility: input.compatibility?.trim() || undefined,
        metadata: {
          category: input.category?.trim() || 'Користувацькі',
          origin: input.origin ?? 'local',
          version: '1',
        },
        allowedTools: input.allowedTools ?? [],
      },
      input.body,
    );
    const detail = this.installFromFiles(
      [{ relPath: 'SKILL.md', buffer: Buffer.from(markdown, 'utf8') }],
      slug,
      input.origin ?? 'local',
      undefined,
      input.trust ?? 'verified',
      input.scope ?? 'global',
    );
    if (input.workspaceIds?.length) {
      this.updateSettings({ id: detail.skill.id, workspaceIds: input.workspaceIds });
    }
    return this.detail(detail.skill.id);
  }

  installFromMarkdown(
    markdown: string,
    origin: SkillOrigin,
    trust: SkillTrust,
    scope: SkillScope = 'global',
  ): SkillDetail {
    const preliminary = parseSkillDocument(markdown, 'skill');
    const slug = this.ensureUniqueSlug(preliminary.frontmatter.name || 'skill');
    return this.installFromFiles(
      [{ relPath: 'SKILL.md', buffer: Buffer.from(markdown, 'utf8') }],
      slug,
      origin,
      undefined,
      trust,
      scope,
    );
  }

  saveMarkdown(id: string, markdown: string, reason = 'Ручне редагування'): SkillDetail {
    const existing = this.store.item('skills', id);
    const parsed = parseSkillDocument(markdown, existing.slug);
    const dir = this.skillDirectory(existing.slug);
    const files = collectSafeFolderFiles(dir).filter(f => f.relPath !== 'SKILL.md');
    const { resources, scriptContents } = buildResourcesAndScriptContents(files);
    const compatibility = validateSkill(parsed, existing.slug, resources, scriptContents);
    if (!compatibility.compatible) {
      throw new Error('Неможливо зберегти SKILL.md: ' + compatibility.errors.join(' '));
    }

    const skillFile = join(dir, 'SKILL.md');
    assertSafeRealPath(dir, skillFile);
    writeFileSync(skillFile, markdown, 'utf8');

    const now = new Date().toISOString();
    const quick = extractFrontmatterQuickInfo(parsed.frontmatter);
    const nextVersion = existing.version + 1;
    const updated: SkillRecord = {
      ...existing,
      name: parsed.frontmatter.name || existing.slug,
      description: parsed.frontmatter.description,
      category: quick.category,
      tags: quick.tags,
      version: nextVersion,
      frontmatter: parsed.frontmatter,
      compatibility,
      resources,
      updatedAt: now,
    };

    this.store.put('skills', updated);
    this.store.put('skillRevisions', {
      id: randomUUID(),
      skillId: existing.id,
      version: nextVersion,
      markdown,
      reason,
      createdAt: now,
    });
    this.store.log('skill.updated', { id: updated.id, slug: updated.slug, version: nextVersion });
    return { skill: updated, markdown, body: parsed.body };
  }

  updateSettings(input: {
    id: string;
    enabled?: boolean;
    mode?: SkillActivationMode;
    scope?: SkillScope;
    workspaceIds?: string[];
    trust?: SkillTrust;
    category?: string;
  }): SkillRecord {
    const existing = this.store.item('skills', input.id);
    const updated: SkillRecord = {
      ...existing,
      enabled: input.enabled ?? existing.enabled,
      mode: input.mode ?? existing.mode,
      scope: input.scope ?? existing.scope,
      workspaceIds: input.workspaceIds ?? existing.workspaceIds,
      trust: input.trust ?? existing.trust,
      category: input.category ?? existing.category,
      updatedAt: new Date().toISOString(),
    };
    this.store.put('skills', updated);
    this.store.log('skill.settings', {
      id: updated.id,
      enabled: updated.enabled,
      mode: updated.mode,
      scope: updated.scope,
      trust: updated.trust,
    });
    return updated;
  }

  delete(id: string) {
    const existing = this.store.item('skills', id);
    const dir = this.skillDirectory(existing.slug);
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
    this.store.remove('skills', id);
    for (const rev of this.revisions(id)) {
      this.store.remove('skillRevisions', rev.id);
    }
    this.store.log('skill.deleted', { id: existing.id, slug: existing.slug });
  }

  revisions(skillId: string): SkillRevision[] {
    return this.store
      .list('skillRevisions')
      .filter(r => r.skillId === skillId)
      .sort((a, b) => b.version - a.version);
  }

  restoreRevision(skillId: string, revisionId: string): SkillDetail {
    const revision = this.store.item('skillRevisions', revisionId);
    if (revision.skillId !== skillId) throw new Error('Ревізія не належить цій навичці.');
    return this.saveMarkdown(skillId, revision.markdown, `Відновлено до версії v${revision.version}`);
  }

  discoverLocal(customDirs: string[] = []): DiscoveredLocalSkill[] {
    const sources: Array<{ dir: string; source: 'codex' | 'agents' | 'custom' }> = [
      ...defaultCodexSkillDirectories(),
      ...customDirs.filter(Boolean).map(dir => ({ dir, source: 'custom' as const })),
    ];
    const importedSources = new Set(this.list().map(s => (s.sourcePath ?? '').toLowerCase()).filter(Boolean));
    const discovered: DiscoveredLocalSkill[] = [];
    const seenDirs = new Set<string>();

    for (const src of sources) {
      let realBase: string;
      try {
        const stat = lstatSync(src.dir, { throwIfNoEntry: false });
        if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) continue;
        realBase = realpathSync.native(src.dir);
      } catch {
        continue;
      }
      const children = readdirSync(realBase, { withFileTypes: true });
      for (const child of children) {
        if (!child.isDirectory()) continue;
        if (child.name.startsWith('.') && src.source !== 'codex') continue;
        const skillFolder = join(realBase, child.name);
        if (seenDirs.has(skillFolder.toLowerCase())) continue;
        seenDirs.add(skillFolder.toLowerCase());
        const skillFile = join(skillFolder, 'SKILL.md');
        if (!existsSync(skillFile)) continue;
        try {
          const files = collectSafeFolderFiles(skillFolder);
          const md = files.find(f => f.relPath === 'SKILL.md');
          if (!md) continue;
          const slug = normalizeSkillSlug(child.name) || 'imported-skill';
          const parsed = parseSkillDocument(md.buffer.toString('utf8'), slug);
          const { resources, scriptContents } = buildResourcesAndScriptContents(files);
          const compatibility = validateSkill(parsed, slug, resources, scriptContents);
          discovered.push({
            slug,
            name: parsed.frontmatter.name || child.name,
            description: parsed.frontmatter.description || 'Без опису',
            source: src.source,
            directory: skillFolder,
            alreadyImported: importedSources.has(skillFolder.toLowerCase()),
            compatibility,
          });
        } catch {
          continue;
        }
      }
    }
    return discovered.sort((a, b) => a.name.localeCompare(b.name));
  }

  importFolder(folderPath: string, origin: SkillOrigin = 'folder'): SkillDetail {
    const resolved = realpathSync.native(folderPath);
    if (dirname(resolved) === resolved || resolved.startsWith('\\\\')) {
      throw new Error('Оберіть конкретну папку навички з SKILL.md.');
    }
    const files = collectSafeFolderFiles(resolved);
    if (!files.some(f => f.relPath === 'SKILL.md')) {
      throw new Error('У вибраній папці відсутній файл SKILL.md.');
    }
    const suggestedSlug = normalizeSkillSlug(basename(resolved)) || 'imported-skill';
    return this.installFromFiles(files, suggestedSlug, origin, resolved, 'untrusted', 'global');
  }

  importZipBuffer(buffer: Buffer, filename = 'skill.zip'): SkillDetail {
    const entries = readSafeZip(buffer);
    if (!entries.length) throw new Error('ZIP-архів порожній.');

    let skillMdEntry = entries.find(e => e.path === 'SKILL.md');
    let stripPrefix = '';
    if (!skillMdEntry) {
      const topDirs = new Set(entries.map(e => e.path.split('/')[0]));
      if (topDirs.size === 1) {
        const prefix = [...topDirs][0] + '/';
        const candidate = entries.find(e => e.path === prefix + 'SKILL.md');
        if (candidate) {
          skillMdEntry = candidate;
          stripPrefix = prefix;
        }
      }
    }
    if (!skillMdEntry) {
      throw new Error('ZIP-архів повинен містити SKILL.md у корені або у єдиній вкладеній директорії навички.');
    }

    const files = entries
      .map(entry => ({
        relPath: stripPrefix && entry.path.startsWith(stripPrefix) ? entry.path.slice(stripPrefix.length) : entry.path,
        buffer: entry.data,
      }))
      .filter(f => f.relPath.length > 0);

    const baseName = stripPrefix ? stripPrefix.slice(0, -1) : filename.replace(/\.zip$/iu, '');
    const suggestedSlug = normalizeSkillSlug(baseName) || 'zip-skill';
    return this.installFromFiles(files, suggestedSlug, 'zip', undefined, 'untrusted', 'global');
  }

  exportZipBuffer(skillId: string): { filename: string; buffer: Buffer } {
    const skill = this.store.item('skills', skillId);
    const dir = this.skillDirectory(skill.slug);
    const files = collectSafeFolderFiles(dir);
    const zipEntries = files.map(f => ({
      path: skill.slug + '/' + f.relPath,
      data: f.buffer,
    }));
    return {
      filename: `${skill.slug}.zip`,
      buffer: createZip(zipEntries),
    };
  }

  recordActivation(skillId: string, manual: boolean, estimatedTokens: number) {
    try {
      const skill = this.store.item('skills', skillId);
      const usage = {
        ...skill.usage,
        activations: skill.usage.activations + 1,
        manualActivations: skill.usage.manualActivations + (manual ? 1 : 0),
        autoActivations: skill.usage.autoActivations + (manual ? 0 : 1),
        totalTokensLoaded: skill.usage.totalTokensLoaded + Math.max(0, estimatedTokens),
        lastUsedAt: new Date().toISOString(),
      };
      this.store.put('skills', { ...skill, usage });
    } catch {
      return;
    }
  }

  recordRunOutcome(skillIds: string[], completed: boolean) {
    for (const id of new Set(skillIds)) {
      try {
        const skill = this.store.item('skills', id);
        const usage = {
          ...skill.usage,
          completedRuns: skill.usage.completedRuns + (completed ? 1 : 0),
          failedRuns: skill.usage.failedRuns + (completed ? 0 : 1),
        };
        this.store.put('skills', { ...skill, usage });
      } catch {
        continue;
      }
    }
  }
}
