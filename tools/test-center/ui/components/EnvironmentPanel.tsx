import { RefreshCw } from 'lucide-react';
import type { EnvironmentSnapshot } from '../../shared/types';

interface EnvironmentPanelProps {
  environment: EnvironmentSnapshot | null;
  loading: boolean;
  onRefresh: () => void;
}

export function EnvironmentPanel(props: EnvironmentPanelProps) {
  const env = props.environment;
  if (!env) {
    return (
      <div className="tc-card">
        <p className="tc-muted">Отримання відомостей про середовище...</p>
      </div>
    );
  }

  return (
    <div className="tc-card">
      <div className="tc-card__head">
        <h2 className="tc-card__title">Інспекція середовища</h2>
        <button type="button" className="tc-btn tc-btn--sm" onClick={props.onRefresh} disabled={props.loading}>
          <RefreshCw size={13} />
          <span>Оновити</span>
        </button>
      </div>

      {env.blockers.map((blocker) => (
        <div
          key={blocker.code}
          className={blocker.severity === 'error' ? 'tc-alert' : 'tc-alert tc-alert--warn'}
        >
          <span>{blocker.message}</span>
          {blocker.affectedCount > 0 && (
            <span className="tc-tag">Впливає на тестів: {blocker.affectedCount}</span>
          )}
        </div>
      ))}

      <div className="tc-grid-2">
        <div className="tc-card">
          <h3 className="tc-card__title">Середовище виконання та Git</h3>
          <div className="tc-kv">
            <div className="tc-kv__row">
              <span className="tc-kv__key">Node.js / npm</span>
              <span className="tc-mono">{env.nodeVersion} / {env.npmVersion ?? 'немає'}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">node_modules / dist</span>
              <span>
                {env.nodeModulesPresent ? 'OK' : 'Відсутні'} / {env.distBuilt ? 'Зібрано' : 'Не зібрано'}
              </span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Electron</span>
              <span>{env.electronAvailable ? 'Доступний' : 'Відсутній'}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Chromium (Playwright)</span>
              <span>{env.chromiumAvailable ? 'Доступний' : 'Відсутній'}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Git branch / HEAD</span>
              <span className="tc-mono">{env.gitBranch ?? '—'} @ {env.gitHead ?? '—'}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Незакомічені зміни</span>
              <span>{env.gitDirty ? `Так (${env.gitChangedFiles.length})` : 'Чисто'}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Блокування continuum-local SQLite</span>
              <span>{env.continuumDbLocked ? 'Активні WAL/SHM' : 'Немає'}</span>
            </div>
          </div>
        </div>

        <div className="tc-card">
          <h3 className="tc-card__title">Ollama та мережеві порти</h3>
          <div className="tc-kv">
            <div className="tc-kv__row">
              <span className="tc-kv__key">Ollama статус</span>
              <span className={env.ollamaOnline ? 'tc-badge tc-badge--passed' : 'tc-badge tc-badge--blocked'}>
                {env.ollamaOnline ? `online (${env.ollamaVersion ?? ''})` : 'offline'}
              </span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Вибрана модель</span>
              <span className="tc-mono">{env.selectedModel}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Можливості моделі</span>
              <span>
                {env.selectedModelInfo?.capabilities.length
                  ? env.selectedModelInfo.capabilities.join(', ')
                  : '—'}
              </span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Контекст моделі</span>
              <span>{env.selectedModelInfo?.contextLength ?? '—'}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Встановлені моделі</span>
              <span>{env.ollamaModels.length > 0 ? env.ollamaModels.join(', ') : '—'}</span>
            </div>
            {env.ports.map((port) => (
              <div key={port.port} className="tc-kv__row">
                <span className="tc-kv__key">Порт {port.port} ({port.label})</span>
                <span>{port.inUse ? 'Зайнятий' : 'Вільний'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
