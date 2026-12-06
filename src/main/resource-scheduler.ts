export type ResourceTaskKind =
  | 'interactive_chat'
  | 'plan_resume'
  | 'service_op'
  | 'background_autonomy'
  | 'memory_consolidation'
  | 'calibration';

const PRIORITY_MAP: Record<ResourceTaskKind, number> = {
  interactive_chat: 100,
  plan_resume: 80,
  service_op: 60,
  background_autonomy: 40,
  memory_consolidation: 20,
  calibration: 10,
};

interface QueueEntry<T> {
  id: string;
  kind: ResourceTaskKind;
  priority: number;
  label: string;
  heavy: boolean;
  seq: number;
  cancelPreemptible?: () => void;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export class ResourceScheduler {
  private readonly queue: Array<QueueEntry<unknown>> = [];
  private activeHeavy: { id: string; kind: ResourceTaskKind; label: string; cancelPreemptible?: () => void } | null = null;
  private sequence = 0;

  constructor(private readonly maxConcurrentHeavy = 1) {}

  snapshot(): { activeKind: ResourceTaskKind | null; queuedCount: number } {
    return {
      activeKind: this.activeHeavy?.kind ?? null,
      queuedCount: this.queue.length,
    };
  }

  hasHigherPriorityDemand(thanKind: ResourceTaskKind): boolean {
    const threshold = PRIORITY_MAP[thanKind];
    if (this.activeHeavy && PRIORITY_MAP[this.activeHeavy.kind] > threshold) return true;
    return this.queue.some(entry => entry.priority > threshold);
  }

  schedule<T>(options: {
    id?: string;
    kind: ResourceTaskKind;
    label: string;
    heavy?: boolean;
    cancelPreemptible?: () => void;
    run: () => Promise<T>;
  }): Promise<T> {
    const heavy = options.heavy ?? true;
    if (!heavy) {
      return options.run();
    }
    const priority = PRIORITY_MAP[options.kind];
    if (this.activeHeavy && priority > PRIORITY_MAP[this.activeHeavy.kind] && this.activeHeavy.cancelPreemptible) {
      this.activeHeavy.cancelPreemptible();
    }

    return new Promise<T>((resolve, reject) => {
      const entry: QueueEntry<T> = {
        id: options.id ?? `task-${++this.sequence}`,
        kind: options.kind,
        priority,
        label: options.label,
        heavy,
        seq: ++this.sequence,
        cancelPreemptible: options.cancelPreemptible,
        run: options.run,
        resolve,
        reject,
      };
      this.queue.push(entry as QueueEntry<unknown>);
      this.queue.sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq));
      this.drain();
    });
  }

  private drain() {
    if (this.activeHeavy && this.maxConcurrentHeavy <= 1) return;
    const next = this.queue.shift();
    if (!next) return;
    this.activeHeavy = {
      id: next.id,
      kind: next.kind,
      label: next.label,
      cancelPreemptible: next.cancelPreemptible,
    };
    Promise.resolve()
      .then(() => next.run())
      .then(result => next.resolve(result))
      .catch(error => next.reject(error))
      .finally(() => {
        this.activeHeavy = null;
        this.drain();
      });
  }
}
