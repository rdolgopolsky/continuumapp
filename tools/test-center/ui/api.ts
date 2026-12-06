import type {
  BenchmarkScenario,
  EnvironmentSnapshot,
  ProfileDefinition,
  ReportPayload,
  RunComparison,
  RunPreflight,
  RunRecord,
  SseEvent,
  TestCenterSettings,
  TestRegistrySnapshot,
} from '../shared/types';

async function postApi<T>(path: string, body: unknown = {}): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'x-test-center-request': '1',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const errData = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errData?.error ?? `Помилка API (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function initializeSession(): Promise<void> {
  const hashKey = window.location.hash.replace(/^#/u, '').trim();
  if (hashKey) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    await postApi<{ ok: boolean }>('/api/session', hashKey);
    return;
  }
  try {
    await postApi<{ ok: boolean }>('/api/session', '');
  } catch {
    throw new Error('Відкрийте Test Center через ярлик і перейдіть за новим одноразовим посиланням.');
  }
}

export function subscribeEvents(onEvent: (event: SseEvent) => void): () => void {
  const source = new EventSource('/api/events');
  const types: Array<SseEvent['type']> = [
    'run-updated',
    'item-updated',
    'log',
    'environment-updated',
  ];
  for (const type of types) {
    source.addEventListener(type, (raw) => {
      try {
        const parsed = JSON.parse((raw as MessageEvent<string>).data) as SseEvent;
        onEvent(parsed);
      } catch {
      }
    });
  }
  return () => source.close();
}

export const testCenterApi = {
  refreshRegistry: () => postApi<{ registry: TestRegistrySnapshot; profiles: ProfileDefinition[] }>('/api/registry/refresh'),
  getEnvironment: () => postApi<EnvironmentSnapshot>('/api/environment'),
  getSettings: () => postApi<TestCenterSettings>('/api/settings'),
  saveSettings: (settings: TestCenterSettings) =>
    postApi<TestCenterSettings>('/api/settings/save', settings),
  getProfiles: () => postApi<ProfileDefinition[]>('/api/profiles'),
  saveProfile: (payload: { id?: string; name: string; description: string; itemIds: string[] }) =>
    postApi<ProfileDefinition>('/api/profiles/save', payload),
  deleteProfile: (id: string) => postApi<{ deleted: boolean }>('/api/profiles/delete', { id }),
  getBenchmarks: () => postApi<BenchmarkScenario[]>('/api/benchmarks'),
  saveBenchmark: (scenario: Omit<BenchmarkScenario, 'updatedAt'>) =>
    postApi<BenchmarkScenario>('/api/benchmarks/save', scenario),
  deleteBenchmark: (id: string) => postApi<{ deleted: boolean }>('/api/benchmarks/delete', { id }),
  listRuns: (limit = 50) => postApi<RunRecord[]>('/api/runs', { limit }),
  getRun: (runId: string) => postApi<RunRecord>('/api/runs/get', { runId }),
  preflight: (itemIds: string[]) => postApi<RunPreflight>('/api/runs/preflight', { itemIds }),
  startRun: (payload: {
    itemIds: string[];
    profileId?: string | null;
    profileName?: string;
    repeatCount?: number;
    settingsOverride?: Partial<TestCenterSettings>;
  }) => postApi<RunRecord>('/api/runs/start', payload),
  cancelRun: (runId: string) => postApi<{ cancelled: boolean }>('/api/runs/cancel', { runId }),
  retryFailed: (runId: string, repeatCount?: number) =>
    postApi<RunRecord>('/api/runs/retry-failed', { runId, repeatCount }),
  compareRuns: (baseRunId: string, targetRunId: string) =>
    postApi<RunComparison>('/api/runs/compare', { baseRunId, targetRunId }),
  getReport: (runId: string) => postApi<ReportPayload>('/api/runs/report', { runId }),
  openResultsDir: (runId: string) =>
    postApi<{ opened: boolean; path: string }>('/api/runs/open-dir', { runId }),
};
