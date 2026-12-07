import {
  ChevronsDownUp,
  Copy,
  FilePlus,
  FolderOpen,
  FolderPlus,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { Button } from '../components/Button';
import { EmptyState } from '../components/Feedback';
import { InlineRenameInput, SearchInput } from '../components/Input';
import { ContextMenu, Dialog } from '../components/Overlay';
import type { ContextMenuItem, CursorPoint } from '../components/Overlay';
import { ScrollPanel } from '../components/ScrollPanel';
import { TreeItem } from '../components/TreeItem';
import { findVfsNode, flattenVfsFiles } from '../fixtures/files';
import { usePrototype } from '../state/store';
import type { VfsNode } from '../state/types';

interface FlatRow {
  node: VfsNode;
  depth: number;
}

function buildVisibleRows(nodes: VfsNode[], expanded: Set<string>, depth = 0): FlatRow[] {
  const rows: FlatRow[] = [];
  for (const node of nodes) {
    rows.push({ node, depth });
    if (node.kind === 'folder' && expanded.has(node.path) && node.children) {
      rows.push(...buildVisibleRows(node.children, expanded, depth + 1));
    }
  }
  return rows;
}

export function FileExplorer() {
  const { state, dispatch } = usePrototype();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [inlineCreate, setInlineCreate] = useState<{
    parentPath: string | null;
    kind: 'file' | 'folder';
    value: string;
  } | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<VfsNode | null>(null);
  const [menuState, setMenuState] = useState<{
    node: VfsNode | null;
    point: CursorPoint | null;
    fromMoreButton: boolean;
  }>({ node: null, point: null, fromMoreButton: false });
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  const activeChat = state.chats.find(c => c.id === state.activeChatId);
  const rootLabel = activeChat?.folderPath?.split(/[\\/]/).at(-1) || 'continuum-arcade';
  const expandedSet = useMemo(() => new Set(state.expandedPaths), [state.expandedPaths]);

  const rows = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (searchOpen && trimmed) {
      return flattenVfsFiles(state.vfs)
        .filter(file => file.name.toLowerCase().includes(trimmed) || file.path.toLowerCase().includes(trimmed))
        .map(node => ({ node, depth: 0 }));
    }
    return buildVisibleRows(state.vfs, expandedSet);
  }, [state.vfs, expandedSet, searchOpen, query]);

  const selectedNode = state.selectedVfsPath ? findVfsNode(state.vfs, state.selectedVfsPath) : undefined;

  const getTargetParentFolder = (): string | null => {
    if (!selectedNode) return null;
    if (selectedNode.kind === 'folder') return selectedNode.path;
    return selectedNode.path.includes('/') ? selectedNode.path.slice(0, selectedNode.path.lastIndexOf('/')) : null;
  };

  const startCreate = (kind: 'file' | 'folder', parentPath: string | null) => {
    if (parentPath && !expandedSet.has(parentPath)) {
      dispatch({ type: 'TOGGLE_EXPAND_FOLDER', path: parentPath });
    }
    setInlineCreate({ parentPath, kind, value: '' });
  };

  const startRename = (node: VfsNode) => {
    setRenamingPath(node.path);
    setRenameValue(node.name);
  };

  const copyText = (value: string, label: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(value).catch(() => undefined);
    }
    dispatch({ type: 'PUSH_TOAST', toast: { tone: 'info', message: `${label}: ${value}` } });
  };

  const buildMenuItems = (node: VfsNode): ContextMenuItem[] => {
    const absPath = `${activeChat?.folderPath ?? 'D:\\Demo\\continuum-arcade'}\\${node.path.replace(/\//g, '\\')}`;
    if (node.kind === 'folder') {
      return [
        { id: 'new-file', label: 'Створити файл', icon: <FilePlus size={14} />, onSelect: () => startCreate('file', node.path) },
        { id: 'new-folder', label: 'Створити папку', icon: <FolderPlus size={14} />, onSelect: () => startCreate('folder', node.path) },
        {
          id: 'open-term',
          label: 'Відкрити термінал у папці',
          icon: <Terminal size={14} />,
          onSelect: () => dispatch({ type: 'CREATE_TERMINAL', cwd: absPath }),
        },
        {
          id: 'add-chat',
          label: 'Додати шлях до чату',
          icon: <MessageSquarePlus size={14} />,
          separatorBefore: true,
          onSelect: () =>
            dispatch({
              type: 'SET_COMPOSER_TEXT',
              text: (state.composerText ? state.composerText + ' ' : '') + node.path,
            }),
        },
        { id: 'copy-rel', label: 'Копіювати шлях', icon: <Copy size={14} />, onSelect: () => copyText(node.path, 'Скопійовано шлях') },
        {
          id: 'reveal',
          label: 'Показати у Провіднику',
          icon: <FolderOpen size={14} />,
          onSelect: () => dispatch({ type: 'PUSH_TOAST', toast: { tone: 'info', message: `Ізольована демонстрація: ${absPath}` } }),
        },
        { id: 'rename', label: 'Перейменувати', icon: <Pencil size={14} />, shortcut: 'F2', separatorBefore: true, onSelect: () => startRename(node) },
        { id: 'delete', label: 'Видалити', icon: <Trash2 size={14} />, shortcut: 'Del', danger: true, onSelect: () => setDeleteTarget(node) },
      ];
    }

    return [
      { id: 'open', label: 'Відкрити', icon: <FolderOpen size={14} />, onSelect: () => dispatch({ type: 'OPEN_EDITOR_FILE', path: node.path }) },
      {
        id: 'add-chat',
        label: 'Додати до чату',
        icon: <MessageSquarePlus size={14} />,
        onSelect: () =>
          dispatch({
            type: 'ADD_ATTACHMENT',
            attachment: { id: `att-${node.id}`, name: node.path, kind: 'file', sizeLabel: '2 КБ' },
          }),
      },
      { id: 'copy-rel', label: 'Копіювати відносний шлях', icon: <Copy size={14} />, separatorBefore: true, onSelect: () => copyText(node.path, 'Відносний шлях') },
      { id: 'copy-abs', label: 'Копіювати абсолютний шлях', icon: <Copy size={14} />, onSelect: () => copyText(absPath, 'Абсолютний шлях') },
      {
        id: 'reveal',
        label: 'Показати у Провіднику',
        icon: <FolderOpen size={14} />,
        onSelect: () => dispatch({ type: 'PUSH_TOAST', toast: { tone: 'info', message: `Ізольована демонстрація: ${absPath}` } }),
      },
      { id: 'rename', label: 'Перейменувати', icon: <Pencil size={14} />, shortcut: 'F2', separatorBefore: true, onSelect: () => startRename(node) },
      { id: 'delete', label: 'Видалити', icon: <Trash2 size={14} />, shortcut: 'Del', danger: true, onSelect: () => setDeleteTarget(node) },
    ];
  };

  const handleTreeKeyDown = (event: KeyboardEvent<HTMLButtonElement>, node: VfsNode) => {
    if (event.key === 'F2') {
      event.preventDefault();
      startRename(node);
      return;
    }
    if (event.key === 'Delete') {
      event.preventDefault();
      setDeleteTarget(node);
      return;
    }
    if (event.key === 'ArrowRight' && node.kind === 'folder' && !expandedSet.has(node.path)) {
      event.preventDefault();
      dispatch({ type: 'TOGGLE_EXPAND_FOLDER', path: node.path });
      return;
    }
    if (event.key === 'ArrowLeft' && node.kind === 'folder' && expandedSet.has(node.path)) {
      event.preventDefault();
      dispatch({ type: 'TOGGLE_EXPAND_FOLDER', path: node.path });
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const buttons = Array.from(treeRef.current?.querySelectorAll<HTMLButtonElement>('[role="treeitem"]') ?? []);
      const idx = buttons.indexOf(event.currentTarget);
      if (idx < 0) return;
      const nextIdx = event.key === 'ArrowDown' ? Math.min(buttons.length - 1, idx + 1) : Math.max(0, idx - 1);
      buttons[nextIdx]?.focus();
    }
  };

  const openContextForNode = (event: MouseEvent<HTMLButtonElement>, node: VfsNode) => {
    event.preventDefault();
    dispatch({ type: 'SELECT_VFS_PATH', path: node.path });
    setMenuState({ node, point: { x: event.clientX, y: event.clientY }, fromMoreButton: false });
  };

  return (
    <div className="c2-explorer" data-testid="file-explorer">
      <div className="c2-pane-toolbar">
        <span className="c2-pane-toolbar__title" title={activeChat?.folderPath ?? rootLabel}>
          {rootLabel}
        </span>
        <div className="c2-pane-toolbar__actions">
          <Button
            variant="icon"
            size="sm"
            label="Створити файл"
            onClick={() => startCreate('file', getTargetParentFolder())}
          >
            <FilePlus size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Створити папку"
            onClick={() => startCreate('folder', getTargetParentFolder())}
          >
            <FolderPlus size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            active={searchOpen}
            label="Пошук файлів"
            onClick={() => {
              setSearchOpen(prev => !prev);
              setQuery('');
            }}
          >
            <Search size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Оновити дерево файлів"
            onClick={() => dispatch({ type: 'PUSH_TOAST', toast: { tone: 'info', message: 'Віртуальне дерево файлів оновлено.' } })}
          >
            <RefreshCw size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Згорнути всі папки"
            onClick={() => dispatch({ type: 'COLLAPSE_ALL_FOLDERS' })}
          >
            <ChevronsDownUp size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            buttonRef={moreBtnRef}
            label="Дії з вибраним елементом"
            disabled={!selectedNode}
            onClick={() => {
              if (!selectedNode) return;
              setMenuState({ node: selectedNode, point: null, fromMoreButton: true });
            }}
          >
            <MoreHorizontal size={14} />
          </Button>
        </div>
      </div>

      {searchOpen ? (
        <div className="c2-explorer__search">
          <SearchInput
            compact
            value={query}
            placeholder="Пошук за назвою або шляхом…"
            aria-label="Пошук файлів у дереві"
            onChange={event => setQuery(event.target.value)}
          />
        </div>
      ) : null}

      <ScrollPanel className="c2-explorer__tree">
        {inlineCreate && inlineCreate.parentPath === null ? (
          <div className="c2-explorer__inline">
            <InlineRenameInput
              value={inlineCreate.value}
              placeholder={inlineCreate.kind === 'file' ? 'Назва нового файла…' : 'Назва нової папки…'}
              ariaLabel={inlineCreate.kind === 'file' ? 'Назва нового файла' : 'Назва нової папки'}
              onChange={val => setInlineCreate({ ...inlineCreate, value: val })}
              onCommit={() => {
                if (inlineCreate.value.trim()) {
                  dispatch({
                    type: 'CREATE_VFS_ENTRY',
                    parentPath: null,
                    kind: inlineCreate.kind,
                    name: inlineCreate.value,
                  });
                }
                setInlineCreate(null);
              }}
              onCancel={() => setInlineCreate(null)}
            />
          </div>
        ) : null}

        <div ref={treeRef} role="tree" aria-label="Дерево файлів проєкту">
          {rows.length === 0 ? (
            <EmptyState title="Файлів не знайдено" description="Змініть запит пошуку або створіть новий файл." />
          ) : (
            rows.map(({ node, depth }) => {
              const isRenaming = renamingPath === node.path;
              const showChildCreate = inlineCreate && inlineCreate.parentPath === node.path;
              return (
                <div key={node.id}>
                  <TreeItem
                    name={node.name}
                    path={node.path}
                    depth={depth}
                    isFolder={node.kind === 'folder'}
                    expanded={node.kind === 'folder' && expandedSet.has(node.path)}
                    selected={state.selectedVfsPath === node.path}
                    gitStatus={node.gitStatus}
                    agentActivity={node.agentActivity}
                    inlineContent={
                      isRenaming ? (
                        <InlineRenameInput
                          value={renameValue}
                          ariaLabel={`Перейменувати ${node.name}`}
                          onChange={setRenameValue}
                          onCommit={() => {
                            if (renameValue.trim()) {
                              dispatch({ type: 'RENAME_VFS_ENTRY', path: node.path, newName: renameValue });
                            }
                            setRenamingPath(null);
                          }}
                          onCancel={() => setRenamingPath(null)}
                        />
                      ) : undefined
                    }
                    onClick={() => {
                      dispatch({ type: 'SELECT_VFS_PATH', path: node.path });
                      if (node.kind === 'folder') {
                        dispatch({ type: 'TOGGLE_EXPAND_FOLDER', path: node.path });
                      } else {
                        dispatch({ type: 'OPEN_EDITOR_FILE', path: node.path });
                      }
                    }}
                    onContextMenu={event => openContextForNode(event, node)}
                    onKeyDown={event => handleTreeKeyDown(event, node)}
                  />
                  {showChildCreate ? (
                    <div className="c2-explorer__inline" style={{ paddingLeft: `${26 + (depth + 1) * 16}px` }}>
                      <InlineRenameInput
                        value={inlineCreate.value}
                        placeholder={inlineCreate.kind === 'file' ? 'Назва файла…' : 'Назва папки…'}
                        ariaLabel={inlineCreate.kind === 'file' ? 'Назва нового файла' : 'Назва нової папки'}
                        onChange={val => setInlineCreate({ ...inlineCreate, value: val })}
                        onCommit={() => {
                          if (inlineCreate.value.trim()) {
                            dispatch({
                              type: 'CREATE_VFS_ENTRY',
                              parentPath: node.path,
                              kind: inlineCreate.kind,
                              name: inlineCreate.value,
                            });
                          }
                          setInlineCreate(null);
                        }}
                        onCancel={() => setInlineCreate(null)}
                      />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </ScrollPanel>

      <ContextMenu
        open={Boolean(menuState.node)}
        onClose={() => setMenuState({ node: null, point: null, fromMoreButton: false })}
        cursorPoint={menuState.fromMoreButton ? null : menuState.point}
        anchorRef={menuState.fromMoreButton ? moreBtnRef : undefined}
        align={menuState.fromMoreButton ? 'end' : 'start'}
        ariaLabel={menuState.node ? `Контекстне меню ${menuState.node.name}` : 'Контекстне меню'}
        items={menuState.node ? buildMenuItems(menuState.node) : []}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Підтвердити видалення"
        footer={
          <div className="c2-dialog__footer-group" style={{ marginLeft: 'auto' }}>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Скасувати
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (deleteTarget) {
                  dispatch({ type: 'DELETE_VFS_ENTRY', path: deleteTarget.path });
                }
                setDeleteTarget(null);
              }}
            >
              Видалити
            </Button>
          </div>
        }
      >
        <p>
          Видалити «{deleteTarget?.path}» з віртуального дерева демонстраційного проєкту? Реальні файли на диску не зачіпаються.
        </p>
      </Dialog>
    </div>
  );
}
