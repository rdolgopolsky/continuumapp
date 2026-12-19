import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { permissionsForMode } from '../contracts';
import type { EditorFile, EditorSave, Entry, Mode, Revision, Workspace, WorkspacePermissionKey } from '../contracts';
import type { Store } from './database';

const safeDotfiles = /^(?:\.gitignore|\.gitattributes|\.editorconfig|\.nvmrc|\.npmignore|\.browserslistrc|\.(?:prettier|eslint|stylelint)rc(?:\.(?:json|js|cjs|mjs|yml|yaml))?)$/iu;
const blocked = /^(?:node_modules|dist|coverage|appdata|windows|program files(?: \(x86\))?|programdata|system volume information|credentials?|secrets?|id_(?:rsa|ed25519|ecdsa|dsa))(?:$|\.)|\.(?:pem|key|pfx|p12|kdbx|sqlite(?:3)?|db)$/iu;
const softLimit = 1024 * 1024;
const maxDirectoryEntries = 500;
const maxDeleteRevisions = 50;

export function redactSecrets(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gu, '[ПРИХОВАНИЙ_КЛЮЧ]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._\-+/=]{12,}/giu, '$1[ПРИХОВАНИЙ_ТОКЕН]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[po]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/gu, '[ПРИХОВАНИЙ_ТОКЕН]')
    .replace(/((?:password|passwd|secret|token|api_key|apikey|access_key|private_key|client_secret|auth_token)\s*[:=]\s*["']?)([^\s"'`,;}\]]{4,})/giu, '$1[ПРИХОВАНО]');
}

export function isBlockedSegment(segment: string): boolean {
  if (segment.startsWith('.')) return !safeDotfiles.test(segment);
  return blocked.test(segment);
}

export function hasPermission(space: Workspace, perm: WorkspacePermissionKey): boolean {
  const perms = space.permissions ?? permissionsForMode(space.mode, Boolean(space.directory));
  if (!space.directory && (perm === 'mkdir' || perm === 'move' || perm === 'delete' || perm === 'terminal' || perm === 'git' || perm === 'install' || perm === 'devServer' || perm === 'testBuild')) {
    return false;
  }
  return Boolean(perms[perm]);
}

function allowsMode(space: Workspace, needed: Mode): boolean {
  if (needed === 'chat') return true;
  if (needed === 'read') return hasPermission(space, 'read');
  if (needed === 'write') return hasPermission(space, 'edit') || hasPermission(space, 'create');
  if (needed === 'execute') {
    return hasPermission(space, 'terminal') || hasPermission(space, 'git') || hasPermission(space, 'testBuild') || hasPermission(space, 'install') || hasPermission(space, 'devServer');
  }
  return hasPermission(space, 'delete') || hasPermission(space, 'move') || space.mode === 'full';
}

function inside(root: string, path: string) {
  const rest = relative(root, path);
  return rest !== '..' && !rest.startsWith('..' + sep) && !isAbsolute(rest);
}

export class WorkspacePathError extends Error {
  constructor(readonly code: 'outside_workspace' | 'invalid_path' | 'redirected_path' | 'path_missing', message: string) {
    super(message);
  }

  readonly suggestedAction = 'Використай шлях від кореня активного простору. Передай "." у workspace_list, щоб побачити доступні файли. Продовжуй роботу в цьому просторі.';
}

export function workspaceRelativePath(space: Workspace, name: string) {
  let clean = name.replaceAll('\\', '/').trim();
  if (clean.split('/').includes('..') || clean.startsWith('//') || /^[a-z]:(?!\/)/iu.test(clean)) {
    throw new WorkspacePathError('invalid_path', 'Шлях заборонено.');
  }
  if (isAbsolute(clean)) {
    const root = space.root.replaceAll('\\', '/').replace(/\/$/u, '');
    const drive = /^[a-z]:\//iu.test(clean);
    if (drive !== /^[a-z]:\//iu.test(root) || (process.platform === 'win32' && !drive)) {
      throw new WorkspacePathError('outside_workspace', 'Шлях за межами дозволеного простору.');
    }
    const rawParts = clean.slice(drive ? 3 : 1).split('/').filter(Boolean);
    if (rawParts.some(part => part === '.' || /[<>:"|?*\u0000-\u001F]|[ .]$/u.test(part))) {
      throw new WorkspacePathError('invalid_path', 'Шлях заборонено.');
    }
    if (!inside(space.root, clean)) throw new WorkspacePathError('outside_workspace', 'Шлях за межами дозволеного простору.');
    clean = relative(space.root, clean).replaceAll('\\', '/');
  } else {
    clean = clean.split('/').filter(part => part && part !== '.').join('/');
  }
  validateRelative(clean);
  return clean;
}

function validateRelative(name: string) {
  if (name && (isAbsolute(name) || name.split(/[\\/]/u).some(part => !part || part === '.' || part === '..' || /[<>:"|?*\u0000-\u001F]|[ .]$/u.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(part) || isBlockedSegment(part)))) {
    throw new WorkspacePathError('invalid_path', 'Шлях заборонено.');
  }
}

function assertRoot(space: Workspace) {
  let canonical: string;
  try { canonical = realpathSync.native(space.root); } catch {
    throw new WorkspacePathError('path_missing', 'Корінь робочого простору недоступний.');
  }
  if (relative(normalize(space.root), canonical)) {
    throw new WorkspacePathError('redirected_path', 'Корінь робочого простору перенаправлено.');
  }
}

export function pickWorkspace(path: string): Workspace {
  const root = realpathSync.native(path);
  if (root.startsWith('\\\\') || dirname(root) === root || root.slice(3).split(sep).some(segment => isBlockedSegment(segment))) {
    throw new Error('Оберіть звичайну папку проєкту або файл.');
  }
  return { id: randomUUID(), root, name: basename(root), mode: 'read', directory: Number(lstatSync(root).isDirectory()), background: 0 };
}

function resolveInside(space: Workspace, name: string, allowMissing = false) {
  const normalized = workspaceRelativePath(space, name);
  validateRelative(normalized);
  if (!space.directory && normalized) throw new Error('Дозволено доступ лише до вибраного файлу.');
  const target = resolve(space.root, normalized);
  if (!inside(space.root, target)) throw new WorkspacePathError('outside_workspace', 'Шлях за межами дозволеного простору.');
  assertRoot(space);
  let cursor = space.root;
  const parts = relative(space.root, target).split(sep).filter(Boolean);
  for (const [index, part] of parts.entries()) {
    cursor = join(cursor, part);
    const stat = lstatSync(cursor, { throwIfNoEntry: false });
    if (!stat && allowMissing && index === parts.length - 1) break;
    if (!stat) throw new WorkspacePathError('path_missing', 'Шлях не існує в активному просторі.');
    if (stat.isSymbolicLink()) throw new WorkspacePathError('redirected_path', 'Перенаправлення шляху заборонено.');
    const canonical = realpathSync.native(cursor);
    if (!inside(space.root, canonical)) throw new WorkspacePathError('outside_workspace', 'Шлях за межами дозволеного простору.');
    validateRelative(relative(space.root, canonical));
  }
  return target;
}

export function projectPath(space: Workspace, name: string, mode: Mode, allowMissing = false) {
  if (!allowsMode(space, mode)) throw new Error('Робочий простір не має потрібного дозволу.');
  return resolveInside(space, name, allowMissing);
}

export function projectPathFor(space: Workspace, name: string, perm: WorkspacePermissionKey, allowMissing = false) {
  if (!hasPermission(space, perm)) throw new Error('Робочий простір не має потрібного дозволу: ' + perm);
  return resolveInside(space, name, allowMissing);
}

export class EditorDraftConflict extends Error {
  constructor() { super('Файл має незбережені правки користувача. Дочекайтеся збереження або закриття вкладки та перечитайте файл.'); }
}

export function assertNoEditorDraft(store: Store, space: Workspace, name: string, childPaths = false) {
  const path = resolve(space.root, workspaceRelativePath(space, name));
  if (store.hasEditorDraft(path, childPaths)) throw new EditorDraftConflict();
}

function ensureDirectoryWithPermission(space: Workspace, name: string) {
  if (!hasPermission(space, 'mkdir')) throw new Error('Робочий простір не має дозволу на створення папок.');
  if (!space.directory) throw new Error('Для створення папок потрібен робочий простір папки.');
  const normalized = workspaceRelativePath(space, name);
  validateRelative(normalized);
  assertRoot(space);
  const target = resolve(space.root, normalized);
  if (!inside(space.root, target)) throw new WorkspacePathError('outside_workspace', 'Шлях за межами дозволеного простору.');
  let cursor = space.root;
  const parts = relative(space.root, target).split(sep).filter(Boolean);
  for (const part of parts) {
    cursor = join(cursor, part);
    let stat = lstatSync(cursor, { throwIfNoEntry: false });
    if (!stat) {
      mkdirSync(cursor);
      stat = lstatSync(cursor, { throwIfNoEntry: false });
    }
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new WorkspacePathError(!stat ? 'path_missing' : 'redirected_path', 'Недоступний шлях або перенаправлення.');
    }
    const canonical = realpathSync.native(cursor);
    if (!inside(space.root, canonical)) throw new WorkspacePathError('outside_workspace', 'Шлях за межами дозволеного простору.');
    validateRelative(relative(space.root, canonical));
  }
  return target;
}

export function readText(path: string, limit = softLimit) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > limit) throw new Error('Потрібен текстовий файл до ' + Math.round(limit / 1024) + ' КіБ.');
  const buffer = readFileSync(path);
  if (buffer.includes(0)) throw new Error('Бінарний файл.');
  return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
}

export function fileHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const imageMimes: Record<string, string> = {'.png':'png', '.jpeg':'jpeg', '.jpg':'jpeg', '.webp':'webp', '.gif':'gif'};

function decodeEditorText(bytes: Buffer): string {
  if (bytes.includes(0)) throw new Error('Бінарний файл або непідтримуване кодування.');
  return new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes);
}

function editorHash(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function openEditorFile(space: Workspace, name: string): EditorFile {
  const path = projectPathFor(space, name, 'read');
  const stat = lstatSync(path);
  if (!stat.isFile()) return {kind:'unsupported', reason:'Виберіть звичайний файл.'};
  const mime = imageMimes[extname(path).toLowerCase()];
  if (mime) {
    if (stat.size > softLimit * 4) return {kind:'unsupported', reason:'Зображення перевищує 4 МіБ.'};
    return {kind:'image', src:`data:image/${mime};base64,${readFileSync(path).toString('base64')}`};
  }
  if (stat.size > softLimit) return {kind:'unsupported', reason:'Текстовий файл перевищує 1 МіБ.'};
  const bytes = readFileSync(path);
  try {
    return {kind:'text', text:decodeEditorText(bytes), hash:editorHash(bytes), readOnly:!hasPermission(space, 'edit')};
  } catch {
    return {kind:'unsupported', reason:'Бінарний файл або непідтримуване кодування. Редактор підтримує UTF-8.'};
  }
}

export function saveEditorFile(store: Store, space: Workspace, name: string, text: string, expectedHash: string): EditorSave {
  const normalized = workspaceRelativePath(space, name);
  if (text.includes('\0') || Buffer.byteLength(text) > softLimit) throw new Error('Потрібен текст UTF-8 розміром до 1 МіБ.');
  const allowed = projectPathFor(space, normalized, 'edit', true);
  const stat = lstatSync(allowed, {throwIfNoEntry:false});
  if (!stat?.isFile() || stat.size > softLimit) return {status:'conflict'};
  const bytes = readFileSync(allowed);
  if (editorHash(bytes) !== expectedHash) return {status:'conflict'};
  const previous = decodeEditorText(bytes);
  if (previous === text) return {status:'unchanged', hash:expectedHash};
  const temp = join(dirname(allowed), '.continuum-' + randomUUID());
  writeFileSync(temp, text, {encoding:'utf8', flag:'wx', mode:stat.mode});
  try {
    const current = projectPathFor(space, normalized, 'edit', true);
    const latest = lstatSync(current, {throwIfNoEntry:false});
    if (!latest?.isFile() || latest.size > softLimit || editorHash(readFileSync(current)) !== expectedHash) return {status:'conflict'};
    renameSync(temp, current);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
  const revision = store.put('revisions', {id:randomUUID(), path:space.id + ':' + normalized, created:Date.now(), before:previous, after:text});
  store.log('file.write', {workspace:space.id, path:normalized, revision:revision.id, source:'editor'});
  return {status:'saved', hash:fileHash(text)};
}

function splitLines(text: string | null): string[] {
  if (text === null || text === '') return [];
  return text.replaceAll('\r\n', '\n').split('\n');
}

export function computeLineDiff(before: string | null, after: string | null): { added: number; removed: number; unified: string } {
  const a = splitLines(before);
  const b = splitLines(after);
  if (a.length === 0 && b.length === 0) return { added: 0, removed: 0, unified: '' };
  if (a.length * b.length > 360000) {
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
    const removedLines = a.slice(prefix, a.length - suffix);
    const addedLines = b.slice(prefix, b.length - suffix);
    const lines = [
      ...removedLines.slice(0, 60).map(line => '- ' + line),
      ...addedLines.slice(0, 60).map(line => '+ ' + line),
    ];
    return { added: addedLines.length, removed: removedLines.length, unified: lines.join('\n') };
  }
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = new Int32Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i * cols + j] = a[i] === b[j]
        ? dp[(i + 1) * cols + (j + 1)] + 1
        : Math.max(dp[(i + 1) * cols + j], dp[i * cols + (j + 1)]);
    }
  }
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  const hunks: string[] = [];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < b.length && (i === a.length || dp[i * cols + (j + 1)] >= dp[(i + 1) * cols + j])) {
      added++;
      if (hunks.length < 120) hunks.push('+ ' + (j + 1) + ': ' + b[j]);
      j++;
    } else {
      removed++;
      if (hunks.length < 120) hunks.push('- ' + (i + 1) + ': ' + a[i]);
      i++;
    }
  }
  return { added, removed, unified: hunks.join('\n') };
}

export function readRange(path: string, startLine: number, endLine: number, limit = softLimit) {
  const full = readText(path, limit);
  const lines = full.replaceAll('\r\n', '\n').split('\n');
  const totalLines = lines.length;
  const from = Math.max(1, Math.min(totalLines, Math.floor(startLine)));
  const to = Math.max(from, Math.min(totalLines, Math.min(from + 399, Math.floor(endLine))));
  const numbered = lines.slice(from - 1, to).map((line, index) => String(from + index).padStart(4, ' ') + ' | ' + line).join('\n');
  const start = full.split('\n', from - 1).reduce((offset, line) => offset + line.length + 1, 0);
  const raw = full.slice(start).split('\n', to - from + 1).join('\n');
  const fragment = to < totalLines ? raw + '\n' : raw;
  return { startLine: from, endLine: to, totalLines, hash: fileHash(full), content: numbered, fragment, start, total: full.length };
}

function entries(space: Workspace, name: string) {
  if (!space.directory) return [{ path: '', name: space.name, directory: false }];
  const directory = projectPath(space, name, 'read');
  const candidates = readdirSync(directory, { withFileTypes: true }).filter(entry => !isBlockedSegment(entry.name) && (entry.isDirectory() || entry.isFile())).slice(0, 500);
  const normalized = workspaceRelativePath(space, name);
  const results = candidates.map(entry => ({ name: entry.name, path: normalized ? normalized + '/' + entry.name : entry.name, directory: entry.isDirectory() }));
  if (existsSync(join(space.root, '.git'))) {
    try {
      const ignored = execFileSync('git', ['-c', 'core.hooksPath=NUL', 'check-ignore', '--stdin', '-z'], { cwd: space.root, input: results.map(entry => entry.path).join('\0') + '\0', timeout: 2000, stdio: ['pipe', 'pipe', 'ignore'] }).toString().split('\0');
      return results.filter(entry => !ignored.includes(entry.path));
    } catch { return results; }
  }
  return results;
}

export function tree(space: Workspace, name: string) {
  const normalized = workspaceRelativePath(space, name);
  projectPath(space, normalized, 'read');
  return entries(space, normalized).sort((first, second) => Number(second.directory) - Number(first.directory) || first.name.localeCompare(second.name));
}

export function search(space: Workspace, query: string): Entry[] {
  if (!hasPermission(space, 'search')) throw new Error('Робочий простір не має дозволу на пошук.');
  const matches: Entry[] = [];
  const queue = tree(space, '');
  const needle = query.toLocaleLowerCase();
  for (let index = 0; index < 700 && index < queue.length && matches.length < 50; index++) {
    const entry = queue[index];
    if (entry.name.toLocaleLowerCase().includes(needle)) matches.push(entry);
    try {
      if (entry.directory) queue.push(...entries(space, entry.path));
      else if (!matches.includes(entry) && readText(projectPath(space, entry.path, 'read'), 128 * 1024).toLocaleLowerCase().includes(needle)) matches.push(entry);
    } catch { continue; }
  }
  return matches;
}

export function searchWithLines(space: Workspace, query: string): Array<{ path: string; line: number | null; preview: string }> {
  if (!hasPermission(space, 'search')) throw new Error('Робочий простір не має дозволу на пошук.');
  const matches: Array<{ path: string; line: number | null; preview: string }> = [];
  const queue = tree(space, '');
  const needle = query.toLocaleLowerCase();
  for (let index = 0; index < 700 && index < queue.length && matches.length < 40; index++) {
    const entry = queue[index];
    if (entry.name.toLocaleLowerCase().includes(needle)) {
      matches.push({ path: entry.path, line: null, preview: entry.directory ? 'Папка' : 'Назва файлу' });
    }
    try {
      if (entry.directory) {
        queue.push(...entries(space, entry.path));
      } else {
        const text = readText(projectPath(space, entry.path, 'read'), 128 * 1024);
        const lines = text.replaceAll('\r\n', '\n').split('\n');
        for (let lineIdx = 0; lineIdx < lines.length && matches.length < 40; lineIdx++) {
          if (lines[lineIdx].toLocaleLowerCase().includes(needle)) {
            matches.push({ path: entry.path, line: lineIdx + 1, preview: redactSecrets(lines[lineIdx].trim()).slice(0, 180) });
          }
        }
      }
    } catch { continue; }
  }
  return matches;
}

function replace(path: string, text: string, verify?:()=>void) {
  const temp = join(dirname(path), '.continuum-' + randomUUID());
  writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx' });
  try { verify?.(); renameSync(temp, path); } finally { if (existsSync(temp)) unlinkSync(temp); }
}

function parentRelative(normalized: string) {
  const index = normalized.lastIndexOf('/');
  return index > 0 ? normalized.slice(0, index) : '';
}

export function createFile(store: Store, space: Workspace, name: string, text: string, atomic=false): { revision: Revision; added: number; removed: number; hash: string } {
  const normalized = workspaceRelativePath(space, name);
  if (!normalized && space.directory) throw new Error('Вкажіть ім’я файлу.');
  validateRelative(normalized);
  if (!hasPermission(space, 'create')) throw new Error('Робочий простір не має дозволу на створення файлів.');
  const parent = parentRelative(normalized);
  if (parent && space.directory) {
    const parentAbs = resolve(space.root, parent);
    if (!existsSync(parentAbs)) ensureDirectoryWithPermission(space, parent);
  }
  const path = projectPathFor(space, normalized, 'create', true);
  if (existsSync(path)) throw new Error('Файл уже існує: ' + normalized + '. Використайте точкове редагування або запис.');
  const revision: Revision = { id: randomUUID(), path: space.id + ':' + normalized, created: Date.now(), before: null, after: text };
  if(atomic){
    const temp=join(dirname(path),'.continuum-'+randomUUID()+'.tmp');
    writeFileSync(temp,text,{encoding:'utf8',flag:'wx',mode:0o600});
    try{
      if(fileHash(readFileSync(temp,'utf8'))!==fileHash(text)) throw new Error('Не вдалося перевірити цілісність чернетки.');
      linkSync(temp,path);
    }finally{
      unlinkSync(temp);
    }
  }else writeFileSync(path, text, {encoding:'utf8',flag:'wx'});
  store.put('revisions', revision);
  store.log('file.write', { workspace: space.id, path: normalized, revision: revision.id, kind: 'create' });
  const stats = computeLineDiff(null, text);
  return { revision, added: stats.added, removed: stats.removed, hash: fileHash(text) };
}

export function save(store: Store, space: Workspace, name: string, text: string, expectedHash?: string): Revision {
  const normalized = workspaceRelativePath(space, name);
  if (!normalized && space.directory) throw new Error('Вкажіть ім’я файлу.');
  validateRelative(normalized);
  const parent = parentRelative(normalized);
  if (parent && space.directory) {
    const parentAbs = resolve(space.root, parent);
    if (!existsSync(parentAbs) && hasPermission(space, 'mkdir')) ensureDirectoryWithPermission(space, parent);
  }
  const targetCandidate = resolveInside(space, normalized, true);
  const alreadyExists = existsSync(targetCandidate);
  const path = projectPathFor(space, normalized, alreadyExists ? 'edit' : (hasPermission(space, 'create') ? 'create' : 'edit'), true);
  const previous = alreadyExists ? readText(path) : null;
  if (expectedHash && (previous === null || fileHash(previous) !== expectedHash)) {
    throw new Error('Файл ' + normalized + ' був змінений після останнього читання. Перечитайте файл перед записом.');
  }
  const revision: Revision = { id: randomUUID(), path: space.id + ':' + normalized, created: Date.now(), before: previous, after: text };
  replace(path, text,expectedHash?()=>{
    if(projectPathFor(space,normalized,'edit')!==path || fileHash(readText(path))!==expectedHash)
      throw new Error('Файл змінився перед заміною.');
  }:undefined);
  store.put('revisions', revision);
  store.log('file.write', { workspace: space.id, path: normalized, revision: revision.id });
  return revision;
}

export function applyPatch(
  store: Store,
  space: Workspace,
  name: string,
  edits: Array<{ target: string; replacement: string }>,
  expectedHash?: string,
): { revision: Revision; added: number; removed: number; hash: string; diff: string } {
  const normalized = workspaceRelativePath(space, name);
  if (!normalized && space.directory) throw new Error('Вкажіть ім’я файлу.');
  if (!edits.length) throw new Error('Передайте принаймні одну зміну для patch.');
  const path = projectPathFor(space, normalized, 'edit');
  const previous = readText(path);
  if (expectedHash && fileHash(previous) !== expectedHash) {
    throw new Error('Файл ' + normalized + ' був змінений паралельно. Перечитайте його перед застосуванням patch.');
  }
  let next = previous;
  for (const [index, edit] of edits.entries()) {
    if (!edit.target) throw new Error('Порожній фрагмент пошуку у зміні #' + (index + 1));
    const first = next.indexOf(edit.target);
    if (first < 0) throw new Error('Фрагмент зміни #' + (index + 1) + ' не знайдено у ' + normalized + '.');
    const second = next.indexOf(edit.target, first + edit.target.length);
    if (second >= 0) throw new Error('Фрагмент зміни #' + (index + 1) + ' знайдено кілька разів у ' + normalized + '. Уточніть контекст.');
    next = next.slice(0, first) + edit.replacement + next.slice(first + edit.target.length);
  }
  if (next === previous) throw new Error('Patch не змінив вміст файлу ' + normalized + '.');
  const revision: Revision = { id: randomUUID(), path: space.id + ':' + normalized, created: Date.now(), before: previous, after: next };
  store.put('revisions', revision);
  replace(path, next);
  store.log('file.write', { workspace: space.id, path: normalized, revision: revision.id, kind: 'patch' });
  const stats = computeLineDiff(previous, next);
  return { revision, added: stats.added, removed: stats.removed, hash: fileHash(next), diff: stats.unified };
}

export function fileDiff(store: Store, space: Workspace, name: string): { path: string; added: number; removed: number; diff: string; hasRevision: boolean } {
  const normalized = workspaceRelativePath(space, name);
  const path = projectPathFor(space, normalized, 'read');
  const current = readText(path);
  const key = space.id + ':' + normalized;
  const latest = store.list('revisions').find(item => item.path === key);
  if (!latest) return { path: normalized, added: 0, removed: 0, diff: '', hasRevision: false };
  const stats = computeLineDiff(latest.before, current);
  return { path: normalized, added: stats.added, removed: stats.removed, diff: stats.unified, hasRevision: true };
}

function collectDirectory(space: Workspace, directory: string, relBase: string) {
  const files: { abs: string; rel: string }[] = [];
  const dirs: string[] = [];
  let total = 0;
  function walk(current: string, relCurrent: string) {
    const items = readdirSync(current);
    for (const item of items) {
      total++;
      if (total > maxDirectoryEntries) throw new Error('Папка містить забагато елементів для видалення чи переміщення.');
      if (isBlockedSegment(item)) throw new Error('Папка містить захищені файли або каталоги.');
      const abs = join(current, item);
      const rel = relCurrent ? relCurrent + '/' + item : item;
      const stat = lstatSync(abs);
      if (stat.isSymbolicLink() || !inside(space.root, realpathSync.native(abs))) {
        throw new Error('Папка містить недоступне перенаправлення.');
      }
      if (stat.isDirectory()) {
        walk(abs, rel);
        dirs.push(abs);
      } else if (stat.isFile()) {
        files.push({ abs, rel });
      } else {
        throw new Error('Папка містить непідтримуваний об’єкт.');
      }
    }
  }
  walk(directory, relBase);
  return { files, dirs };
}

function readOptionalText(path: string) {
  try { return readText(path); } catch { return null; }
}

export function countDeleteTargets(space: Workspace, name: string): number {
  const normalized = workspaceRelativePath(space, name);
  if (!space.directory || !normalized) return 0;
  const target = projectPathFor(space, normalized, 'delete');
  const stat = lstatSync(target);
  if (stat.isFile()) return 1;
  if (stat.isDirectory()) return Math.max(1, collectDirectory(space, target, normalized).files.length);
  return 0;
}

export function remove(store: Store, space: Workspace, name: string, recordRevision?: (revision:Revision) => void): string[] {
  const normalized = workspaceRelativePath(space, name);
  if (!space.directory) throw new Error('Видалення доступне лише всередині робочої папки.');
  if (!normalized) throw new Error('Не можна видалити кореневу папку простору.');
  const target = projectPathFor(space, normalized, 'delete');
  const stat = lstatSync(target);
  if (stat.isFile()) {
    const previous = readOptionalText(target);
    let revisionId: string | undefined;
    if (previous !== null) {
      const revision: Revision = { id: randomUUID(), path: space.id + ':' + normalized, created: Date.now(), before: previous, after: null };
      store.put('revisions', revision);
      revisionId = revision.id;
      unlinkSync(target);
      recordRevision?.(revision);
    } else {
      unlinkSync(target);
    }
    store.log('file.delete', { workspace: space.id, path: normalized, revision: revisionId });
    return [normalized];
  }
  if (stat.isDirectory()) {
    const collected = collectDirectory(space, target, normalized);
    let savedCount = 0;
    for (const entry of collected.files) {
      if (savedCount < maxDeleteRevisions) {
        const previous = readOptionalText(entry.abs);
        if (previous !== null) {
          store.put('revisions', { id: randomUUID(), path: space.id + ':' + entry.rel, created: Date.now(), before: previous, after: null });
          savedCount++;
        }
      }
      unlinkSync(entry.abs);
    }
    for (const dir of collected.dirs) rmdirSync(dir);
    rmdirSync(target);
    store.log('file.delete', { workspace: space.id, path: normalized, directory: true, count: collected.files.length });
    return collected.files.length ? collected.files.map(entry => entry.rel) : [normalized];
  }
  throw new Error('Непідтримуваний тип об’єкта для видалення.');
}

export function move(store: Store, space: Workspace, from: string, to: string) {
  const normalizedFrom = workspaceRelativePath(space, from);
  const normalizedTo = workspaceRelativePath(space, to);
  if (!space.directory) throw new Error('Переміщення доступне лише всередині робочої папки.');
  if (!normalizedFrom || !normalizedTo) throw new Error('Вкажіть вихідний і цільовий шляхи.');
  if (normalizedFrom.toLowerCase() === normalizedTo.toLowerCase()) throw new Error('Вихідний і цільовий шляхи збігаються.');
  const source = projectPathFor(space, normalizedFrom, 'move');
  validateRelative(normalizedTo);
  const parent = parentRelative(normalizedTo);
  if (parent) {
    const parentAbs = resolve(space.root, parent);
    if (!existsSync(parentAbs)) ensureDirectoryWithPermission(space, parent);
  }
  const destination = projectPathFor(space, normalizedTo, 'move', true);
  if (existsSync(destination)) throw new Error('Цільовий шлях уже існує.');
  const stat = lstatSync(source);
  if (stat.isFile()) {
    const previous = readOptionalText(source);
    renameSync(source, destination);
    let revision: Revision | undefined;
    if (previous !== null) {
      const now = Date.now();
      store.put('revisions', { id: randomUUID(), path: space.id + ':' + normalizedFrom, created: now, before: previous, after: null });
      revision = store.put('revisions', { id: randomUUID(), path: space.id + ':' + normalizedTo, created: now, before: null, after: previous });
    }
    store.log('file.move', { workspace: space.id, from: normalizedFrom, to: normalizedTo });
    return revision;
  }
  if (stat.isDirectory()) {
    if (inside(source, destination)) throw new Error('Не можна перемістити папку всередину самої себе.');
    collectDirectory(space, source, normalizedFrom);
    renameSync(source, destination);
    store.log('file.move', { workspace: space.id, from: normalizedFrom, to: normalizedTo, directory: true });
    return;
  }
  throw new Error('Непідтримуваний тип об’єкта для переміщення.');
}

export function deletedRevisions(store: Store, space: Workspace): Revision[] {
  projectPath(space, '', 'read');
  const latest = new Map<string, Revision>();
  const prefix = space.id + ':';
  for (const item of store.list('revisions')) {
    if (!item.path.startsWith(prefix) || latest.has(item.path)) continue;
    latest.set(item.path, item);
  }
  const results: Revision[] = [];
  for (const revision of latest.values()) {
    if (revision.after !== null || revision.before === null) continue;
    const name = revision.path.slice(prefix.length);
    try {
      validateRelative(name);
      const target = resolve(space.root, name);
      if (inside(space.root, target) && !existsSync(target)) results.push(revision);
    } catch { continue; }
  }
  return results;
}

export function restore(store: Store, space: Workspace, id: string) {
  const revision = store.item('revisions', id);
  if (!revision.path.startsWith(space.id + ':')) throw new Error('Версія належить іншому простору.');
  const name = workspaceRelativePath(space, revision.path.slice(space.id.length + 1));
  if (revision.after === null) {
    if (revision.before === null) throw new Error('Немає збереженого вмісту для відновлення.');
    const parent = parentRelative(name);
    if (parent && space.directory) {
      const parentAbs = resolve(space.root, parent);
      if (!existsSync(parentAbs)) ensureDirectoryWithPermission(space, parent);
    }
    const path = projectPathFor(space, name, hasPermission(space, 'create') ? 'create' : 'edit', true);
    if (existsSync(path)) throw new Error('Файл уже існує після видалення.');
    save(store, space, name, revision.before);
    store.log('file.restore', { workspace: space.id, path: name, revision: id });
    return;
  }
  const path = projectPathFor(space, name, 'edit');
  if (readText(path) !== revision.after) throw new Error('Файл змінено після цієї версії.');
  if (revision.before === null) {
    if (!hasPermission(space, 'delete')) throw new Error('Робочий простір не має дозволу на видалення.');
    unlinkSync(path);
    store.log('file.restore', { workspace: space.id, path: name, revision: id });
  } else save(store, space, name, revision.before);
}

export function makeDirectory(space: Workspace, name: string) {
  const normalized = workspaceRelativePath(space, name);
  if (!normalized) throw new Error('Вкажіть назву папки.');
  ensureDirectoryWithPermission(space, normalized);
}
