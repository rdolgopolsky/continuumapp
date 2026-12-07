import {
  Activity,
  Cpu,
  FileCode2,
  FolderTree,
  GitCompare,
  Globe2,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { Button } from '../components/Button';
import { Splitter } from '../components/Splitter';
import { Tabs } from '../components/Tabs';
import type { TabOption } from '../components/Tabs';
import { ActivityPanel } from '../screens/ActivityPanel';
import { BrowserWorkspace } from '../screens/BrowserWorkspace';
import { CodeEditor } from '../screens/CodeEditor';
import { DiffViewer } from '../screens/DiffViewer';
import { FileExplorer } from '../screens/FileExplorer';
import { ResourcesPanel } from '../screens/ResourcesPanel';
import { usePrototype } from '../state/store';
import type { RightMode } from '../state/types';

const MODE_TABS: TabOption<RightMode>[] = [
  { id: 'files', label: 'Файли', icon: <FolderTree size={14} /> },
  { id: 'editor', label: 'Редактор', icon: <FileCode2 size={14} /> },
  { id: 'changes', label: 'Зміни', icon: <GitCompare size={14} /> },
  { id: 'browser', label: 'Браузер', icon: <Globe2 size={14} /> },
  { id: 'activity', label: 'Активність', icon: <Activity size={14} /> },
  { id: 'resources', label: 'Ресурси', icon: <Cpu size={14} /> },
];

export function RightWorkspace({
  width,
  onDragStateChange,
}: {
  width: number;
  onDragStateChange: (dragging: boolean) => void;
}) {
  const { state, dispatch } = usePrototype();
  const mode = state.layout.rightMode;
  const iconOnly = width < 520;
  const showSideBySideExplorer = mode === 'editor' && state.layout.explorerBesideEditor && width >= 580;

  return (
    <aside className="c2-right" aria-label="Права робоча область" data-testid="right-workspace" style={{ width: `${width}px` }}>
      <div className="c2-right__header">
        <Tabs
          items={MODE_TABS}
          activeId={mode}
          iconOnly={iconOnly}
          ariaLabel="Режими правої робочої області"
          onSelect={nextMode => dispatch({ type: 'PATCH_LAYOUT', patch: { rightMode: nextMode } })}
        />
        <div className="c2-right__controls">
          {mode === 'editor' && width >= 580 ? (
            <Button
              variant="icon"
              size="sm"
              active={state.layout.explorerBesideEditor}
              label="Показувати дерево поруч із редактором"
              onClick={() =>
                dispatch({
                  type: 'PATCH_LAYOUT',
                  patch: { explorerBesideEditor: !state.layout.explorerBesideEditor },
                })
              }
            >
              <FolderTree size={14} />
            </Button>
          ) : null}
          <Button
            variant="icon"
            size="sm"
            label={state.layout.rightExpanded ? 'Звичайна ширина панелі' : 'Розширити робочу область'}
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { rightExpanded: !state.layout.rightExpanded } })}
          >
            {state.layout.rightExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Закрити праву робочу область"
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { rightOpen: false } })}
          >
            <X size={14} />
          </Button>
        </div>
      </div>

      <div className="c2-right__body">
        {showSideBySideExplorer ? (
          <>
            <div style={{ width: `${state.layout.explorerSplitWidth}px`, flex: '0 0 auto', display: 'flex', minWidth: 0 }}>
              <FileExplorer />
            </div>
            <Splitter
              orientation="vertical"
              value={state.layout.explorerSplitWidth}
              min={160}
              max={340}
              ariaLabel="Розділювач між деревом файлів та редактором"
              onChange={next => dispatch({ type: 'PATCH_LAYOUT', patch: { explorerSplitWidth: next } })}
              onDragStateChange={onDragStateChange}
              onReset={() => dispatch({ type: 'PATCH_LAYOUT', patch: { explorerSplitWidth: 210 } })}
            />
          </>
        ) : null}

        {mode === 'files' ? <FileExplorer /> : null}
        {mode === 'editor' ? <CodeEditor /> : null}
        {mode === 'changes' ? <DiffViewer /> : null}
        {mode === 'browser' ? <BrowserWorkspace /> : null}
        {mode === 'activity' ? <ActivityPanel /> : null}
        {mode === 'resources' ? <ResourcesPanel /> : null}
      </div>
    </aside>
  );
}
