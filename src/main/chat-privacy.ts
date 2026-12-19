import type { Chat, Memory, MemorySource, Message } from '../contracts';
import type { Store } from './database';

export function readsMemory(chat: Chat) {
  const policy = chat.memoryPolicy ?? (chat.temporary ? 'isolated' : 'normal');
  return policy === 'normal' || policy === 'read-only';
}

export function writesMemory(chat: Chat) {
  const policy = chat.memoryPolicy ?? 'normal';
  return !chat.temporary && !chat.deleting && (policy === 'normal' || policy === 'write-only');
}

export function schedulerChat(chat: Chat, store?: Store) {
  if (!writesMemory(chat) || chat.archived) return false;
  if (chat.projectId && store?.find('projects', chat.projectId)?.archivedAt) return false;
  return true;
}

export function schedulerMessages(store: Store): Message[] {
  const ids = new Set(store.list('chats').filter(chat => schedulerChat(chat, store)).map(chat => chat.id));
  return store.list('messages').filter(message => ids.has(message.chat) && !message.private &&
    !message.revokedContext && !message.partial && message.status !== 'sending' && message.status !== 'failed');
}

export function combineSources(store: Store, sources: Array<MemorySource | undefined>, chats: string[] = [], memories: string[] = []): MemorySource {
  return {
    profileId: store.profile,
    createdAt: Date.now(),
    sourceChatIds: [...new Set([...chats, ...sources.flatMap(source => source ? [...(source.sourceChatIds ?? []), ...(source.sourceChatId ? [source.sourceChatId] : [])] : [])])],
    sourceMemoryIds: [...new Set([...memories, ...sources.flatMap(source => source?.sourceMemoryIds ?? [])])],
  };
}

export function referencesChat(source: MemorySource, chat: string) {
  return source.sourceChatId === chat || Boolean(source.sourceChatIds?.includes(chat));
}

export function usableMemory(memory: Memory) {
  return memory.status !== 'review';
}

export function memorySources(store: Store, memory: Memory): MemorySource[] {
  if (memory.sources) return memory.sources;
  if (memory.source === 'Користувач' && !memory.link) return [{ profileId: store.profile, workspaceId: memory.workspace || undefined, createdAt: memory.created }];
  if (memory.source === 'Попередня розмова' && memory.link && store.find('chats', memory.link)) {
    return [{ profileId: store.profile, sourceChatId: memory.link, workspaceId: memory.workspace || undefined, createdAt: memory.created }];
  }
  return [];
}

export function memoryImpact(store: Store, chatId: string) {
  const memories = store.list('memory');
  const unavailable = new Set<string>();
  const sources = new Map(memories.map(memory => [memory.id, memorySources(store, memory)]));
  const affected = (origin: MemorySource) => !origin.retained && (referencesChat(origin, chatId) || origin.sourceMemoryIds?.some(parent => unavailable.has(parent)));
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const [id, origins] of sources) {
      if (unavailable.has(id) || !origins.length || !origins.every(affected)) continue;
      unavailable.add(id);
      expanded = true;
    }
  }
  return memories.flatMap(memory => {
    const origins = sources.get(memory.id) ?? [];
    const impacted = origins.filter(affected);
    if (!impacted.length) return [];
    const independent = origins.filter(origin => !affected(origin));
    const mixed = impacted.some(origin => Boolean(origin.sourceChatId && origin.sourceChatId !== chatId || origin.sourceChatIds?.some(chat => chat !== chatId) || origin.sourceMemoryIds?.some(parent => !unavailable.has(parent))));
    return [{ memory, origins, independent, mixed }];
  });
}
