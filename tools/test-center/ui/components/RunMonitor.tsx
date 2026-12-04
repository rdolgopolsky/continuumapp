import { useState } from 'react';
import { Copy, Download, FolderOpen, RotateCcw, Square } from 'lucide-react';
import type { LogEntry, RunItemRecord, RunRecord } from '../../shared/types';

interface RunMonitorProps {
  run: RunRecord | null;
  logs: LogEntry[];
  onCancel: (runId: string) => void;
  onRetryFailed: (runId: string) => void;
  onCopyReport: (runId: string) => void;
  onExportReport: (runId: string, format: 'md' | 'json') => void;
  onOpenResultsDir: (runId: string) => void;
}

function fmtDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms} мс`;
  return `${(ms / 1000).toFixed(2)} с`;
}

function fmtMetric(value: number | null, suffix = ''): string {
  if (value === null) return '—';
  return `${value}${suffix}`;
}

export function RunMonitor(props: RunMonitorProps) {
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<'all' | 'stdout' | 'stderr' | 'system'>('all');
  const [logSearch, setLogSearch] = useState('');

  const run = props.run;
  if (!run) {
    return (
      <div className="tc-card">
        <h2 className="tc-card__title">Монітор виконання</h2>
        <p className="tc-muted">
          Оберіть профіль або окремі тести ліворуч і натисніть «Запустити вибране».
        </p>
      </div>
    );
  }

  const finishedCount =
    run.summary.passed +
    run.summary.failed +
    run.summary.skipped +
    run.summary.cancelled +
    run.summary.timeout +
    run.summary.blocked;
  const percent = run.summary.total > 0 ? Math.round((finishedCount / run.summary.total) * 100) : 0;

  const selectedItem: RunItemRecord | null =
    run.items.find((item) => item.id === selectedItemId) ??
    run.items.find((item) => item.status === 'failed' || item.status === 'timeout') ??
    run.items[0] ??
    null;

  const filteredLogs = props.logs.filter((entry) => {
    if (entry.runId !== run.id) return false;
    if (streamFilter !== 'all' && entry.stream !== streamFilter) return false;
    if (logSearch.trim() && !entry.text.toLowerCase().includes(logSearch.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const canRetry = run.status !== 'running' && (run.summary.failed > 0 || run.summary.timeout > 0);

  return (
    <div className="tc-card">
      <div className="tc-card__head">
        <div>
          <h2 className="tc-card__title">
            Запуск <span className="tc-mono">{run.id}</span>
          </h2>
          <small className="tc-muted">
            {run.profileName} · тривалість {fmtDuration(run.summary.durationMs)}
          </small>
        </div>
        <div className="tc-toolbar">
          <span className={`tc-badge tc-badge--${run.status}`}>{run.status}</span>
          {run.status === 'running' && (
            <button
              type="button"
              className="tc-btn tc-btn--danger tc-btn--sm"
              onClick={() => props.onCancel(run.id)}
            >
              <Square size={12} />
              <span>Скасувати</span>
            </button>
          )}
          {canRetry && (
            <button
              type="button"
              className="tc-btn tc-btn--sm"
              onClick={() => props.onRetryFailed(run.id)}
            >
              <RotateCcw size={12} />
              <span>Повторити невдалі</span>
            </button>
          )}
        </div>
      </div>

      <div className="tc-progress">
        <div className="tc-progress__bar" style={{ width: `${percent}%` }} />
      </div>

      <div className="tc-stats">
        <span className="tc-stat">Всього: {run.summary.total}</span>
        <span className="tc-stat">queued: {run.summary.queued}</span>
        <span className="tc-stat">running: {run.summary.running}</span>
        <span className="tc-stat">passed: {run.summary.passed}</span>
        <span className="tc-stat">failed: {run.summary.failed}</span>
        <span className="tc-stat">skipped: {run.summary.skipped}</span>
        <span className="tc-stat">blocked: {run.summary.blocked}</span>
        <span className="tc-stat">timeout: {run.summary.timeout}</span>
        <span className="tc-stat">cancelled: {run.summary.cancelled}</span>
      </div>

      <div className="tc-run-list">
        {run.items.map((item) => (
          <div
            key={item.id}
            className={
              selectedItem?.id === item.id ? 'tc-run-item tc-run-item--selected' : 'tc-run-item'
            }
            onClick={() => setSelectedItemId(item.id)}
          >
            <div className="tc-card__head">
              <strong>{item.testName}</strong>
              <div className="tc-tags">
                <span className="tc-tag">{fmtDuration(item.durationMs)}</span>
                <span className={`tc-badge tc-badge--${item.status}`}>{item.status}</span>
              </div>
            </div>
            <small className="tc-mono tc-muted">{item.filePath}</small>
            {item.reason && <small className="tc-muted">{item.reason}</small>}
          </div>
        ))}
      </div>

      {selectedItem && (
        <div className="tc-card">
          <div className="tc-card__head">
            <h3 className="tc-card__title">Деталі та телеметрія</h3>
            <span className={`tc-badge tc-badge--${selectedItem.status}`}>{selectedItem.status}</span>
          </div>

          <div className="tc-grid-2">
            <div className="tc-kv">
              <div className="tc-kv__row">
                <span className="tc-kv__key">Код завершення</span>
                <span>{selectedItem.exitCode ?? '—'}</span>
              </div>
              <div className="tc-kv__row">
                <span className="tc-kv__key">Тривалість</span>
                <span>{fmtDuration(selectedItem.durationMs)}</span>
              </div>
              <div className="tc-kv__row">
                <span className="tc-kv__key">Токени (вхід / вихід / всього)</span>
                <span>
                  {fmtMetric(selectedItem.telemetry.promptTokens)} /{' '}
                  {fmtMetric(selectedItem.telemetry.outputTokens)} /{' '}
                  {fmtMetric(selectedItem.telemetry.totalTokens)}
                </span>
              </div>
              <div className="tc-kv__row">
                <span className="tc-kv__key">Виклики моделі / інструментів</span>
                <span>
                  {fmtMetric(selectedItem.telemetry.modelCalls)} /{' '}
                  {fmtMetric(selectedItem.telemetry.toolCalls)}
                </span>
              </div>
            </div>

            <div className="tc-kv">
              <div className="tc-kv__row">
                <span className="tc-kv__key">Повтори / Ескалації</span>
                <span>
                  {fmtMetric(selectedItem.telemetry.retries)} /{' '}
                  {fmtMetric(selectedItem.telemetry.escalations)}
                </span>
              </div>
              <div className="tc-kv__row">
                <span className="tc-kv__key">Чекпоінти / Стискання</span>
                <span>
                  {fmtMetric(selectedItem.telemetry.checkpoints)} /{' '}
                  {fmtMetric(selectedItem.telemetry.compactions)}
                </span>
              </div>
              <div className="tc-kv__row">
                <span className="tc-kv__key">RAM / VRAM</span>
                <span>
                  {fmtMetric(selectedItem.telemetry.ramMb, ' МБ')} /{' '}
                  {fmtMetric(selectedItem.telemetry.vramMb, ' МБ')}
                </span>
              </div>
              <div className="tc-kv__row">
                <span className="tc-kv__key">Використані навички</span>
                <span>
                  {selectedItem.telemetry.skillsUsed.length > 0
                    ? selectedItem.telemetry.skillsUsed.join(', ')
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {selectedItem.error && (
            <div className="tc-error-box">
              <strong>{selectedItem.error.message}</strong>
              {selectedItem.error.file && (
                <span className="tc-mono">
                  {selectedItem.error.file}
                  {selectedItem.error.line !== null ? `:${selectedItem.error.line}` : ''}
                </span>
              )}
              {(selectedItem.error.expected !== null || selectedItem.error.actual !== null) && (
                <div>
                  <div>Очікувалось: {selectedItem.error.expected ?? '—'}</div>
                  <div>Отримано: {selectedItem.error.actual ?? '—'}</div>
                </div>
              )}
              {selectedItem.error.stack && <pre>{selectedItem.error.stack}</pre>}
            </div>
          )}

          {selectedItem.benchmarkChecks.length > 0 && (
            <div className="tc-kv">
              {selectedItem.benchmarkChecks.map((check) => (
                <div key={check.id} className="tc-kv__row">
                  <span>{check.title}</span>
                  <span className={check.passed ? 'tc-badge tc-badge--passed' : 'tc-badge tc-badge--failed'}>
                    {check.passed ? 'passed' : 'failed'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {selectedItem.artifacts.length > 0 && (
            <div className="tc-artifacts">
              {selectedItem.artifacts.map((artifact) => {
                const href = `/api/artifacts/${encodeURIComponent(run.id)}/${artifact.relativePath}`;
                if (artifact.kind === 'screenshot') {
                  return (
                    <a key={artifact.relativePath} href={href} target="_blank" rel="noreferrer">
                      <img src={href} alt={artifact.name} className="tc-artifact-img" />
                    </a>
                  );
                }
                return (
                  <a
                    key={artifact.relativePath}
                    href={href}
                    download={artifact.name}
                    className="tc-btn tc-btn--sm"
                  >
                    <Download size={12} />
                    <span>{artifact.name}</span>
                  </a>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="tc-card__head">
        <h3 className="tc-card__title">Жива консоль</h3>
        <div className="tc-toolbar">
          <select
            value={streamFilter}
            onChange={(event) =>
              setStreamFilter(event.target.value as 'all' | 'stdout' | 'stderr' | 'system')
            }
          >
            <option value="all">Усі потоки</option>
            <option value="stdout">stdout</option>
            <option value="stderr">stderr</option>
            <option value="system">system</option>
          </select>
          <input
            type="search"
            placeholder="Фільтр журналу..."
            value={logSearch}
            onChange={(event) => setLogSearch(event.target.value)}
          />
        </div>
      </div>

      <div className="tc-console">
        {filteredLogs.length === 0 ? (
          <span className="tc-muted">Записи журналу для поточного фільтра відсутні.</span>
        ) : (
          filteredLogs.slice(-300).map((entry) => (
            <div key={entry.id} className={`tc-console__line tc-console__line--${entry.stream}`}>
              [{entry.stream}] {entry.text}
            </div>
          ))
        )}
      </div>

      {run.status !== 'running' && (
        <div className="tc-toolbar">
          <button
            type="button"
            className="tc-btn tc-btn--primary tc-btn--sm"
            onClick={() => props.onCopyReport(run.id)}
          >
            <Copy size={13} />
            <span>Копіювати звіт для AI</span>
          </button>
          <button
            type="button"
            className="tc-btn tc-btn--sm"
            onClick={() => props.onExportReport(run.id, 'md')}
          >
            <Download size={13} />
            <span>Експортувати Markdown</span>
          </button>
          <button
            type="button"
            className="tc-btn tc-btn--sm"
            onClick={() => props.onExportReport(run.id, 'json')}
          >
            <Download size={13} />
            <span>Експортувати JSON</span>
          </button>
          <button
            type="button"
            className="tc-btn tc-btn--sm"
            onClick={() => props.onOpenResultsDir(run.id)}
          >
            <FolderOpen size={13} />
            <span>Відкрити каталог результатів</span>
          </button>
        </div>
      )}
    </div>
  );
}
