import { randomUUID } from 'node:crypto';
import type { Memory, MemoryKind, MemorySource, ProjectMemoryScope } from '../contracts';
import { memorySources, usableMemory, writesMemory } from './chat-privacy';
import type { Store } from './database';
import { embeddingAvailable, embeddings } from './ollama';

export interface RetrieveScopeOptions {
  projectId?: string | null;
  scope?: ProjectMemoryScope;
  excludeProjectMemories?: boolean;
  includeAllProjects?: boolean;
}

export function addMemory(store: Store, kind: MemoryKind, text: string, source: string, workspace = '', link = '', origin?: Omit<MemorySource, 'profileId' | 'createdAt'>, projectId?: string | null) {
  const now = Date.now();
  const normalizedProjectId = (origin?.projectId !== undefined ? origin.projectId : projectId) || null;
  const lineage: MemorySource = {
    profileId: store.profile,
    createdAt: now,
    workspaceId: workspace || undefined,
    sourceChatId: link || undefined,
    ...(normalizedProjectId ? { projectId: normalizedProjectId } : {}),
    ...origin,
  };
  for (const chatId of new Set([lineage.sourceChatId, ...(lineage.sourceChatIds ?? [])])) {
    if (chatId && !writesMemory(store.item('chats', chatId))) throw new Error('Запис пам’яті з цього джерела вимкнено.');
  }
  if (lineage.sourceMemoryIds?.some(id => {
    const parent = store.find('memory', id);
    return !parent || !usableMemory(parent);
  })) throw new Error('Джерело пам’яті більше недоступне.');
  const existing = store.list('memory').find(item => usableMemory(item) && item.kind === kind && item.workspace === workspace && (item.projectId ?? null) === normalizedProjectId && item.text.trim() === text.trim());
  if (existing) {
    const sources = memorySources(store, existing);
    const signature = ({ createdAt: _, ...value }: MemorySource) => JSON.stringify(value);
    if (sources.some(previous => signature(previous) === signature(lineage))) return existing;
    const updated = { ...existing, sources: [...sources, lineage], updatedAt: now, provenance: 'known' as const };
    store.addMemory(updated);
    return updated;
  }
  const memory: Memory = {
    id: randomUUID(),
    kind,
    text,
    source,
    workspace,
    ...(normalizedProjectId ? { projectId: normalizedProjectId } : {}),
    link,
    created: now,
    used: now,
    importance: source === 'Користувач' ? 0.8 : 0.5,
    confidence: source === 'Користувач' ? 1 : 0.35,
    tags: '',
    related: '[]',
    changes: JSON.stringify([{ at: now, source }]),
    sources: [lineage],
    provenance: 'known',
  };
  store.addMemory(memory);
  return memory;
}

function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0;
  const dot = a.reduce((sum,value,index) => sum+value*b[index],0);
  return dot / (Math.hypot(...a)*Math.hypot(...b) || 1);
}

function allowedByProjectScope(item: Memory, archivedProjects: Set<string>, options?: RetrieveScopeOptions) {
  if (item.projectId && archivedProjects.has(item.projectId) && options?.projectId !== item.projectId && !options?.includeAllProjects) return false;
  if (options?.includeAllProjects) return true;
  if (options?.scope === 'none') return false;
  if (options?.scope === 'project_only') return Boolean(options.projectId) && item.projectId === options.projectId;
  if (options?.scope === 'global_and_project') return !item.projectId || (Boolean(options.projectId) && item.projectId === options.projectId);
  if (options?.excludeProjectMemories) return !item.projectId;
  if (options?.projectId) return !item.projectId || item.projectId === options.projectId;
  return !item.projectId;
}

export async function retrieve(store: Store, query: string, workspace: string | null, signal: AbortSignal, manual = false, options?: RetrieveScopeOptions) {
  if (options?.scope === 'none') return [];
  const profile = store.profile;
  const archivedProjects = new Set(store.list('projects').filter(project => Boolean(project.archivedAt)).map(project => project.id));
  const all = store.list('memory');
  const allowed = all.filter(item => usableMemory(item) && (manual || memorySources(store, item).length) && (workspace === null || !item.workspace || item.workspace === workspace) && allowedByProjectScope(item, archivedProjects, options));
  const current = (item: Memory) => {
    if (signal.aborted || store.profile !== profile) return;
    const latest = store.find('memory', item.id);
    if (latest && usableMemory(latest) && latest.text === item.text && latest.updatedAt === item.updatedAt) return latest;
  };
  if (!allowed.length) return [];
  if (!query.trim()) return [];
  const lexical = store.lexical(query);
  const rank = new Map(lexical.map((id,index) => [id,1/(1+index/8)]));
  const model = store.settings().embeddingModel;
  try {
    if (await embeddingAvailable(model)) {
      const vectors = new Map(store.vectors(model).map(row => [row.id,JSON.parse(row.data) as number[]]));
      const pending = allowed.filter(item => !vectors.has(item.id)).slice(0,12);
      const [needle,...batch] = await embeddings(model,[query,...pending.map(item => item.text.slice(0,1800))],signal);
      for (const [index,vector] of batch.entries()) {
        if (!current(pending[index])) continue;
        vectors.set(pending[index].id,vector);
        store.vector(pending[index].id,model,vector);
      }
      if (needle) for (const item of allowed) {
        const vector = vectors.get(item.id);
        const similarity = vector ? cosine(needle,vector) : 0;
        if (similarity > 0.28) rank.set(item.id,(rank.get(item.id) ?? 0) + similarity);
      }
    }
  } catch (error) {
    if (signal.aborted) throw error;
    store.log('embedding.error',String(error));
  }
  const result = allowed.flatMap(item => {
    const latest = current(item);
    return latest && rank.has(item.id) ? [latest] : [];
  }).sort((a,b) => (rank.get(b.id) ?? 0)-(rank.get(a.id) ?? 0)).slice(0,6);
  for (const item of result) store.put('memory',{...item,used:Date.now()});
  return result;
}

export async function autonomousMemories(store: Store, query: string, signal: AbortSignal, options?: { projectId?: string | null; projectOnly?: boolean }): Promise<Memory[]> {
  const profile = store.profile;
  const archivedProjects = new Set(store.list('projects').filter(project => Boolean(project.archivedAt)).map(project => project.id));
  const scopeOptions: RetrieveScopeOptions = options?.projectId
    ? { projectId: options.projectId, scope: options.projectOnly ? 'project_only' : 'global_and_project' }
    : { excludeProjectMemories: true };
  const all = store.list('memory').filter(item => usableMemory(item) && memorySources(store, item).length && allowedByProjectScope(item, archivedProjects, scopeOptions));
  if (!all.length) return [];
  const matched = query.trim() ? await retrieve(store, query, null, signal, false, scopeOptions) : [];
  if (matched.length >= 8) return matched.slice(0, 8);
  const seen = new Set(matched.map(item => item.id));
  const priority = (item: Memory) => {
    const kindBoost = item.kind === 'Перспективна' || item.kind === 'Уподобання користувача' || item.kind === 'Проєктна' ? 0.35 : item.kind === 'Семантична' || item.kind === 'Рефлексивна' ? 0.2 : 0;
    return item.importance + kindBoost + Math.min(0.25, item.confidence * 0.25);
  };
  if (signal.aborted || store.profile !== profile) return [];
  const extra = all
    .filter(item => !seen.has(item.id))
    .sort((a, b) => priority(b) - priority(a) || b.created - a.created)
    .slice(0, 8 - matched.length);
  for (const item of extra) store.put('memory', { ...item, used: Date.now() });
  return [...matched, ...extra];
}

