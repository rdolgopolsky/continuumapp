import { useState } from 'react';
import { Play, Plus, Save, Trash2 } from 'lucide-react';
import type { BenchmarkScenario } from '../../shared/types';

interface BenchmarksPanelProps {
  benchmarks: BenchmarkScenario[];
  busy: boolean;
  onSaveBenchmark: (scenario: Omit<BenchmarkScenario, 'updatedAt'>) => Promise<void>;
  onDeleteBenchmark: (id: string) => Promise<void>;
  onRunBenchmark: (id: string, name: string) => void;
}

export function BenchmarksPanel(props: BenchmarksPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(props.benchmarks[0]?.id ?? '');
  const active = props.benchmarks.find((b) => b.id === selectedId) ?? props.benchmarks[0] ?? null;

  const [draftId, setDraftId] = useState(active?.id ?? 'custom-benchmark');
  const [name, setName] = useState(active?.name ?? '');
  const [description, setDescription] = useState(active?.description ?? '');
  const [prompt, setPrompt] = useState(active?.prompt ?? '');
  const [model, setModel] = useState(active?.model ?? 'qwen3.5:9b');
  const [maxTaskTokens, setMaxTaskTokens] = useState(active?.limits.maxTaskTokens ?? 240_000);
  const [maxTaskSeconds, setMaxTaskSeconds] = useState(active?.limits.maxTaskSeconds ?? 1140);
  const [criteriaText, setCriteriaText] = useState(
    (active?.acceptanceCriteria ?? []).join('\n')
  );

  const loadScenario = (scenario: BenchmarkScenario) => {
    setSelectedId(scenario.id);
    setDraftId(scenario.id);
    setName(scenario.name);
    setDescription(scenario.description);
    setPrompt(scenario.prompt);
    setModel(scenario.model);
    setMaxTaskTokens(scenario.limits.maxTaskTokens);
    setMaxTaskSeconds(scenario.limits.maxTaskSeconds);
    setCriteriaText(scenario.acceptanceCriteria.join('\n'));
  };

  const handleSave = async () => {
    if (!active) return;
    const criteria = criteriaText
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean);
    await props.onSaveBenchmark({
      ...active,
      id: draftId.trim() || active.id,
      name: name.trim() || active.name,
      description: description.trim(),
      prompt: prompt.trim() || active.prompt,
      model: model.trim() || active.model,
      limits: {
        ...active.limits,
        maxTaskTokens: Number(maxTaskTokens) || 240_000,
        maxTaskSeconds: Number(maxTaskSeconds) || 1140,
      },
      acceptanceCriteria: criteria.length > 0 ? criteria : active.acceptanceCriteria,
    });
  };

  const handleCreateCopy = () => {
    if (!active) return;
    const nextId = `bench-${Date.now().toString(36)}`;
    setSelectedId(active.id);
    setDraftId(nextId);
    setName(`${active.name} (копія)`);
  };

  return (
    <div className="tc-workspace">
      <div className="tc-card">
        <div className="tc-card__head">
          <h2 className="tc-card__title">Сценарії практичних бенчмарків</h2>
          <button type="button" className="tc-btn tc-btn--sm" onClick={handleCreateCopy} disabled={!active}>
            <Plus size={13} />
            <span>Новий на основі вибраного</span>
          </button>
        </div>

        <div className="tc-run-list">
          {props.benchmarks.map((scenario) => (
            <div
              key={scenario.id}
              className={
                active?.id === scenario.id ? 'tc-run-item tc-run-item--selected' : 'tc-run-item'
              }
              onClick={() => loadScenario(scenario)}
            >
              <div className="tc-card__head">
                <strong>{scenario.name}</strong>
                <div className="tc-tags">
                  <span className="tc-tag">{scenario.model}</span>
                  <button
                    type="button"
                    className="tc-btn tc-btn--primary tc-btn--sm"
                    disabled={props.busy}
                    onClick={(event) => {
                      event.stopPropagation();
                      props.onRunBenchmark(scenario.id, scenario.name);
                    }}
                  >
                    <Play size={12} />
                    <span>Запустити</span>
                  </button>
                </div>
              </div>
              <small className="tc-muted">{scenario.description}</small>
              <small className="tc-mono tc-muted">
                Перевірок: {scenario.checks.length} · Файлів проєкту: {scenario.starterFiles.length}
              </small>
            </div>
          ))}
        </div>
      </div>

      {active && (
        <div className="tc-card">
          <div className="tc-card__head">
            <h2 className="tc-card__title">Параметри сценарію</h2>
            <div className="tc-toolbar">
              <button
                type="button"
                className="tc-btn tc-btn--primary tc-btn--sm"
                onClick={() => void handleSave()}
              >
                <Save size={13} />
                <span>Зберегти в репозиторій</span>
              </button>
              {active.id !== 'block-puzzle' && (
                <button
                  type="button"
                  className="tc-btn tc-btn--danger tc-btn--sm"
                  onClick={() => void props.onDeleteBenchmark(active.id)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="tc-grid-2">
            <label className="tc-field">
              <span className="tc-field__label">ID файлу (slug)</span>
              <input value={draftId} onChange={(event) => setDraftId(event.target.value)} />
            </label>
            <label className="tc-field">
              <span className="tc-field__label">Назва</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="tc-field">
              <span className="tc-field__label">Модель</span>
              <input value={model} onChange={(event) => setModel(event.target.value)} />
            </label>
            <label className="tc-field">
              <span className="tc-field__label">Ліміт токенів / секунд</span>
              <div className="tc-toolbar">
                <input
                  type="number"
                  value={maxTaskTokens}
                  onChange={(event) => setMaxTaskTokens(Number(event.target.value))}
                />
                <input
                  type="number"
                  value={maxTaskSeconds}
                  onChange={(event) => setMaxTaskSeconds(Number(event.target.value))}
                />
              </div>
            </label>
          </div>

          <label className="tc-field">
            <span className="tc-field__label">Опис</span>
            <input value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>

          <label className="tc-field">
            <span className="tc-field__label">Оригінальний промпт</span>
            <textarea rows={5} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
          </label>

          <label className="tc-field">
            <span className="tc-field__label">Критерії приймання (по одному на рядок)</span>
            <textarea
              rows={4}
              value={criteriaText}
              onChange={(event) => setCriteriaText(event.target.value)}
            />
          </label>

          <div className="tc-kv">
            <div className="tc-kv__row">
              <span className="tc-kv__key">Дозволені інструменти</span>
              <span className="tc-mono">{active.allowedTools.join(', ')}</span>
            </div>
            <div className="tc-kv__row">
              <span className="tc-kv__key">Автоматизовані перевірки результату</span>
              <span>{active.checks.map((c) => c.title).join(' · ')}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
