import { Columns2, FileCode2, Rows2 } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Button } from '../components/Button';
import { EmptyState, LoadingState } from '../components/Feedback';
import { ListItem } from '../components/ListItem';
import { ScrollPanel } from '../components/ScrollPanel';
import { usePrototype } from '../state/store';

const MonacoSurface = lazy(() => import('./MonacoSurface'));

export function DiffViewer() {
  const { state, dispatch } = usePrototype();
  const filtered = state.diffs.filter(d => d.source === state.layout.diffSource);
  const activeDiff = filtered.find(d => d.id === state.activeDiffId) ?? filtered[0];

  return (
    <div className="c2-diff" data-testid="diff-viewer">
      <div className="c2-pane-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <Button
            variant="ghost"
            size="sm"
            active={state.layout.diffSource === 'task'}
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { diffSource: 'task' } })}
          >
            Зміни завдання
          </Button>
          <Button
            variant="ghost"
            size="sm"
            active={state.layout.diffSource === 'git'}
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { diffSource: 'git' } })}
          >
            Git working tree
          </Button>
        </div>
        <div className="c2-pane-toolbar__actions">
          <Button
            variant="ghost"
            size="sm"
            active={state.layout.diffSideBySide}
            label={state.layout.diffSideBySide ? 'Показати об’єднаний diff' : 'Показати поруч (side-by-side)'}
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { diffSideBySide: !state.layout.diffSideBySide } })}
          >
            {state.layout.diffSideBySide ? <Columns2 size={14} /> : <Rows2 size={14} />}
            <span>{state.layout.diffSideBySide ? 'Поруч' : 'Unified'}</span>
          </Button>
          {activeDiff ? (
            <Button
              variant="ghost"
              size="sm"
              label="Відкрити файл у редакторі"
              onClick={() => dispatch({ type: 'OPEN_EDITOR_FILE', path: activeDiff.path })}
            >
              <FileCode2 size={14} /> Відкрити
            </Button>
          ) : null}
        </div>
      </div>

      <ScrollPanel className="c2-diff__list">
        {filtered.map(item => (
          <ListItem
            key={item.id}
            title={item.path}
            selected={activeDiff?.id === item.id}
            trailing={
              <span className="c2-diff__counts">
                <span className="c2-diff__added">+{item.added}</span>
                <span className="c2-diff__removed">-{item.removed}</span>
                <span className={`c2-tree-item__git c2-tree-item__git--${item.status}`}>{item.status}</span>
              </span>
            }
            onClick={() => dispatch({ type: 'SELECT_DIFF', id: item.id })}
          />
        ))}
      </ScrollPanel>

      {activeDiff ? (
        <Suspense fallback={<LoadingState label="Завантаження Diff Viewer…" />}>
          <MonacoSurface
            filename={activeDiff.path}
            original={activeDiff.before}
            value={activeDiff.after}
            theme={state.theme}
            readOnly
            sideBySide={state.layout.diffSideBySide}
          />
        </Suspense>
      ) : (
        <EmptyState title="Немає змін для відображення" />
      )}
    </div>
  );
}
