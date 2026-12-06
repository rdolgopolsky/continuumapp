import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  FlaskConical,
  History,
  Play,
  RefreshCw,
  Settings,
  Square,
  TestTube2,
} from 'lucide-react';
import type {
  BenchmarkScenario,
  EnvironmentSnapshot,
  LogEntry,
  ProfileDefinition,
  RunRecord,
  TestCenterSettings,
  TestRegistrySnapshot,
  TestStatus,
} from '../shared/types';
import { initializeSession, subscribeEvents, testCenterApi } from './api';
import { BenchmarksPanel } from './components/BenchmarksPanel';
import { EnvironmentPanel } from './components/EnvironmentPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { ProfilesBar } from './components/ProfilesBar';
import { RunMonitor } from './components/RunMonitor';
import { SettingsPanel } from './components/SettingsPanel';
import { TestExplorer } from './components/TestExplorer';

type TabId = 'runner' | 'environment' | 'benchmarks' | 'history' | 'settings';

export function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('runner');

  const [registry, setRegistry] = useState<TestRegistrySnapshot | null>(null);
  const [environment, setEnvironment] = useState<EnvironmentSnapshot | null>(null);
  const [profiles, setProfiles] = useState<ProfileDefinition[]>([]);
  const [benchmarks, setBenchmarks] = useState<BenchmarkScenario[]>([]);
  const [settings, setSettings] = useState<TestCenterSettings | null>(null);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [activeRun, setActiveRun] = useState<RunRecord | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [activeProfileId, setActiveProfileId] = useState<string>('quick-check');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [repeatCount, setRepeatCount] = useState<number>(1);
  const [loadingEnv, setLoadingEnv] = useState<boolean>(false);
  const [loadingRegistry, setLoadingRegistry] = useState(false);

  const loadAll = useCallback(async () => {
    const [{ registry: reg, profiles: profs }, env, bench, cfg, runList] = await Promise.all([
      testCenterApi.refreshRegistry(),
      testCenterApi.getEnvironment(),
      testCenterApi.getBenchmarks(),
      testCenterApi.getSettings(),
      testCenterApi.listRuns(50),
    ]);
    setRegistry(reg);
    setEnvironment(env);
    setProfiles(profs);
    setBenchmarks(bench);
    setSettings(cfg);
    setRepeatCount(cfg.repeatCount);
    setRuns(runList);
    if (runList[0]) {
      setActiveRun((prev) => prev ?? runList[0]);
    }
    const quick = profs.find((p) => p.id === 'quick-check');
    if (quick) {
      setSelectedIds(new Set(quick.itemIds));
    }
  }, []);

  useEffect(() => {
    let stopEvents: (() => void) | undefined;
    void (async () => {
      try {
        await initializeSession();
        await loadAll();
        setReady(true);
        stopEvents = subscribeEvents((event) => {
          if (event.type === 'run-updated') {
            setActiveRun(event.run);
            setRuns((prev) => {
              const filtered = prev.filter((r) => r.id !== event.run.id);
              return [event.run, ...filtered];
            });
          } else if (event.type === 'item-updated') {
            setActiveRun((prev) => {
              if (!prev || prev.id !== event.runId) return prev;
              const nextItems = prev.items.map((item) =>
                item.id === event.item.id ? event.item : item
              );
              return { ...prev, items: nextItems };
            });
            void testCenterApi.getRun(event.runId).then((fresh) => {
              setActiveRun((curr) => (curr && curr.id === fresh.id ? fresh : curr));
            });
          } else if (event.type === 'log') {
            setLogs((prev) => [...prev.slice(-800), event.entry]);
          } else if (event.type === 'environment-updated') {
            setEnvironment(event.environment);
          }
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      stopEvents?.();
    };
  }, [loadAll]);

  const busy = activeRun?.status === 'running';

  const statusByItemId = useMemo(() => {
    const map = new Map<string, TestStatus>();
    if (!activeRun) return map;
    for (const item of activeRun.items) {
      map.set(item.registryItemId, item.status);
    }
    return map;
  }, [activeRun]);

  const refreshEnvironment = async () => {
    setLoadingEnv(true);
    try {
      setEnvironment(await testCenterApi.getEnvironment());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingEnv(false);
    }
  };

  const refreshRegistry = async () => {
    setLoadingRegistry(true);
    try {
      const result = await testCenterApi.refreshRegistry();
      setRegistry(result.registry);
      setProfiles(result.profiles);
      const profile = result.profiles.find((entry) => entry.id === activeProfileId && entry.id !== 'custom-selection');
      if (profile) {
        setSelectedIds(new Set(profile.itemIds));
      } else {
        const available = new Set(result.registry.categories.flatMap(({ files }) => files.flatMap(({ tests }) => tests.map(({ id }) => id))));
        setSelectedIds((previous) => new Set([...previous].filter((id) => available.has(id))));
        setActiveProfileId('custom-selection');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingRegistry(false);
    }
  };

  const handleToggleIds = (ids: string[], checked: boolean) => {
    setActiveProfileId('custom-selection');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleSelectProfile = (profile: ProfileDefinition) => {
    setActiveProfileId(profile.id);
    if (profile.id !== 'custom-selection') {
      setSelectedIds(new Set(profile.itemIds));
    }
  };

  const handleRun = async (itemIds: string[], label: string, profileId?: string | null, repeats = repeatCount) => {
    setError(null);
    setNotice(null);
    try {
      const { environment: checked, embeddingAvailable, embeddingPort, models, available, blocked } = await testCenterApi.preflight(itemIds);
      setEnvironment(checked);
      const modelInfo = models.map(({ model, capabilities }) =>
        model + (capabilities.length ? ' (' + capabilities.join(', ') + ')' : '')).join(', ');
      const blockedCount = blocked.reduce((sum, item) => sum + item.count, 0);
      const summary = [
        'Ollama ' + (checked.ollamaVersion ?? 'недоступна'),
        'Обрана модель ' + checked.selectedModel + ' ' + (checked.selectedModelInfo ? 'доступна' : 'недоступна'),
        'Вимоги сценаріїв ' + (modelInfo || 'без генеративної моделі'),
        'EmbeddingGemma на порту ' + embeddingPort + ' ' + (embeddingAvailable ? 'доступна' : 'недоступна'),
        'Electron ' + (checked.electronAvailable ? 'доступний' : 'недоступний'),
        'Chromium ' + (checked.chromiumAvailable ? 'доступний' : 'недоступний'),
        'Доступно ' + available + ', потенційно заблоковано ' + blockedCount,
      ].join(' · ');
      setNotice(summary);
      if (blockedCount && (!available || !window.confirm(summary + '\n\n' +
        blocked.map(item => item.reason + ' (' + item.count + ')').join('\n') +
        '\n\nВиконати доступні сценарії?'))) {
        setNotice(summary + '. ' + blocked.map(item => item.reason + ' (' + item.count + ')').join(' '));
        return;
      }
      const run = await testCenterApi.startRun({
        itemIds,
        profileId: profileId ?? activeProfileId,
        profileName: label,
        repeatCount: repeats,
      });
      setActiveRun(run);
      setRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
      setTab('runner');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopyReport = async (runId: string) => {
    try {
      const report = await testCenterApi.getReport(runId);
      await navigator.clipboard.writeText(report.markdown);
      setNotice('Компактний звіт для AI скопійовано в буфер обміну.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportReport = async (runId: string, format: 'md' | 'json') => {
    try {
      const report = await testCenterApi.getReport(runId);
      const content = format === 'md' ? report.markdown : report.json;
      const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json;charset=utf-8';
      const blob = new Blob([content], { type: mime });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = format === 'md' ? `TEST_REPORT_${runId}.md` : `TEST_REPORT_${runId}.json`;
      link.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenResultsDir = async (runId: string) => {
    try {
      const res = await testCenterApi.openResultsDir(runId);
      setNotice(`Каталог результатів: ${res.path}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const themeClass = settings?.theme === 'light' ? 'tc-shell tc-shell--light' : 'tc-shell';

  if (!ready && error) {
    return (
      <div className={themeClass}>
        <div className="tc-content">
          <div className="tc-alert">{error}</div>
        </div>
      </div>
    );
  }

  return (
    <div className={themeClass}>
      <aside className="tc-sidebar">
        <div className="tc-brand">
          <div className="tc-brand__mark">
            <TestTube2 size={18} />
          </div>
          <div>
            <strong className="tc-brand__title">Test Center</strong>
            <span className="tc-brand__sub">Continuum QA</span>
          </div>
        </div>

        <nav className="tc-nav">
          <button
            type="button"
            className={tab === 'runner' ? 'tc-nav__item tc-nav__item--active' : 'tc-nav__item'}
            onClick={() => setTab('runner')}
          >
            <Activity size={16} />
            <span>Тести та запуск</span>
          </button>
          <button
            type="button"
            className={tab === 'environment' ? 'tc-nav__item tc-nav__item--active' : 'tc-nav__item'}
            onClick={() => setTab('environment')}
          >
            <Cpu size={16} />
            <span>Середовище</span>
          </button>
          <button
            type="button"
            className={tab === 'benchmarks' ? 'tc-nav__item tc-nav__item--active' : 'tc-nav__item'}
            onClick={() => setTab('benchmarks')}
          >
            <FlaskConical size={16} />
            <span>Бенчмарки</span>
          </button>
          <button
            type="button"
            className={tab === 'history' ? 'tc-nav__item tc-nav__item--active' : 'tc-nav__item'}
            onClick={() => setTab('history')}
          >
            <History size={16} />
            <span>Історія та звіти</span>
          </button>
          <button
            type="button"
            className={tab === 'settings' ? 'tc-nav__item tc-nav__item--active' : 'tc-nav__item'}
            onClick={() => setTab('settings')}
          >
            <Settings size={16} />
            <span>Налаштування</span>
          </button>
        </nav>

        {environment && (
          <div className="tc-sidebar__env">
            <div className="tc-sidebar__row">
              <span>Ollama</span>
              <span className={environment.ollamaOnline ? 'tc-badge tc-badge--passed' : 'tc-badge tc-badge--blocked'}>
                {environment.ollamaOnline ? 'online' : 'offline'}
              </span>
            </div>
            <div className="tc-sidebar__row">
              <span>Chromium</span>
              <span>{environment.chromiumAvailable ? 'OK' : 'немає'}</span>
            </div>
            <div className="tc-sidebar__row">
              <span>Git</span>
              <span className="tc-mono">
                {environment.gitBranch ?? '—'}@{environment.gitHead ?? '—'}
              </span>
            </div>
          </div>
        )}
      </aside>

      <main className="tc-main">
        <header className="tc-topbar">
          <div className="tc-topbar__title">
            <span>Continuum Test Center</span>
            {environment?.blockers.some((b) => b.severity === 'error' || b.affectedCount > 0) && (
              <span className="tc-badge tc-badge--blocked">
                Обмеження середовища: {environment.blockers.length}
              </span>
            )}
          </div>

          <div className="tc-topbar__actions">
            <label className="tc-tags">
              <span className="tc-muted">Повторів:</span>
              <input
                type="number"
                min={1}
                max={20}
                value={repeatCount}
                onChange={(event) =>
                  setRepeatCount(Math.max(1, Math.min(20, Number(event.target.value) || 1)))
                }
                style={{ width: 64 }}
              />
            </label>

            <button
              type="button"
              className="tc-btn"
              onClick={() => void refreshRegistry()}
              disabled={!ready || loadingRegistry}
            >
              <RefreshCw size={14} />
              <span>Оновити реєстр</span>
            </button>

            {busy && activeRun ? (
              <button
                type="button"
                className="tc-btn tc-btn--danger"
                onClick={() => void testCenterApi.cancelRun(activeRun.id)}
              >
                <Square size={14} />
                <span>Скасувати</span>
              </button>
            ) : (
              <button
                type="button"
                className="tc-btn tc-btn--primary"
                disabled={selectedIds.size === 0 || !ready}
                onClick={() => {
                  const prof = profiles.find((p) => p.id === activeProfileId);
                  void handleRun(
                    Array.from(selectedIds),
                    prof?.name ?? 'Користувацький вибір',
                    activeProfileId
                  );
                }}
              >
                <Play size={14} />
                <span>Запустити вибране ({selectedIds.size})</span>
              </button>
            )}
          </div>
        </header>

        <div className="tc-content">
          {error && (
            <div className="tc-alert">
              <span>{error}</span>
              <button type="button" className="tc-btn tc-btn--sm" onClick={() => setError(null)}>
                Закрити
              </button>
            </div>
          )}

          {notice && (
            <div className="tc-alert tc-alert--warn">
              <span>{notice}</span>
              <button type="button" className="tc-btn tc-btn--sm" onClick={() => setNotice(null)}>
                ОК
              </button>
            </div>
          )}

          {tab === 'runner' && (
            <>
              <ProfilesBar
                profiles={profiles}
                activeProfileId={activeProfileId}
                selectedCount={selectedIds.size}
                busy={busy || loadingRegistry}
                onSelectProfile={handleSelectProfile}
                onRunRecommended={(profile) => void handleRun(profile.itemIds, profile.name, profile.id, 1)}
                onSaveProfile={async (name, description) => {
                  const saved = await testCenterApi.saveProfile({
                    name,
                    description,
                    itemIds: Array.from(selectedIds),
                  });
                  const updated = await testCenterApi.getProfiles();
                  setProfiles(updated);
                  setActiveProfileId(saved.id);
                }}
                onDeleteProfile={async (id) => {
                  await testCenterApi.deleteProfile(id);
                  const updated = await testCenterApi.getProfiles();
                  setProfiles(updated);
                  if (activeProfileId === id) setActiveProfileId('custom-selection');
                }}
              />

              <div className="tc-workspace">
                <TestExplorer
                  registry={registry}
                  selectedIds={selectedIds}
                  statusByItemId={statusByItemId}
                  busy={busy}
                  onToggleIds={handleToggleIds}
                  onRunIds={(ids, label) => void handleRun(ids, label, 'custom-selection')}
                />

                <RunMonitor
                  run={activeRun}
                  logs={logs}
                  onCancel={(runId) => void testCenterApi.cancelRun(runId)}
                  onRetryFailed={(runId) =>
                    void testCenterApi.retryFailed(runId, repeatCount).then((run) => {
                      setActiveRun(run);
                      setRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
                    }).catch(err => setError(err instanceof Error ? err.message : String(err)))
                  }
                  onCopyReport={(runId) => void handleCopyReport(runId)}
                  onExportReport={(runId, format) => void handleExportReport(runId, format)}
                  onOpenResultsDir={(runId) => void handleOpenResultsDir(runId)}
                />
              </div>
            </>
          )}

          {tab === 'environment' && (
            <EnvironmentPanel
              environment={environment}
              loading={loadingEnv}
              onRefresh={() => void refreshEnvironment()}
            />
          )}

          {tab === 'benchmarks' && (
            <BenchmarksPanel
              benchmarks={benchmarks}
              busy={busy}
              onSaveBenchmark={async (scenario) => {
                await testCenterApi.saveBenchmark(scenario);
                const [nextBench] = await Promise.all([
                  testCenterApi.getBenchmarks(),
                  refreshRegistry(),
                ]);
                setBenchmarks(nextBench);
                setNotice('Сценарій бенчмарку збережено у репозиторії.');
              }}
              onDeleteBenchmark={async (id) => {
                await testCenterApi.deleteBenchmark(id);
                const [nextBench] = await Promise.all([
                  testCenterApi.getBenchmarks(),
                  refreshRegistry(),
                ]);
                setBenchmarks(nextBench);
              }}
              onRunBenchmark={(id, name) =>
                void handleRun([`benchmark:${id}::run`], `Бенчмарк: ${name}`, 'practical-benchmarks')
              }
            />
          )}

          {tab === 'history' && (
            <HistoryPanel
              runs={runs}
              onSelectRun={(run) => {
                setActiveRun(run);
                setTab('runner');
              }}
              onCompare={(baseId, targetId) => testCenterApi.compareRuns(baseId, targetId)}
              onCopyReport={(runId) => void handleCopyReport(runId)}
              onExportReport={(runId, format) => void handleExportReport(runId, format)}
              onOpenResultsDir={(runId) => void handleOpenResultsDir(runId)}
            />
          )}

          {tab === 'settings' && settings && (
            <SettingsPanel
              settings={settings}
              environment={environment}
              onSave={async (next) => {
                const saved = await testCenterApi.saveSettings(next);
                setSettings(saved);
                setRepeatCount(saved.repeatCount);
                const env = await testCenterApi.getEnvironment();
                setEnvironment(env);
                setNotice('Налаштування Test Center збережено.');
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}
