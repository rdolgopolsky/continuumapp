import {
  AlertTriangle,
  Eye,
  FileCode2,
  GitCompare,
  Lock,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Controls';
import { EmptyState, LoadingState } from '../components/Feedback';
import { findVfsNode, flattenVfsFiles } from '../fixtures/files';
import { usePrototype } from '../state/store';

const MonacoSurface = lazy(() => import('./MonacoSurface'));

export function CodeEditor() {
  const { state, dispatch } = usePrototype();
  const activeTab = state.editorTabs.find(t => t.path === state.activeEditorPath);
  const activeNode = activeTab ? findVfsNode(state.vfs, activeTab.path) : undefined;

  const agentActiveFile = useMemo(
    () => flattenVfsFiles(state.vfs).find(f => f.agentActivity?.active),
    [state.vfs],
  );

  useEffect(() => {
    if (!state.layout.followAgent || !agentActiveFile) return;
    if (activeTab?.dirty) return;
    if (document.activeElement?.closest('[data-testid="monaco-surface"]')) return;
    if (state.activeEditorPath !== agentActiveFile.path) {
      dispatch({ type: 'OPEN_EDITOR_FILE', path: agentActiveFile.path });
    }
  }, [state.layout.followAgent, agentActiveFile, activeTab?.dirty, state.activeEditorPath, dispatch]);

  const breadcrumbParts = activeTab
    ? activeTab.path.split('/').map((part, idx, arr) => ({
        id: `${part}-${idx}`,
        label: part,
        onClick: idx < arr.length - 1 ? () => dispatch({ type: 'PATCH_LAYOUT', patch: { rightMode: 'files' } }) : undefined,
      }))
    : [];

  return (
    <div className="c2-editor-pane" data-testid="code-editor">
      <div className="c2-editor-tabs" role="tablist" aria-label="Відкриті вкладки редактора">
        {state.editorTabs.map(tab => {
          const fileName = tab.path.split('/').at(-1) ?? tab.path;
          const node = findVfsNode(state.vfs, tab.path);
          const selected = tab.path === state.activeEditorPath;
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={selected}
              className={`c2-editor-tab ${selected ? 'c2-editor-tab--active' : ''}`.trim()}
            >
              <button
                type="button"
                title={tab.path}
                onClick={() => dispatch({ type: 'SET_ACTIVE_EDITOR_TAB', path: tab.path })}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}
              >
                <FileCode2 size={13} aria-hidden="true" />
                <span className="c2-editor-tab__name">{fileName}</span>
                {tab.dirty ? <span className="c2-editor-tab__dirty" aria-label="Незбережені зміни" /> : null}
                {node?.agentActivity?.active ? <span className="c2-badge c2-badge--accent">{node.agentActivity.label}</span> : null}
              </button>
              <Button
                variant="icon"
                size="sm"
                label={`Закрити вкладку ${fileName}`}
                onClick={() => dispatch({ type: 'CLOSE_EDITOR_TAB', path: tab.path })}
              >
                <X size={12} />
              </Button>
            </div>
          );
        })}
      </div>

      {activeTab && activeNode ? (
        <>
          <div className="c2-editor-subbar">
            <Breadcrumbs items={breadcrumbParts} />
            <div className="c2-editor-subbar__actions">
              {activeNode.readOnly ? (
                <span className="c2-badge c2-badge--warning">
                  <Lock size={11} aria-hidden="true" /> Тільки читання
                </span>
              ) : null}
              {activeTab.lastSavedLabel && !activeTab.dirty ? (
                <span className="c2-badge c2-badge--success">{activeTab.lastSavedLabel}</span>
              ) : null}
              <Checkbox
                label="Автозбереження"
                checked={state.layout.autoSaveOnBlur}
                onChange={checked => dispatch({ type: 'PATCH_LAYOUT', patch: { autoSaveOnBlur: checked } })}
              />
              <Button
                variant="ghost"
                size="sm"
                active={state.layout.followAgent}
                label="Стежити за агентом"
                onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { followAgent: !state.layout.followAgent } })}
              >
                <Eye size={14} /> Follow
              </Button>
              <Button
                variant="ghost"
                size="sm"
                label="Зберегти файл (Ctrl+S)"
                disabled={!activeTab.dirty || Boolean(activeNode.readOnly) || activeTab.conflictDiskContent !== undefined}
                onClick={() => dispatch({ type: 'SAVE_EDITOR_FILE', path: activeTab.path, reason: 'Збережено' })}
              >
                <Save size={14} />
              </Button>
            </div>
          </div>

          {activeTab.conflictDiskContent !== undefined ? (
            <div className="c2-editor-banner" role="alert" data-testid="file-conflict-banner">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertTriangle size={16} aria-hidden="true" />
                <span>Конфлікт: файл змінено на диску під час ваших правок. Автозбереження заблоковане.</span>
              </div>
              <div className="c2-editor-banner__actions">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => dispatch({ type: 'RESOLVE_FILE_CONFLICT', path: activeTab.path, mode: 'compare' })}
                >
                  <GitCompare size={14} /> Порівняти версії
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => dispatch({ type: 'RESOLVE_FILE_CONFLICT', path: activeTab.path, mode: 'reload' })}
                >
                  <RefreshCw size={14} /> Перечитати
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => dispatch({ type: 'RESOLVE_FILE_CONFLICT', path: activeTab.path, mode: 'overwrite' })}
                >
                  Записати мою версію
                </Button>
              </div>
            </div>
          ) : null}

          <Suspense fallback={<LoadingState label="Ініціалізація Monaco Editor…" />}>
            <MonacoSurface
              filename={activeTab.path}
              value={activeNode.content ?? ''}
              theme={state.theme}
              readOnly={Boolean(activeNode.readOnly)}
              onChange={next => dispatch({ type: 'UPDATE_EDITOR_CONTENT', path: activeTab.path, content: next })}
              onSave={() => dispatch({ type: 'SAVE_EDITOR_FILE', path: activeTab.path, reason: 'Збережено' })}
              onBlur={() => {
                if (state.layout.autoSaveOnBlur && activeTab.dirty && !activeNode.readOnly) {
                  dispatch({ type: 'SAVE_EDITOR_FILE', path: activeTab.path, reason: 'Автозбережено' });
                }
              }}
              onCursor={(line, col) => dispatch({ type: 'UPDATE_EDITOR_CURSOR', path: activeTab.path, line, col })}
            />
          </Suspense>
        </>
      ) : (
        <EmptyState
          icon={<FileCode2 size={24} />}
          title="Немає відкритого файла"
          description="Оберіть файл у дереві провідника, щоб переглянути або відредагувати його в пам’яті прототипу."
        />
      )}
    </div>
  );
}
