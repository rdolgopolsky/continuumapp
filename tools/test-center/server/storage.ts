import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  FlakyTestEntry,
  ProfileDefinition,
  RunComparison,
  RunDiffItem,
  RunItemRecord,
  RunRecord,
  RunSummary,
  TestCenterSettings,
  TestStatus,
} from '../shared/types';

export const DEFAULT_SETTINGS: TestCenterSettings = {
  selectedModel: 'qwen3.5:9b',
  enableLiveTests: true,
  enableEmbedServer: false,
  enableWindowsBrowserTests: true,
  serializeOllamaLive: true,
  defaultTimeoutMs: 180_000,
  repeatCount: 1,
  theme: 'dark',
};

export function computeSummary(items: RunItemRecord[]): RunSummary {
  const counts: Record<TestStatus, number> = {
    queued: 0,
    running: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    cancelled: 0,
    timeout: 0,
    blocked: 0,
  };
  let durationMs = 0;
  for (const item of items) {
    counts[item.status] += 1;
    if (typeof item.durationMs === 'number') {
      durationMs += item.durationMs;
    }
  }
  return {
    total: items.length,
    ...counts,
    durationMs,
  };
}

export class TestCenterStore {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS custom_profiles (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS run_items (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        data TEXT NOT NULL,
        FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_run_items_run ON run_items(run_id, seq);
    `);
  }

  close(): void {
    this.db.close();
  }

  getSettings(): TestCenterSettings {
    const row = this.db
      .prepare('SELECT data FROM settings WHERE key = ?')
      .get('default') as { data: string } | undefined;
    if (!row) return { ...DEFAULT_SETTINGS };
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(row.data) as Partial<TestCenterSettings>) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  saveSettings(next: TestCenterSettings): TestCenterSettings {
    this.db
      .prepare('INSERT INTO settings(key, data) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data')
      .run('default', JSON.stringify(next));
    return next;
  }

  listCustomProfiles(): ProfileDefinition[] {
    const rows = this.db
      .prepare('SELECT data FROM custom_profiles ORDER BY updated_at DESC')
      .all() as Array<{ data: string }>;
    return rows.map((row) => JSON.parse(row.data) as ProfileDefinition);
  }

  saveCustomProfile(profile: ProfileDefinition): ProfileDefinition {
    this.db
      .prepare(
        'INSERT INTO custom_profiles(id, data, updated_at) VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'
      )
      .run(profile.id, JSON.stringify(profile), profile.updatedAt);
    return profile;
  }

  deleteCustomProfile(id: string): boolean {
    const result = this.db.prepare('DELETE FROM custom_profiles WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  saveRun(run: RunRecord): void {
    const runWithoutItems = { ...run, items: [] };
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          'INSERT INTO runs(id, status, created_at, data) VALUES(?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, data = excluded.data'
        )
        .run(run.id, run.status, run.createdAt, JSON.stringify(runWithoutItems));
      this.db.prepare('DELETE FROM run_items WHERE run_id = ?').run(run.id);
      const insertItem = this.db.prepare(
        'INSERT INTO run_items(id, run_id, seq, data) VALUES(?, ?, ?, ?)'
      );
      run.items.forEach((item, index) => {
        insertItem.run(item.id, run.id, index, JSON.stringify(item));
      });
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  updateRunItem(run: RunRecord, item: RunItemRecord): void {
    const runWithoutItems = { ...run, items: [] };
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare('UPDATE runs SET status = ?, data = ? WHERE id = ?')
        .run(run.status, JSON.stringify(runWithoutItems), run.id);
      this.db
        .prepare('UPDATE run_items SET data = ? WHERE id = ? AND run_id = ?')
        .run(JSON.stringify(item), item.id, run.id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  getRun(runId: string): RunRecord | null {
    const row = this.db
      .prepare('SELECT data FROM runs WHERE id = ?')
      .get(runId) as { data: string } | undefined;
    if (!row) return null;
    const base = JSON.parse(row.data) as RunRecord;
    const itemRows = this.db
      .prepare('SELECT data FROM run_items WHERE run_id = ? ORDER BY seq ASC')
      .all(runId) as Array<{ data: string }>;
    const items = itemRows.map((itemRow) => JSON.parse(itemRow.data) as RunItemRecord);
    return {
      ...base,
      items,
      summary: computeSummary(items),
    };
  }

  listRuns(limit = 50): RunRecord[] {
    const rows = this.db
      .prepare('SELECT id FROM runs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<{ id: string }>;
    const runs: RunRecord[] = [];
    for (const row of rows) {
      const run = this.getRun(row.id);
      if (run) runs.push(run);
    }
    return runs;
  }

  reconcileInterruptedRuns(): number {
    const rows = this.db
      .prepare("SELECT id FROM runs WHERE status IN ('running', 'queued')")
      .all() as Array<{ id: string }>;
    let updated = 0;
    const now = Date.now();
    for (const row of rows) {
      const run = this.getRun(row.id);
      if (!run) continue;
      for (const item of run.items) {
        if (item.status === 'running' || item.status === 'queued') {
          item.status = 'cancelled';
          item.reason = 'Перервано через перезапуск Continuum Test Center.';
          item.finishedAt = now;
          if (item.startedAt !== null) {
            item.durationMs = Math.max(0, now - item.startedAt);
          }
        }
      }
      run.status = 'cancelled';
      run.finishedAt = now;
      run.summary = computeSummary(run.items);
      this.saveRun(run);
      updated += 1;
    }
    return updated;
  }

  compareRuns(baseRunId: string, targetRunId: string): RunComparison | null {
    const base = this.getRun(baseRunId);
    const target = this.getRun(targetRunId);
    if (!base || !target) return null;

    const configWarnings: string[] = [];
    if (base.environment.gitHead !== target.environment.gitHead) {
      configWarnings.push(
        `Різні Git HEAD: ${base.environment.gitHead ?? 'невідомо'} -> ${target.environment.gitHead ?? 'невідомо'}`
      );
    }
    if (base.environment.gitDirty !== target.environment.gitDirty) {
      configWarnings.push('Відрізняється наявність незакомічених змін у репозиторії.');
    }
    if (base.environment.selectedModel !== target.environment.selectedModel) {
      configWarnings.push(
        `Різні моделі: ${base.environment.selectedModel} -> ${target.environment.selectedModel}`
      );
    }
    if (base.environment.ollamaVersion !== target.environment.ollamaVersion) {
      configWarnings.push(
        `Різні версії Ollama: ${base.environment.ollamaVersion ?? 'немає'} -> ${target.environment.ollamaVersion ?? 'немає'}`
      );
    }
    const sameScenarios = base.items.map(item => item.registryItemId).sort().join('\n') ===
      target.items.map(item => item.registryItemId).sort().join('\n');
    if (base.profileId !== target.profileId || !sameScenarios) {
      configWarnings.push('Різні профілі або склад сценаріїв.');
    }
    if (base.environment.ollamaOnline !== target.environment.ollamaOnline ||
        base.settings.enableEmbedServer !== target.settings.enableEmbedServer ||
        base.settings.enableWindowsBrowserTests !== target.settings.enableWindowsBrowserTests) {
      configWarnings.push('Відрізняються залежності або параметри середовища.');
    }
    if (
      base.settings.enableLiveTests !== target.settings.enableLiveTests ||
      base.settings.defaultTimeoutMs !== target.settings.defaultTimeoutMs
    ) {
      configWarnings.push('Відрізняються параметри запуску (live-тести або таймаут).');
    }

    const indexItems = (items: RunItemRecord[]) => {
      const map = new Map<string, RunItemRecord>();
      for (const item of items) {
        const prev = map.get(item.registryItemId);
        if (!prev || item.status === 'failed' || item.status === 'timeout') {
          map.set(item.registryItemId, item);
        }
      }
      return map;
    };

    const baseMap = indexItems(base.items);
    const targetMap = indexItems(target.items);
    const allKeys = new Set([...baseMap.keys(), ...targetMap.keys()]);

    const isFail = (status: TestStatus | null) =>
      status === 'failed' || status === 'timeout';

    const newFailures: RunDiffItem[] = [];
    const fixedFailures: RunDiffItem[] = [];
    const persistentFailures: RunDiffItem[] = [];
    const transitions: NonNullable<RunComparison['transitions']> = [];
    const originalCode = base.environment.codeFingerprint;
    const currentCode = target.environment.codeFingerprint;
    const codeChanged = originalCode.startsWith('sha256:') && currentCode.startsWith('sha256:') &&
      originalCode === base.environment.completedCodeFingerprint && currentCode === target.environment.completedCodeFingerprint &&
      originalCode !== currentCode;

    for (const key of allKeys) {
      const b = baseMap.get(key) ?? null;
      const t = targetMap.get(key) ?? null;
      const bStatus = b?.status ?? null;
      const tStatus = t?.status ?? null;
      const diffItem: RunDiffItem = {
        registryItemId: key,
        testName: t?.testName ?? b?.testName ?? key,
        filePath: t?.filePath ?? b?.filePath ?? '',
        baseStatus: bStatus,
        targetStatus: tStatus,
        baseDurationMs: b?.durationMs ?? null,
        targetDurationMs: t?.durationMs ?? null,
      };
      if (bStatus === 'blocked' && (tStatus === 'passed' || isFail(tStatus))) {
        transitions.push({ ...diffItem, transition: tStatus === 'passed' ? 'previously_blocked_now_passed' : 'previously_blocked_now_failed' });
      } else if (!isFail(bStatus) && isFail(tStatus)) {
        newFailures.push(diffItem);
        transitions.push({ ...diffItem, transition: 'new_failure' });
      } else if (isFail(bStatus) && tStatus === 'passed') {
        if (codeChanged) fixedFailures.push(diffItem);
        transitions.push({ ...diffItem, transition: codeChanged ? 'passed_after_code_change' : 'passed_on_retry' });
      } else if (isFail(bStatus) && isFail(tStatus)) {
        persistentFailures.push(diffItem);
        transitions.push({ ...diffItem, transition: 'stable_failure' });
      }
    }

    const sumTokens = (run: RunRecord): number | null => {
      let total = 0;
      let hasAny = false;
      for (const item of run.items) {
        if (typeof item.telemetry.totalTokens === 'number') {
          total += item.telemetry.totalTokens;
          hasAny = true;
        }
      }
      return hasAny ? total : null;
    };

    const baseTokens = sumTokens(base);
    const targetTokens = sumTokens(target);
    const tokenDelta =
      baseTokens !== null && targetTokens !== null ? targetTokens - baseTokens : null;

    const recentRuns = this.listRuns(20);
    const historyByTest = new Map<
      string,
      { testName: string; filePath: string; passedCount: number; failedCount: number }
    >();
    for (const run of recentRuns) {
      for (const item of run.items) {
        const entry = historyByTest.get(item.registryItemId) ?? {
          testName: item.testName,
          filePath: item.filePath,
          passedCount: 0,
          failedCount: 0,
        };
        if (item.status === 'passed') entry.passedCount += 1;
        if (item.status === 'failed' || item.status === 'timeout') entry.failedCount += 1;
        historyByTest.set(item.registryItemId, entry);
      }
    }

    const flakyTests: FlakyTestEntry[] = [];
    for (const [registryItemId, stats] of historyByTest.entries()) {
      if (stats.passedCount > 0 && stats.failedCount > 0) {
        flakyTests.push({
          registryItemId,
          ...stats,
        });
      }
    }

    return {
      baseRunId,
      targetRunId,
      configMismatch: configWarnings.length > 0,
      configWarnings,
      newFailures,
      fixedFailures,
      persistentFailures,
      transitions,
      durationDeltaMs: configWarnings.length ? null : target.summary.durationMs - base.summary.durationMs,
      tokenDelta: configWarnings.length ? null : tokenDelta,
      flakyTests,
    };
  }
}
