import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import type { FileReview, GitFileChange, Workspace } from '../contracts';
import { computeLineDiff, openEditorFile, projectPathFor, redactSecrets } from './workspaces';

export function reviewSnapshots(path: string, before: string | null, after: string | null): FileReview {
  const safeBefore = before === null ? null : redactSecrets(before);
  const safeAfter = after === null ? null : redactSecrets(after);
  const {added, removed} = computeLineDiff(safeBefore, safeAfter);
  return {path, before:safeBefore, after:safeAfter, added, removed};
}

function git(space: Workspace) {
  if (!space.directory) return null;
  const cwd = projectPathFor(space, '', 'read');
  const metadata = join(cwd, '.git');
  if (!lstatSync(metadata,{throwIfNoEntry:false})?.isDirectory() || relative(metadata,realpathSync(metadata))) return null;
  const binary = (process.env.Path ?? process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':')
    .map(dir => dir.trim().replace(/^"|"$/gu, '')).filter(isAbsolute)
    .map(dir => join(dir, process.platform === 'win32' ? 'git.exe' : 'git'))
    .find(path => {
      if (!existsSync(path)) return false;
      const difference = relative(cwd, realpathSync(path));
      return isAbsolute(difference) || difference.startsWith('..');
    });
  if (!binary) throw new Error('Git не знайдено у системі.');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
  const run = (args: string[]) => execFileSync(binary, ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'), ...args], {
    cwd, encoding:'utf8', timeout:3000, maxBuffer:1024 * 1024, windowsHide:true, stdio:['ignore','pipe','pipe'], env:{...env, GIT_OPTIONAL_LOCKS:'0', GIT_TERMINAL_PROMPT:'0'},
  });
  if (relative(cwd, realpathSync(run(['rev-parse', '--show-toplevel']).trim()))) return null;
  return run;
}

function safePath(space: Workspace, path: string) {
  try { projectPathFor(space, path, 'read', true); return true; }
  catch { return false; }
}

function listGitChanges(space: Workspace, run: NonNullable<ReturnType<typeof git>>) {
  const parts = run(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all']).split('\0');
  const changes: GitFileChange[] = [];
  for (let index = 0; index < parts.length && changes.length < 500; index++) {
    const part = parts[index];
    if (!part) continue;
    const [staged, unstaged] = part;
    const path = part.slice(3);
    const previousPath = /[RC]/u.test(staged + unstaged) ? parts[++index] : undefined;
    if (!safePath(space, path) || (previousPath && !safePath(space, previousPath))) continue;
    if (staged === '?' && unstaged === '?') changes.push({path, status:'?', source:'untracked'});
    else {
      if (staged !== ' ') changes.push({path, previousPath, status:staged, source:'staged'});
      if (unstaged !== ' ') changes.push({path, previousPath:staged === ' ' ? previousPath : undefined, status:unstaged, source:'unstaged'});
    }
  }
  return changes;
}

export function gitChanges(space: Workspace) {
  const run = git(space);
  return run ? listGitChanges(space, run) : null;
}

export function gitFileReview(space: Workspace, path: string, source: GitFileChange['source']) {
  const run = git(space);
  const entry = run && listGitChanges(space, run).find(item => item.path === path && item.source === source);
  if (!run || !entry) throw new Error('Зміна Git недоступна. Оновіть список.');
  if (/[U?!]/u.test(entry.status) && source !== 'untracked') throw new Error('Для цієї конфліктної зміни немає однозначної версії.');
  function snapshot(spec: string) {
    const value = run!(['show', '--no-ext-diff', '--no-textconv', spec, '--']);
    if (value.includes('\0') || value.includes('\uFFFD')) throw new Error('Порівняння доступне для тексту UTF-8.');
    return value;
  }
  const before = source === 'untracked' || entry.status === 'A' ? null : snapshot((source === 'staged' ? 'HEAD:' : ':') + (entry.previousPath ?? path));
  if (entry.status === 'D') return reviewSnapshots(path, before, null);
  if (source === 'staged') return reviewSnapshots(path, before, snapshot(':' + path));
  const current = openEditorFile(space, path);
  if (current.kind !== 'text') throw new Error('Порівняння доступне для тексту UTF-8.');
  return reviewSnapshots(path, before, current.text);
}
