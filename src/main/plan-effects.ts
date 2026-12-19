import type { ExecutionPlan, FileChange, Workspace } from '../contracts';
import type { Tool } from './ollama';
import { fileHash, projectPath, readText } from './workspaces';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a === b ? 0 : 1).map(([k,v]) => [k,canonical(v)]));
}

export function effectKey(call: Tool, space: Workspace) {
  return fileHash(JSON.stringify([space.id, space.root, canonical(call.function)]));
}

export function previousEffect(plan: ExecutionPlan, key: string, space: Workspace) {
  const entry = plan.completedEffects?.findLast(item => item.key === key);
  if (!entry) return;
  if (entry.path && entry.hash) {
    const text = readText(projectPath(space, entry.path, 'read'));
    if (fileHash(text) !== entry.hash) throw new Error('Ревізія змінилася. Не повторюйте попередню дію без повторної перевірки.');
  }
  return entry;
}

export function recordEffect(plan: ExecutionPlan, change?: FileChange) {
  const pending = plan.pendingEffect;
  if (!pending) return;
  (plan.completedEffects ??= []).push({ ...pending, path: change?.path, hash: change?.afterHash ?? undefined,
    result: 'Попереднє виконання підтверджено. Дію не повторено. Перевірте поточний стан читанням.' });
  plan.pendingEffect = undefined;
}

export function readRevision(space: Workspace, call: Tool) {
  if (!['workspace_read','workspace_read_range'].includes(call.function.name)) return;
  const name = call.function.arguments.path;
  if (typeof name !== 'string') return;
  return fileHash(readText(projectPath(space, name, 'read')));
}
