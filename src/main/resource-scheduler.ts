import type { InferenceTelemetryEvent } from '../contracts';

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
  runId?: string;
  model?: string;
  queuedAt: number;
  heavy: boolean;
  seq: number;
  overlapAtEnqueue: boolean;
  cancelPreemptible?: () => void;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export class ResourceScheduler {
  private readonly queue: Array<QueueEntry<unknown>> = [];
  private readonly telemetryBuffer: InferenceTelemetryEvent[] = [];
  private activeHeavy: { id: string; kind: ResourceTaskKind; label: string; runId?: string; model?: string; startedAt: number; cancelledReason?: string; cancelPreemptible?: () => void } | null = null;
  private sequence = 0;

  constructor(
    private readonly maxConcurrentHeavy = 1,
    private readonly maxTelemetry = 120,
  ) {}

  snapshot(): { activeKind: ResourceTaskKind | null; queuedCount: number } {
    return {
      activeKind: this.activeHeavy?.kind ?? null,
      queuedCount: this.queue.length,
    };
  }

  telemetry(): InferenceTelemetryEvent[] {
    return [...this.telemetryBuffer];
  }

  recordDeferred(options: {
    kind: ResourceTaskKind;
    runId?: string;
    model?: string;
    reason: string;
  }) {
    const now = Date.now();
    this.pushTelemetry({
      id: `def-${++this.sequence}`,
      kind: options.kind,
      runId: options.runId,
      model: options.model,
      queuedAt: now,
      waitMs: 0,
      status: 'deferred',
      deferredReason: options.reason,
      overlapDetected: false,
    });
  }

  private pushTelemetry(event: InferenceTelemetryEvent) {
    this.telemetryBuffer.push(event);
    if (this.telemetryBuffer.length > this.maxTelemetry) {
      this.telemetryBuffer.splice(0, this.telemetryBuffer.length - this.maxTelemetry);
    }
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
    runId?: string;
    model?: string;
    heavy?: boolean;
    cancelPreemptible?: () => void;
    run: () => Promise<T>;
  }): Promise<T> {
    const heavy = options.heavy ?? true;
    if (!heavy) {
      return options.run();
    }
    const now = Date.now();
    const priority = PRIORITY_MAP[options.kind];
    const overlapAtEnqueue = Boolean(this.activeHeavy);
    if (this.activeHeavy && priority > PRIORITY_MAP[this.activeHeavy.kind] && this.activeHeavy.cancelPreemptible) {
      this.activeHeavy.cancelledReason = `Витіснено вищим пріоритетом (${options.kind})`;
      this.activeHeavy.cancelPreemptible();
    }

    return new Promise<T>((resolve, reject) => {
      const entry: QueueEntry<T> = {
        id: options.id ?? `task-${++this.sequence}`,
        kind: options.kind,
        priority,
        label: options.label,
        runId: options.runId,
        model: options.model,
        queuedAt: now,
        heavy,
        seq: ++this.sequence,
        overlapAtEnqueue,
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
    const startedAt = Date.now();
    const overlapAtStart = Boolean(this.activeHeavy);
    const activeRecord = {
      id: next.id,
      kind: next.kind,
      label: next.label,
      runId: next.runId,
      model: next.model,
      startedAt,
      cancelledReason: undefined as string | undefined,
      cancelPreemptible: next.cancelPreemptible,
    };
    this.activeHeavy = activeRecord;
    let status: InferenceTelemetryEvent['status'] = 'completed';
    const completeTelemetry = (finalStatus: InferenceTelemetryEvent['status']) => {
      const finishedAt = Date.now();
      this.pushTelemetry({
        id: next.id,
        kind: next.kind,
        runId: next.runId,
        model: next.model,
        queuedAt: next.queuedAt,
        startedAt,
        finishedAt,
        waitMs: Math.max(0, startedAt - next.queuedAt),
        status: finalStatus,
        ...(activeRecord.cancelledReason ? { cancelledReason: activeRecord.cancelledReason } : {}),
        overlapDetected: overlapAtStart,
      });
      this.activeHeavy = null;
      this.drain();
    };
    Promise.resolve()
      .then(() => next.run())
      .then(
        result => {
          status = activeRecord.cancelledReason ? 'cancelled' : 'completed';
          completeTelemetry(status);
          next.resolve(result);
        },
        error => {
          const msg = error instanceof Error ? error.message : String(error);
          status = /abort|cancel|скасовано/iu.test(msg) || Boolean(activeRecord.cancelledReason) ? 'cancelled' : 'failed';
          if (status === 'cancelled' && !activeRecord.cancelledReason) activeRecord.cancelledReason = msg;
          completeTelemetry(status);
          next.reject(error);
        },
      );
  }
}
