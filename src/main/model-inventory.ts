import type { HardwareTelemetry, Model, ModelCapabilitySnapshot, ModelInventoryItem } from '../contracts';
import { api, clearModelCapabilitiesCache, inspectModelDetails, models } from './ollama';
import type { InspectedShowMetadata } from './ollama';

export interface ModelInventoryDeps {
  listTags?: () => Promise<Model[]>;
  inspectShow?: (modelName: string, force?: boolean, signal?: AbortSignal) => Promise<{ metadata: InspectedShowMetadata }>;
  listRunning?: (signal?: AbortSignal) => Promise<HardwareTelemetry['activeModels']>;
}

export function buildCapabilitySnapshot(rawCaps: string[], source: 'ollama_show' | 'unknown'): ModelCapabilitySnapshot {
  if (source === 'unknown' || rawCaps.length === 0) {
    return {
      chat: true,
      tools: false,
      vision: false,
      thinking: false,
      embedding: false,
      raw: [...rawCaps],
      source: 'unknown',
    };
  }
  const normalized = rawCaps.map(c => c.toLowerCase());
  const embedding = normalized.includes('embedding');
  const tools = normalized.includes('tools');
  const vision = normalized.includes('vision');
  const thinking = normalized.includes('thinking');
  const completion = normalized.includes('completion') || normalized.includes('insert') || tools || vision || thinking;
  const chat = !embedding || completion;
  return {
    chat,
    tools,
    vision,
    thinking,
    embedding,
    raw: [...rawCaps],
    source: 'ollama_show',
  };
}

export class ModelInventoryService {
  private cached: ModelInventoryItem[] = [];
  private cachedAt = 0;
  private inflight: Promise<ModelInventoryItem[]> | null = null;

  constructor(private readonly deps: ModelInventoryDeps = {}) {}

  current(): ModelInventoryItem[] {
    return this.cached;
  }

  chatModels(items: ModelInventoryItem[] = this.cached): ModelInventoryItem[] {
    return items.filter(item => item.chatEligible);
  }

  embeddingModels(items: ModelInventoryItem[] = this.cached): ModelInventoryItem[] {
    return items.filter(item => item.capabilities.embedding);
  }

  invalidate() {
    this.cachedAt = 0;
    clearModelCapabilitiesCache();
  }

  async inspect(options: { force?: boolean; telemetry?: HardwareTelemetry | null; signal?: AbortSignal } = {}): Promise<ModelInventoryItem[]> {
    if (!options.force && this.cached.length > 0 && Date.now() - this.cachedAt < 15_000) {
      return this.cached;
    }
    if (!options.force && this.inflight) return this.inflight;

    const job = (async () => {
      if (options.force) clearModelCapabilitiesCache();
      const listTagsFn = this.deps.listTags ?? models;
      const inspectShowFn = this.deps.inspectShow ?? inspectModelDetails;
      const listRunningFn = this.deps.listRunning ?? (async (sig?: AbortSignal) => {
        const res = await api('/api/ps', undefined, sig ?? AbortSignal.timeout(1200)) as {
          models?: Array<{ name: string; digest?: string; size?: number; size_vram?: number; context_length?: number; expires_at?: string }>;
        };
        return (res.models ?? []).map(m => ({
          name: m.name,
          digest: m.digest ?? '',
          sizeBytes: m.size ?? 0,
          sizeVramBytes: m.size_vram ?? 0,
          contextLength: m.context_length ?? null,
          expiresAt: m.expires_at,
        }));
      });

      const [tags, running] = await Promise.all([
        listTagsFn().catch(() => [] as Model[]),
        options.telemetry ? Promise.resolve(options.telemetry.activeModels) : listRunningFn(options.signal).catch(() => []),
      ]);

      const runningMap = new Map(running.map(item => [item.name, item]));
      const items: ModelInventoryItem[] = [];

      for (const tag of tags) {
        let meta: InspectedShowMetadata = {
          capabilities: tag.capabilities ?? [],
          capabilitiesSource: tag.capabilities?.length ? 'ollama_show' : 'unknown',
          contextLength: tag.contextLength ?? null,
          architecture: tag.family ?? null,
          isMoE: false,
          parameterSize: tag.parameterSize ?? null,
          quantization: tag.quantization ?? null,
          family: tag.family ?? null,
        };
        try {
          const shown = await inspectShowFn(tag.name, Boolean(options.force), options.signal);
          meta = shown.metadata;
        } catch {
        }
        const rawCaps = Array.from(new Set([...(meta.capabilities ?? []), ...(tag.capabilities ?? [])]));
        const source: 'ollama_show' | 'unknown' = rawCaps.length > 0 || meta.capabilitiesSource === 'ollama_show' ? 'ollama_show' : 'unknown';
        const capabilities = buildCapabilitySnapshot(rawCaps, source);
        const chatEligible = capabilities.chat;
        const active = runningMap.get(tag.name);

        items.push({
          name: tag.name,
          digest: tag.digest,
          sizeBytes: tag.sizeBytes ?? null,
          parameterSize: meta.parameterSize ?? tag.parameterSize ?? null,
          quantization: meta.quantization ?? tag.quantization ?? null,
          family: meta.family ?? tag.family ?? null,
          architecture: meta.architecture ?? meta.family ?? tag.family ?? null,
          isMoE: meta.isMoE,
          maxContextLength: meta.contextLength ?? tag.contextLength ?? null,
          capabilities,
          chatEligible,
          loaded: Boolean(active),
          loadedVramBytes: active ? active.sizeVramBytes : null,
          loadedContextLength: active ? active.contextLength : null,
          modifiedAt: tag.modifiedAt,
          inspectedAt: Date.now(),
        });
      }

      this.cached = items;
      this.cachedAt = Date.now();
      return items;
    })().finally(() => {
      this.inflight = null;
    });

    this.inflight = job;
    return job;
  }
}
