import { useState } from 'react';
import { ChevronDown, ChevronRight, Play } from 'lucide-react';
import type { TestCaseItem, TestCategory, TestDependency, TestRegistrySnapshot, TestStatus, TestType } from '../../shared/types';

const DEP_LABELS: Record<TestDependency, string> = {
  ollama: 'Ollama',
  electron: 'Electron',
  chromium: 'Chromium',
  embeddings: 'Embeddings',
  'windows-session': 'Windows',
};

const TYPE_LABELS: Record<TestType, string> = {
  static: 'Статична перевірка', unit: 'Unit', integration: 'Integration',
  'desktop-e2e': 'Desktop E2E', 'web-e2e': 'Web E2E', benchmark: 'Practical Benchmark',
};

function TestMetadataDetails({ test, categories }: { test: TestCaseItem; categories: Map<string, string> }) {
  const limits = test.resourceLimits;
  const rows = [
    ['Тип', test.testType ? TYPE_LABELS[test.testType] : test.kind],
    ['Категорії', (test.categories ?? [test.categoryId]).map((id) => categories.get(id) ?? id).join(', ')],
    ['Залежності', test.dependencies.map((dep) => DEP_LABELS[dep]).join(', ') || 'Немає'],
    ['Модель', test.model ?? (test.dependencies.includes('ollama') ? 'Вибрана в налаштуваннях' : 'Не потрібна')],
    ['Можливості моделі', (test.modelCapabilities ?? []).join(', ') || 'Без окремих вимог'],
    ['Таймаут', test.estimatedTimeoutMs / 1000 + ' с'],
    ['Процеси', limits?.workers ?? 1],
    ['Ліміт завдання', limits?.maxTaskTokens && limits.maxTaskTokens + ' токенів / ' + limits.maxTaskSeconds + ' с'],
    ['Ліміт ітерацій та інструментів', limits?.maxIterations && limits.maxIterations + ' / ' + limits.maxToolCalls],
    ['Контекст та відповідь', limits?.maxContext && limits.maxContext + ' / ' + limits.maxOutputPerCall + ' токенів'],
    ['Обов’язкова регресія', test.requiredRegression ? 'Так' : 'Ні'],
  ];
  return (
    <details className="tc-test__metadata">
      <summary>Метадані</summary>
      <dl>
        {rows.filter(([, value]) => value !== undefined).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </details>
  );
}

interface TestExplorerProps {
  registry: TestRegistrySnapshot | null;
  selectedIds: Set<string>;
  statusByItemId: Map<string, TestStatus>;
  busy: boolean;
  onToggleIds: (ids: string[], checked: boolean) => void;
  onRunIds: (ids: string[], label: string) => void;
}

export function TestExplorer(props: TestExplorerProps) {
  const [search, setSearch] = useState('');
  const [depFilter, setDepFilter] = useState<'all' | TestDependency | 'offline'>('all');
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set());

  const toggleCategoryExpand = (catId: string) => {
    setExpandedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const query = search.trim().toLowerCase();
  const issues = props.registry?.issues ?? [];
  const categoryNames = new Map<string, string>((props.registry?.categories ?? []).map(({ id, name }) => [id, name]));
  const errors = issues.filter(({ code }) => code !== 'uncategorized' && code !== 'dynamic-group').length;

  const matchesDep = (deps: TestDependency[]) => {
    if (depFilter === 'all') return true;
    if (depFilter === 'offline') return deps.length === 0;
    return deps.includes(depFilter);
  };

  const categoryAllIds = (category: TestCategory): string[] =>
    category.files.flatMap((file) => file.tests.map((test) => test.id));

  return (
    <div className="tc-card">
      <div className="tc-card__head">
        <h2 className="tc-card__title">
          Реєстр тестів ({props.registry?.totalTests ?? 0} у {props.registry?.categories.length ?? 0} категоріях)
        </h2>
        <div className="tc-toolbar">
          <button
            type="button"
            className="tc-btn tc-btn--sm"
            onClick={() => {
              const allIds = (props.registry?.categories ?? []).flatMap(categoryAllIds);
              props.onToggleIds(allIds, true);
            }}
          >
            Вибрати всі
          </button>
          <button
            type="button"
            className="tc-btn tc-btn--sm"
            onClick={() => {
              const allIds = (props.registry?.categories ?? []).flatMap(categoryAllIds);
              props.onToggleIds(allIds, false);
            }}
          >
            Скинути
          </button>
        </div>
      </div>

      {props.registry && (
        <details className="tc-registry-health">
          <summary>
            {issues.length === 0 ? 'Реєстр узгоджено' : 'Повнота реєстру — ' + errors + ' помилок, ' + (issues.length - errors) + ' зауважень'}
          </summary>
          {issues.length > 0 && (
            <ul>
              {issues.map(({ code, path, message }, index) => (
                <li key={code + ':' + path + ':' + index}><strong>{path}</strong> — {message}</li>
              ))}
            </ul>
          )}
        </details>
      )}

      <div className="tc-toolbar">
        <input
          type="search"
          className="tc-toolbar__grow"
          placeholder="Пошук за категорією, файлом або назвою тесту..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          value={depFilter}
          onChange={(event) => setDepFilter(event.target.value as 'all' | TestDependency | 'offline')}
        >
          <option value="all">Усі залежності</option>
          <option value="offline">Без зовнішніх залежностей</option>
          <option value="ollama">Потребують Ollama</option>
          <option value="chromium">Потребують Chromium</option>
          <option value="electron">Потребують Electron</option>
          <option value="embeddings">Потребують Embeddings</option>
        </select>
      </div>

      <div className="tc-tree">
        {(props.registry?.categories ?? []).map((category) => {
          const filteredFiles = category.files
            .map((file) => {
              const fileMatches =
                !query ||
                category.name.toLowerCase().includes(query) ||
                file.filePath.toLowerCase().includes(query);
              const tests = file.tests.filter(
                (test) =>
                  matchesDep(test.dependencies) &&
                  (fileMatches || test.title.toLowerCase().includes(query))
              );
              return { ...file, tests };
            })
            .filter((file) => file.tests.length > 0);

          const catMatchesSearch =
            !query || category.name.toLowerCase().includes(query) || filteredFiles.length > 0;
          if (!catMatchesSearch) return null;
          if (depFilter !== 'all' && filteredFiles.length === 0 && !category.empty) return null;

          const allIds = categoryAllIds(category);
          const selectedInCat = allIds.filter((id) => props.selectedIds.has(id)).length;
          const allChecked = allIds.length > 0 && selectedInCat === allIds.length;
          const expanded = expandedCats.has(category.id) || query.length > 0;

          return (
            <div key={category.id} className="tc-category">
              <div className="tc-category__head">
                <div className="tc-category__left">
                  <button
                    type="button"
                    className="tc-btn tc-btn--sm"
                    onClick={() => toggleCategoryExpand(category.id)}
                  >
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  <input
                    type="checkbox"
                    checked={allChecked}
                    disabled={allIds.length === 0}
                    onChange={(event) => props.onToggleIds(allIds, event.target.checked)}
                  />
                  <span className="tc-category__name">{category.name}</span>
                  <span className="tc-tag">
                    {category.empty ? '0 тестів' : `${selectedInCat}/${category.totalTests}`}
                  </span>
                </div>

                {!category.empty && (
                  <button
                    type="button"
                    className="tc-btn tc-btn--sm"
                    disabled={props.busy}
                    onClick={() => props.onRunIds(allIds, `Категорія: ${category.name}`)}
                  >
                    <Play size={12} />
                    <span>Запустити</span>
                  </button>
                )}
              </div>

              {expanded && category.empty && (
                <div className="tc-category__empty">
                  {category.emptyReason ?? 'Тести для цієї категорії ще відсутні.'}
                </div>
              )}

              {expanded && !category.empty && (
                <div className="tc-category__files">
                  {filteredFiles.map((file) => {
                    const fileIds = file.tests.map((test) => test.id);
                    const fileChecked =
                      fileIds.length > 0 && fileIds.every((id) => props.selectedIds.has(id));
                    return (
                      <div key={file.id} className="tc-file">
                        <div className="tc-file__head">
                          <div className="tc-file__left">
                            <input
                              type="checkbox"
                              checked={fileChecked}
                              onChange={(event) => props.onToggleIds(fileIds, event.target.checked)}
                            />
                            <span className="tc-file__path">{file.filePath}</span>
                          </div>
                          <div className="tc-tags">
                            {file.dependencies.map((dep) => (
                              <span key={dep} className="tc-tag">
                                {DEP_LABELS[dep]}
                              </span>
                            ))}
                            <button
                              type="button"
                              className="tc-btn tc-btn--sm"
                              disabled={props.busy}
                              onClick={() => props.onRunIds(fileIds, file.name)}
                            >
                              <Play size={11} />
                            </button>
                          </div>
                        </div>

                        <div className="tc-tests">
                          {file.tests.map((test) => {
                            const status = props.statusByItemId.get(test.id);
                            return (
                              <div key={test.id} className="tc-test">
                                <div className="tc-test__left">
                                  <input
                                    type="checkbox"
                                    checked={props.selectedIds.has(test.id)}
                                    onChange={(event) =>
                                      props.onToggleIds([test.id], event.target.checked)
                                    }
                                  />
                                  <span className="tc-test__title">{test.title}</span>
                                </div>
                                <div className="tc-tags">
                                  <TestMetadataDetails test={test} categories={categoryNames} />
                                  {status && (
                                    <span className={`tc-badge tc-badge--${status}`}>{status}</span>
                                  )}
                                  <button
                                    type="button"
                                    className="tc-btn tc-btn--sm"
                                    disabled={props.busy}
                                    onClick={() => props.onRunIds([test.id], test.title)}
                                    title="Запустити окремий тест"
                                  >
                                    <Play size={11} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
