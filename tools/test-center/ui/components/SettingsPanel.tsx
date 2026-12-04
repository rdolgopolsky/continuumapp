import { useState } from 'react';
import { Save } from 'lucide-react';
import type { EnvironmentSnapshot, TestCenterSettings } from '../../shared/types';

interface SettingsPanelProps {
  settings: TestCenterSettings;
  environment: EnvironmentSnapshot | null;
  onSave: (next: TestCenterSettings) => Promise<void>;
}

export function SettingsPanel(props: SettingsPanelProps) {
  const [draft, setDraft] = useState<TestCenterSettings>(props.settings);

  const models = props.environment?.ollamaModels ?? [];

  return (
    <div className="tc-card">
      <div className="tc-card__head">
        <h2 className="tc-card__title">Налаштування тестового середовища</h2>
        <button
          type="button"
          className="tc-btn tc-btn--primary tc-btn--sm"
          onClick={() => void props.onSave(draft)}
        >
          <Save size={13} />
          <span>Зберегти</span>
        </button>
      </div>

      <div className="tc-grid-2">
        <label className="tc-field">
          <span className="tc-field__label">Модель Ollama</span>
          {models.length > 0 ? (
            <select
              value={draft.selectedModel}
              onChange={(event) => setDraft({ ...draft, selectedModel: event.target.value })}
            >
              {models.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={draft.selectedModel}
              onChange={(event) => setDraft({ ...draft, selectedModel: event.target.value })}
            />
          )}
        </label>

        <label className="tc-field">
          <span className="tc-field__label">Тема оформлення</span>
          <select
            value={draft.theme}
            onChange={(event) =>
              setDraft({ ...draft, theme: event.target.value as 'dark' | 'light' })
            }
          >
            <option value="dark">Темна (Continuum Dark)</option>
            <option value="light">Світла (Continuum Light)</option>
          </select>
        </label>

        <label className="tc-field">
          <span className="tc-field__label">Таймаут тесту за замовчуванням (мс)</span>
          <input
            type="number"
            min={5000}
            max={3600000}
            value={draft.defaultTimeoutMs}
            onChange={(event) =>
              setDraft({ ...draft, defaultTimeoutMs: Number(event.target.value) || 180000 })
            }
          />
        </label>

        <label className="tc-field">
          <span className="tc-field__label">Повторень сценарію за замовчуванням</span>
          <input
            type="number"
            min={1}
            max={20}
            value={draft.repeatCount}
            onChange={(event) =>
              setDraft({ ...draft, repeatCount: Math.max(1, Math.min(20, Number(event.target.value) || 1)) })
            }
          />
        </label>
      </div>

      <label className="tc-checkbox-row">
        <input
          type="checkbox"
          checked={draft.enableLiveTests}
          onChange={(event) => setDraft({ ...draft, enableLiveTests: event.target.checked })}
        />
        <span>Дозволити live-тести з локальною Ollama (CONTINUUM_LIVE_TESTS=1)</span>
      </label>

      <label className="tc-checkbox-row">
        <input
          type="checkbox"
          checked={draft.serializeOllamaLive}
          onChange={(event) => setDraft({ ...draft, serializeOllamaLive: event.target.checked })}
        />
        <span>Виконувати ресурсоємні live-тести Ollama строго послідовно</span>
      </label>

      <label className="tc-checkbox-row">
        <input
          type="checkbox"
          checked={draft.enableWindowsBrowserTests}
          onChange={(event) =>
            setDraft({ ...draft, enableWindowsBrowserTests: event.target.checked })
          }
        />
        <span>Увімкнути браузерні live-перевірки Windows (CONTINUUM_WINDOWS_BROWSER_TESTS=1)</span>
      </label>

      <label className="tc-checkbox-row">
        <input
          type="checkbox"
          checked={draft.enableEmbedServer}
          onChange={(event) => setDraft({ ...draft, enableEmbedServer: event.target.checked })}
        />
        <span>Використовувати окремий локальний сервер embeddings (CONTINUUM_EMBED_SERVER=1)</span>
      </label>
    </div>
  );
}
