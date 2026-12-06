import { useState } from 'react';
import { Copy, Download, FolderOpen, GitCompare } from 'lucide-react';
import type { RunComparison, RunRecord } from '../../shared/types';

interface HistoryPanelProps {
  runs: RunRecord[];
  onSelectRun: (run: RunRecord) => void;
  onCompare: (baseRunId: string, targetRunId: string) => Promise<RunComparison>;
  onCopyReport: (runId: string) => void;
  onExportReport: (runId: string, format: 'md' | 'json') => void;
  onOpenResultsDir: (runId: string) => void;
}

export function HistoryPanel(props: HistoryPanelProps) {
  const [baseRunId, setBaseRunId] = useState(props.runs[1]?.id ?? props.runs[0]?.id ?? '');
  const [targetRunId, setTargetRunId] = useState(props.runs[0]?.id ?? '');
  const [comparison, setComparison] = useState<RunComparison | null>(null);

  const handleCompare = async () => {
    if (!baseRunId || !targetRunId) return;
    const result = await props.onCompare(baseRunId, targetRunId);
    setComparison(result);
  };

  return (
    <div className="tc-card">
      <div className="tc-card__head">
        <h2 className="tc-card__title">Історія тестових запусків та регресії</h2>
        <div className="tc-toolbar">
          <select value={baseRunId} onChange={(event) => setBaseRunId(event.target.value)}>
            <option value="">Базовий запуск...</option>
            {props.runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id} ({run.profileName})
              </option>
            ))}
          </select>
          <select value={targetRunId} onChange={(event) => setTargetRunId(event.target.value)}>
            <option value="">Цільовий запуск...</option>
            {props.runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id} ({run.profileName})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="tc-btn tc-btn--primary tc-btn--sm"
            disabled={!baseRunId || !targetRunId}
            onClick={() => void handleCompare()}
          >
            <GitCompare size={13} />
            <span>Порівняти</span>
          </button>
        </div>
      </div>

      {comparison && (
        <div className="tc-card">
          <h3 className="tc-card__title">Порівняння запусків</h3>
          {comparison.configMismatch && (
            <div className="tc-alert tc-alert--warn">
              <div>
                <strong>Попередження: конфігурації прогонів відрізняються.</strong>
                <ul>
                  {comparison.configWarnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="tc-stats">
            <span className="tc-stat">Нові помилки: {comparison.newFailures.length}</span>
            <span className="tc-stat">Пройшли після зміни коду: {comparison.fixedFailures.length}</span>
            <span className="tc-stat">Стабільні помилки: {comparison.persistentFailures.length}</span>
            <span className="tc-stat">
              Зміна тривалості: {comparison.durationDeltaMs === null ? '—' :
                (comparison.durationDeltaMs >= 0 ? '+' : '') + comparison.durationDeltaMs + ' мс'}
            </span>
            <span className="tc-stat">
              Зміна токенів:{' '}
              {comparison.tokenDelta === null
                ? '—'
                : `${comparison.tokenDelta >= 0 ? '+' : ''}${comparison.tokenDelta}`}
            </span>
            <span className="tc-stat">Нестабільні тести: {comparison.flakyTests.length}</span>
          </div>

          {comparison.newFailures.length > 0 && (
            <div>
              <strong>Нові помилки:</strong>
              <ul>
                {comparison.newFailures.map((item) => (
                  <li key={item.registryItemId}>
                    {item.filePath} :: {item.testName}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {comparison.fixedFailures.length > 0 && (
            <div>
              <strong>Виправлені:</strong>
              <ul>
                {comparison.fixedFailures.map((item) => (
                  <li key={item.registryItemId}>
                    {item.filePath} :: {item.testName}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {comparison.flakyTests.length > 0 && (
            <div>
              <strong>Нестабільні тести (за останніми прогонами):</strong>
              <ul>
                {comparison.flakyTests.map((flaky) => (
                  <li key={flaky.registryItemId}>
                    {flaky.filePath} :: {flaky.testName} (passed {flaky.passedCount}, failed{' '}
                    {flaky.failedCount})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <table className="tc-table">
        <thead>
          <tr>
            <th>Run ID</th>
            <th>Профіль</th>
            <th>Статус</th>
            <th>Підсумок</th>
            <th>Модель / Git</th>
            <th>Звіти та дії</th>
          </tr>
        </thead>
        <tbody>
          {props.runs.map((run) => (
            <tr key={run.id}>
              <td className="tc-mono">{run.id}</td>
              <td>{run.profileName}</td>
              <td>
                <span className={`tc-badge tc-badge--${run.status}`}>{run.status}</span>
              </td>
              <td>
                {run.summary.passed}/{run.summary.total} passed · {run.summary.failed} failed ·{' '}
                {run.summary.blocked} blocked
              </td>
              <td className="tc-mono">
                {run.environment.selectedModel} · {run.environment.gitHead ?? '—'}
              </td>
              <td>
                <div className="tc-toolbar">
                  <button
                    type="button"
                    className="tc-btn tc-btn--sm"
                    onClick={() => props.onSelectRun(run)}
                  >
                    Відкрити
                  </button>
                  <button
                    type="button"
                    className="tc-btn tc-btn--sm"
                    onClick={() => props.onCopyReport(run.id)}
                    title="Копіювати звіт для AI"
                  >
                    <Copy size={12} />
                  </button>
                  <button
                    type="button"
                    className="tc-btn tc-btn--sm"
                    onClick={() => props.onExportReport(run.id, 'md')}
                    title="Експортувати Markdown"
                  >
                    <Download size={12} />
                  </button>
                  <button
                    type="button"
                    className="tc-btn tc-btn--sm"
                    onClick={() => props.onOpenResultsDir(run.id)}
                    title="Відкрити каталог результатів"
                  >
                    <FolderOpen size={12} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
