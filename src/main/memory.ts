import { randomUUID } from 'node:crypto';
import type { Memory, MemoryKind } from '../contracts';
import type { Store } from './database';
import { embeddingAvailable, embeddings } from './ollama';

export function addMemory(store: Store, kind: MemoryKind, text: string, source: string, workspace = '', link = '') {
  const existing = store.list('memory').find(item => item.kind === kind && item.workspace === workspace && item.text.trim().toLowerCase() === text.trim().toLowerCase());
  if (existing) return existing;
  const now = Date.now();
  const memory: Memory = {id:randomUUID(),kind,text,source,workspace,link,created:now,used:now,importance:source === 'Користувач' ? 0.8 : 0.5,confidence:source === 'Користувач' ? 1 : 0.35,tags:'',related:'[]',changes:JSON.stringify([{at:now,source}])};
  store.addMemory(memory);
  return memory;
}

function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0;
  const dot = a.reduce((sum,value,index) => sum+value*b[index],0);
  return dot / (Math.hypot(...a)*Math.hypot(...b) || 1);
}

export async function retrieve(store: Store, query: string, workspace: string | null, signal: AbortSignal) {
  const allowed = store.list('memory').filter(item => workspace === null || !item.workspace || item.workspace === workspace);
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
  const result = allowed.filter(item => rank.has(item.id)).sort((a,b) => (rank.get(b.id) ?? 0)-(rank.get(a.id) ?? 0)).slice(0,6);
  for (const item of result) store.put('memory',{...item,used:Date.now()});
  return result;
}

export async function autonomousMemories(store: Store, query: string, signal: AbortSignal): Promise<Memory[]> {
  const all = store.list('memory');
  if (!all.length) return [];
  const matched = query.trim() ? await retrieve(store, query, null, signal) : [];
  if (matched.length >= 8) return matched.slice(0, 8);
  const seen = new Set(matched.map(item => item.id));
  const priority = (item: Memory) => {
    const kindBoost = item.kind === 'Перспективна' || item.kind === 'Уподобання користувача' || item.kind === 'Проєктна' ? 0.35 : item.kind === 'Семантична' || item.kind === 'Рефлексивна' ? 0.2 : 0;
    return item.importance + kindBoost + Math.min(0.25, item.confidence * 0.25);
  };
  const extra = all
    .filter(item => !seen.has(item.id))
    .sort((a, b) => priority(b) - priority(a) || b.created - a.created)
    .slice(0, 8 - matched.length);
  for (const item of extra) store.put('memory', { ...item, used: Date.now() });
  return [...matched, ...extra];
}

