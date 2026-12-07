import {
  AlertTriangle,
  Columns2,
  Copy,
  Eye,
  FileCode2,
  FilePlus,
  FolderOpen,
  FolderPlus,
  GitCompare,
  Lock,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Rows2,
  Save,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { AgentRun, ChatFileLocation, EditorFile, Entry, FileReview, GitFileChange } from '../contracts';
import { Breadcrumbs } from '../../shared/ui/components/Breadcrumbs';
import { EmptyState, LoadingState } from '../../shared/ui/components/Feedback';
import { InlineRenameInput, SearchInput } from '../../shared/ui/components/Input';
import { ContextMenu, Dialog } from '../../shared/ui/components/Overlay';
import type { ContextMenuItem, CursorPoint } from '../../shared/ui/components/Overlay';
import { Splitter } from '../../shared/ui/components/Splitter';
import { TreeItem } from '../../shared/ui/components/TreeItem';
import type { GitStatusCode, VfsAgentActivity } from '../../shared/ui/components/TreeItem';
import { api } from './controls';

const Editor = lazy(() => import('./Editor'));
type Position = { lineNumber: number; column: number; scrollTop: number };
export interface FileBuffer {
  path: string;
  file: EditorFile;
  draft?: string;
  conflict?: boolean;
  changed?: boolean;
  inaccessible?: boolean;
  position?: Position;
}
export interface OpenWorkspaceFiles { tabs: FileBuffer[]; selected?: string }
export type WorkspaceFileMode = 'files' | 'editor' | 'changes' | 'activity' | 'resources';
export interface WorkspaceFileTarget { path: string; run?: string; revision?: string }

function toGitBadge(raw?: string): GitStatusCode | undefined {
  if (!raw) return undefined;
  const ch = raw.trim().toUpperCase()[0];
  if (ch === 'A' || ch === 'M' || ch === 'D' || ch === 'R' || ch === 'U') return ch;
  if (ch === '?') return 'U';
  return 'M';
}

export function WorkspaceFiles({
  location,
  mode,
  shown,
  setMode,
  buffers,
  theme,
  persistent,
  rightWidth = 310,
  target,
  tree,
  refreshTree,
  runs,
  terminal,
  insert,
  onGitStatusChange,
  onCursorChange,
}: {
  location: Omit<ChatFileLocation, 'path'>;
  mode: WorkspaceFileMode;
  shown: boolean;
  setMode: (mode: WorkspaceFileMode) => void;
  buffers: OpenWorkspaceFiles;
  theme: string;
  persistent: boolean;
  rightWidth?: number;
  target?: WorkspaceFileTarget;
  tree: Entry[];
  refreshTree: () => void;
  runs: AgentRun[];
  terminal: (path: string) => void;
  insert: (text: string) => void;
  onGitStatusChange?: (info: { isRepo: boolean; dirtyCount: number }) => void;
  onCursorChange?: (pos: { lineNumber: number; column: number } | null) => void;
}) {
  const [, render] = useState(0);
  const [folder, setFolder] = useState('');
  const [entries, setEntries] = useState<Record<string, Entry[]>>({});
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<{ query: string; rows: Entry[] }>();
  const [selection, setSelection] = useState<Entry>();
  const [filePrompt, setFilePrompt] = useState<{ action: 'create' | 'mkdir' | 'move'; text: string }>();
  const [deleteConfirm, setDeleteConfirm] = useState<Entry | null>(null);
  const [copyPath, setCopyPath] = useState<string>();
  const [review, setReview] = useState<FileReview>();
  const [changes, setChanges] = useState<GitFileChange[] | null>();
  const [changeSource, setChangeSource] = useState<'agent' | 'git'>('agent');
  const [sideBySide, setSideBySide] = useState(false);
  const [error, setError] = useState('');
  const [autoSave, setAutoSave] = useState(true);
  const [follow, setFollow] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [explorerSplitWidth, setExplorerSplitWidth] = useState(210);
  const [menuState, setMenuState] = useState<{ entry: Entry | null; point: CursorPoint | null; fromToolbar: boolean }>({
    entry: null,
    point: null,
    fromToolbar: false,
  });
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const writing = useRef(new Set<FileBuffer>());
  const saveAgain = useRef(new Set<FileBuffer>());
  const inspecting = useRef(new Set<FileBuffer>());
  const request = useRef(0);
  const live = useRef(false);
  const processed = useRef<WorkspaceFileTarget | undefined>(undefined);
  const key = `continuum-files:${location.profile}:${location.chat}:${location.id}`;
  const active = buffers.tabs.find(item => item.path === buffers.selected);
  const dirtied = active?.draft !== undefined;

  function report(failure: unknown) {
    if (live.current) setError(failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '') : String(failure));
  }

  function update() {
    if (live.current) render(value => value + 1);
  }

  function persist() {
    if (persistent) localStorage.setItem(key, JSON.stringify({ tabs: buffers.tabs.map(({ path, position }) => ({ path, position })), selected: buffers.selected, folder, expanded, autoSave }));
  }

  async function open(path: string) {
    if (buffers.tabs.some(item => item.path === path)) {
      buffers.selected = path;
      setMode('editor');
      update();
      persist();
      return;
    }
    if (buffers.tabs.length >= 16) { setError('Закрийте одну з 16 відкритих вкладок.'); return; }
    const index = ++request.current;
    setError('');
    try {
      const file = await api.chatFile({ ...location, path });
      if (!live.current || request.current !== index) return;
      buffers.tabs.push({ path, file });
      buffers.selected = path;
      setMode('editor');
      update();
      persist();
    } catch (failure) { if (request.current === index) report(failure); }
  }

  async function loadReview(work: Promise<FileReview>) {
    const index = ++request.current;
    setError('');
    setReview(undefined);
    setMode('changes');
    try {
      const result = await work;
      if (live.current && request.current === index) setReview(result);
    } catch (failure) { if (request.current === index) report(failure); }
  }

  async function save(buffer: FileBuffer) {
    const { file, draft, path } = buffer;
    if (file.kind !== 'text' || file.readOnly || draft === undefined || buffer.conflict || buffer.inaccessible) return;
    if (writing.current.has(buffer)) { saveAgain.current.add(buffer); return; }
    writing.current.add(buffer);
    update();
    try {
      const result = await api.saveChatFile({ ...location, path, text: draft, expectedHash: file.hash });
      if (result.status === 'conflict') buffer.conflict = true;
      else {
        buffer.file = { ...file, hash: result.hash, text: draft };
        if (buffer.draft === draft) {
          buffer.draft = undefined;
          void api.trackChatFileDraft({ ...location, path, dirty: false }).catch(report);
        }
        buffer.changed = false;
      }
    } catch (failure) { report(failure); }
    finally {
      writing.current.delete(buffer);
      update();
      if (saveAgain.current.delete(buffer) && buffer.draft !== draft) void save(buffer);
    }
  }

  async function check(buffer: FileBuffer, discard = false) {
    if (writing.current.has(buffer) || inspecting.current.has(buffer)) return;
    inspecting.current.add(buffer);
    const previous = buffer.file;
    try {
      const disk = await api.chatFile({ ...location, path: buffer.path });
      if (!live.current || writing.current.has(buffer) || buffer.file !== previous) return;
      buffer.inaccessible = false;
      if (previous.kind === 'text' && (disk.kind !== 'text' || disk.hash !== previous.hash)) {
        if (buffer.draft !== undefined && !discard) buffer.conflict = true;
        else { buffer.file = disk; buffer.changed = true; buffer.conflict = false; }
      } else if (disk.kind === 'text' && previous.kind === 'text') {
        if (disk.readOnly !== previous.readOnly || disk.manualEdit !== previous.manualEdit) buffer.file = disk;
      } else if (disk.kind !== 'text' && previous.kind !== 'text' && JSON.stringify(disk) !== JSON.stringify(previous)) buffer.file = disk;
      if (discard) {
        buffer.draft = undefined;
        buffer.conflict = false;
        void api.trackChatFileDraft({ ...location, path: buffer.path, dirty: false }).catch(report);
      }
    } catch {
      if (live.current && !writing.current.has(buffer) && buffer.file === previous) buffer.inaccessible = true;
    } finally { inspecting.current.delete(buffer); }
    update();
  }

  async function inspectConflict(buffer: FileBuffer, replace: boolean) {
    if (buffer.draft === undefined) return;
    try {
      const disk = await api.chatFile({ ...location, path: buffer.path });
      if (!live.current || disk.kind !== 'text' || buffer.draft === undefined) return;
      if (replace) {
        if (disk.readOnly || !window.confirm('Записати ваші правки замість поточної версії на диску?')) return;
        buffer.file = disk;
        buffer.conflict = false;
        await save(buffer);
      } else {
        setChangeSource('agent');
        setMode('changes');
        setReview({ path: buffer.path, before: disk.text, after: buffer.draft, added: 0, removed: 0 });
      }
    } catch (failure) { report(failure); }
  }

  useEffect(() => {
    live.current = true;
    let cancelled = false;
    if (persistent) {
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { tabs?: Array<{ path: string; position?: Position }>; selected?: string; folder?: string; expanded?: string[]; autoSave?: boolean } | null;
        if (typeof saved?.folder === 'string') setFolder(saved.folder);
        if (Array.isArray(saved?.expanded)) setExpanded(saved.expanded.filter(item => typeof item === 'string').slice(0, 100));
        if (typeof saved?.autoSave === 'boolean') setAutoSave(saved.autoSave);
        if (!buffers.tabs.length && Array.isArray(saved?.tabs)) {
          void Promise.allSettled(saved.tabs.slice(0, 16).filter(item => item && typeof item.path === 'string').map(async ({ path, position }) => ({ path, position, file: await api.chatFile({ ...location, path }) })))
            .then(results => {
              if (cancelled || buffers.tabs.length) return;
              const rows = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
              buffers.tabs = rows;
              buffers.selected = rows.some(item => item.path === saved.selected) ? saved.selected : rows[0]?.path;
              update();
            }).catch(report);
        }
      } catch { }
    }
    return () => { cancelled = true; live.current = false; request.current += 1; };
  }, [key]);

  useEffect(() => {
    if (!target || processed.current === target) return;
    processed.current = target;
    if (target.revision && target.run) void loadReview(api.agentFileReview({ ...location, path: target.path, run: target.run, revision: target.revision }));
    else void open(target.path);
  }, [target]);

  useEffect(() => {
    if (!shown || !buffers.tabs.length) return;
    const refresh = () => { if (document.visibilityState === 'visible') for (const tab of buffers.tabs) void check(tab); };
    refresh();
    const timer = setInterval(refresh, 1800);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [key, shown, buffers.tabs.length]);

  useEffect(() => {
    if (!shown || (mode !== 'files' && !(mode === 'editor' && rightWidth >= 580))) return;
    let current = true;
    const watched = expanded.slice(-12);
    void Promise.allSettled(watched.map(path => api.chatTree({ ...location, path }))).then(results => {
      if (current) setEntries(Object.fromEntries(results.flatMap((result, index) => result.status === 'fulfilled' ? [[watched[index], result.value.slice(0, 120)]] : [])));
    });
    return () => { current = false; };
  }, [key, expanded, shown, mode, tree, rightWidth]);

  useEffect(() => {
    if (!shown || mode !== 'files') return;
    let disposed = false;
    let last: number | null | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const version = await api.chatWatch({ ...location, path: folder });
        if (disposed) return;
        if (version !== null && last !== undefined && last !== version) refreshTree();
        last = version;
      } catch { }
      if (!disposed) timer = setTimeout(() => void poll(), 1300);
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [key, folder, shown, mode]);

  useEffect(() => {
    if (!shown || mode !== 'files') return;
    let disposed = false;
    void api.gitChanges({ ...location, path: '' }).then(result => {
      if (!disposed) {
        setChanges(result);
        onGitStatusChange?.({ isRepo: result !== null, dirtyCount: result?.length ?? 0 });
      }
    }).catch(() => undefined);
    return () => { disposed = true; };
  }, [key, shown, mode, tree]);

  useEffect(() => {
    if (!shown || mode !== 'files' || query.trim().length < 2) return;
    let current = true;
    const timer = setTimeout(() => void api.chatSearch({ ...location, path: '', query: query.trim() }).then(rows => {
      if (current) setSearch({ query, rows });
    }).catch(failure => { if (current) report(failure); }), 180);
    return () => { current = false; clearTimeout(timer); };
  }, [key, query, shown, mode, tree]);

  useEffect(() => { if (shown) persist(); }, [folder, expanded, autoSave]);

  useEffect(() => {
    if (active?.position) onCursorChange?.({ lineNumber: active.position.lineNumber, column: active.position.column });
    else if (active) onCursorChange?.({ lineNumber: 1, column: 1 });
    else onCursorChange?.(null);
  }, [active?.path]);

  const fileOperations = runs.flatMap(run => run.workspaceId === location.id ? run.operations.filter(op => op.target && /^(?:workspace_|image_analyze)/u.test(op.tool)).map(op => ({ run: run.id, op })) : []);
  const running = fileOperations.filter(item => item.op.status === 'running');
  const following = running.at(-1)?.op;
  useEffect(() => {
    if (follow && mode === 'editor' && !dirtied && following?.target && /^(?:workspace_(?:read|apply_patch|write|create_file)|image_analyze)/u.test(following.tool) && !document.activeElement?.closest('.editor__monaco')) void open(following.target);
  }, [following?.operationId, follow, mode, dirtied]);

  function enter(entry: Entry) {
    setSelection(entry);
    if (entry.directory) {
      const openDir = !expanded.includes(entry.path);
      setFolder(openDir ? entry.path : entry.path.split('/').slice(0, -1).join('/'));
      setExpanded(previous => openDir ? [...previous, entry.path].slice(-12) : previous.filter(path => path !== entry.path && !path.startsWith(entry.path + '/')));
      setQuery('');
    } else void open(entry.path);
  }

  function action(value: 'create' | 'mkdir' | 'move' | 'delete' | 'path' | 'reveal', name?: string, explicitEntry?: Entry) {
    const targetEntry = explicitEntry ?? selection;
    let path = targetEntry?.path ?? folder;
    let to: string | undefined;
    if (name === undefined && (value === 'create' || value === 'mkdir' || value === 'move')) {
      setFilePrompt({ action: value, text: value === 'move' ? path : '' });
      return;
    }
    if (value === 'create' || value === 'mkdir') {
      if (!name) return;
      const base = targetEntry ? (targetEntry.directory ? targetEntry.path : targetEntry.path.split('/').slice(0, -1).join('/')) : folder;
      path = base ? `${base}/${name}` : name;
    } else if (value === 'move') {
      to = name;
      if (!to) return;
    }
    const requestedTo = to;
    void api.chatFileAction({ ...location, action: value, path, to }).then(async result => {
      if (value === 'path' && result) await api.copyText(result);
      if (value === 'move' && requestedTo) {
        for (const buffer of buffers.tabs.filter(item => item.path === path || item.path.startsWith(path + '/'))) {
          if (buffer.draft !== undefined) await api.trackChatFileDraft({ ...location, path: buffer.path, dirty: false });
          if (buffers.selected === buffer.path) buffers.selected = requestedTo + buffer.path.slice(path.length);
          buffer.path = requestedTo + buffer.path.slice(path.length);
          if (buffer.draft !== undefined) await api.trackChatFileDraft({ ...location, path: buffer.path, dirty: true });
          await check(buffer);
        }
        setSelection(undefined);
        persist();
      }
      if (value === 'create') await open(path);
      refreshTree();
    }).catch(report);
  }

  const expandedSet = new Set(expanded);
  function flatten(branch: Entry[], depth = 0): Array<{ entry: Entry; depth: number }> {
    return branch.flatMap(entry => entry.directory && expandedSet.has(entry.path)
      ? [{ entry, depth }, ...flatten(entries[entry.path] ?? [], depth + 1)]
      : [{ entry, depth }]);
  }
  const searchActive = query.trim().length >= 2;
  const rows: Array<{ entry: Entry; depth: number }> = searchActive
    ? (search?.query === query ? search.rows.map(entry => ({ entry, depth: 0 })) : [])
    : flatten(tree);
  const statuses = new Map<string, { activity?: VfsAgentActivity; git?: GitStatusCode }>();
  for (const { path, status, source } of changes ?? []) {
    statuses.set(path, { git: toGitBadge(source === 'untracked' ? 'U' : status) });
  }
  for (const { op } of running) {
    if (op.target) statuses.set(op.target, { ...statuses.get(op.target), activity: { label: op.label, active: true } });
  }
  const agentChanges = runs.flatMap(run => run.workspaceId === location.id ? run.operations.flatMap(op => op.status === 'completed' && op.change?.revisionId && op.tool !== 'workspace_restore_revision' ? [{ run: run.id, op, change: op.change }] : []) : []);

  function buildContextMenuItems(entry: Entry): ContextMenuItem[] {
    return [
      ...(!entry.directory ? [{ id: 'open', label: 'Відкрити', icon: <FolderOpen size={14} />, onSelect: () => void open(entry.path) }] : []),
      ...(entry.directory ? [
        { id: 'create-file', label: 'Створити файл', icon: <FilePlus size={14} />, onSelect: () => action('create', undefined, entry) },
        { id: 'create-dir', label: 'Створити папку', icon: <FolderPlus size={14} />, onSelect: () => action('mkdir', undefined, entry) },
        { id: 'terminal', label: 'Термінал у папці', icon: <Terminal size={14} />, onSelect: () => terminal(entry.path) },
      ] : []),
      { id: 'insert', label: 'Додати шлях до чату', icon: <MessageSquarePlus size={14} />, separatorBefore: true, onSelect: () => insert(entry.path) },
      { id: 'copy-rel', label: 'Копіювати відносний шлях', icon: <Copy size={14} />, onSelect: () => void api.copyText(entry.path).catch(report) },
      { id: 'copy-abs', label: 'Копіювати абсолютний шлях', icon: <Copy size={14} />, onSelect: () => action('path', undefined, entry) },
      ...(api.desktop ? [{ id: 'reveal', label: 'Показати у Провіднику', icon: <FolderOpen size={14} />, onSelect: () => action('reveal', undefined, entry) }] : []),
      { id: 'rename', label: 'Перейменувати', icon: <Pencil size={14} />, shortcut: 'F2', separatorBefore: true, onSelect: () => action('move', undefined, entry) },
      { id: 'delete', label: 'Видалити', icon: <Trash2 size={14} />, shortcut: 'Del', danger: true, onSelect: () => setDeleteConfirm(entry) },
    ];
  }

  function handleEntryKeyDown(event: KeyboardEvent<HTMLButtonElement>, entry: Entry) {
    if (event.key === 'F2') {
      event.preventDefault();
      setSelection(entry);
      action('move', undefined, entry);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      setSelection(entry);
      setDeleteConfirm(entry);
    }
  }

  function renderExplorerPane(compactMode = false) {
    return (
      <div className="c2-explorer" data-testid="file-explorer">
        <div className="c2-pane-toolbar">
          <span className="c2-pane-toolbar__title" title={folder || '/'}>{folder || 'Файли'}</span>
          <div className="c2-pane-toolbar__actions">
            <button type="button" className="c2-btn c2-btn--icon c2-btn--sm" aria-label="Створити файл" title="Створити файл" onClick={() => action('create')}>
              <FilePlus size={14} />
            </button>
            <button type="button" className="c2-btn c2-btn--icon c2-btn--sm" aria-label="Створити папку" title="Створити папку" onClick={() => action('mkdir')}>
              <FolderPlus size={14} />
            </button>
            <button type="button" className="c2-btn c2-btn--icon c2-btn--sm" aria-label="Термінал у папці" title="Термінал у папці" onClick={() => terminal(folder)}>
              <Terminal size={14} />
            </button>
            <button type="button" className="c2-btn c2-btn--icon c2-btn--sm" aria-label="Оновити дерево файлів" title="Оновити дерево файлів" onClick={refreshTree}>
              <RefreshCw size={14} />
            </button>
            {selection && !compactMode && (
              <button
                ref={moreBtnRef}
                type="button"
                className="c2-btn c2-btn--icon c2-btn--sm"
                aria-label={`Дії для ${selection.name}`}
                title={`Дії для ${selection.name}`}
                onClick={() => setMenuState({ entry: selection, point: null, fromToolbar: true })}
              >
                <MoreHorizontal size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="c2-explorer__search">
          <SearchInput compact aria-label="Пошук файлів" placeholder="Пошук файлів" value={query} onChange={event => setQuery(event.target.value)} />
        </div>

        {filePrompt && (
          <div className="c2-explorer__inline">
            <InlineRenameInput
              value={filePrompt.text}
              placeholder={filePrompt.action === 'move' ? 'Новий відносний шлях…' : filePrompt.action === 'mkdir' ? 'Назва папки…' : 'Назва файлу…'}
              ariaLabel={filePrompt.action === 'move' ? 'Новий відносний шлях' : filePrompt.action === 'mkdir' ? 'Назва папки' : 'Назва файлу'}
              onChange={value => setFilePrompt({ ...filePrompt, text: value })}
              onCommit={() => {
                if (filePrompt.text.trim()) action(filePrompt.action, filePrompt.text.trim());
                setFilePrompt(undefined);
              }}
              onCancel={() => setFilePrompt(undefined)}
            />
          </div>
        )}

        <div className="c2-explorer__tree c2-scroll">
          {rows.map(({ entry, depth }) => {
            const st = statuses.get(entry.path);
            return (
              <TreeItem
                key={entry.path}
                itemRole="button"
                name={entry.name}
                path={entry.path}
                depth={depth}
                isFolder={Boolean(entry.directory)}
                expanded={Boolean(entry.directory) && expandedSet.has(entry.path)}
                selected={selection?.path === entry.path}
                gitStatus={st?.git}
                agentActivity={st?.activity}
                onClick={() => enter(entry)}
                onContextMenu={(event: MouseEvent<HTMLButtonElement>) => {
                  event.preventDefault();
                  setSelection(entry);
                  setMenuState({ entry, point: { x: event.clientX, y: event.clientY }, fromToolbar: false });
                }}
                onKeyDown={event => handleEntryKeyDown(event, entry)}
              />
            );
          })}
          {rows.length === 0 && <EmptyState title="Немає файлів" description={searchActive ? 'Нічого не знайдено за запитом.' : 'Папка порожня або читання обмежено.'} />}
        </div>

        {running.length > 0 && (
          <div style={{ padding: '4px var(--c2-space-2)', borderTop: '1px solid var(--c2-border-subtle)', fontSize: 'var(--c2-fs-status)' }}>
            {running.map(({ op }) => <div key={op.operationId}>{op.label} · {op.target}</div>)}
          </div>
        )}
      </div>
    );
  }

  const showSideBySideExplorer = mode === 'editor' && rightWidth >= 580;

  return <div className="workspace-files" hidden={!shown} style={{ display: shown ? 'flex' : 'none', flex: 1, minHeight: 0, minWidth: 0, flexDirection: 'column', overflow: 'hidden' }}>
    {error && mode !== 'resources' && (
      <div className="alert" role="alert">
        <span>{error}</span>
        <button className="c2-btn c2-btn--ghost c2-btn--sm" type="button" onClick={() => setError('')}>Закрити</button>
      </div>
    )}

    {mode === 'files' && renderExplorerPane(false)}

    {mode === 'editor' && (
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'row', overflow: 'hidden' }}>
        {showSideBySideExplorer && (
          <>
            <div style={{ width: `${explorerSplitWidth}px`, flex: '0 0 auto', display: 'flex', minWidth: 0 }}>
              {renderExplorerPane(true)}
            </div>
            <Splitter
              orientation="vertical"
              value={explorerSplitWidth}
              min={160}
              max={340}
              ariaLabel="Розділювач між деревом файлів та редактором"
              onChange={setExplorerSplitWidth}
              onReset={() => setExplorerSplitWidth(210)}
            />
          </>
        )}
        <div className="c2-editor-pane" data-testid="code-editor">
          <div className="c2-editor-tabs" role="tablist" aria-label="Відкриті файли">
            {buffers.tabs.map(buffer => {
              const fileName = buffer.path.split('/').at(-1) ?? buffer.path;
              const isSelected = buffer === active;
              return (
                <div className={'c2-editor-tab' + (isSelected ? ' c2-editor-tab--active' : '')} key={buffer.path}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    title={buffer.path}
                    onClick={() => { buffers.selected = buffer.path; update(); persist(); }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}
                  >
                    <FileCode2 size={13} aria-hidden="true" />
                    <span className="c2-editor-tab__name">{fileName}{buffer.draft !== undefined ? ' •' : ''}</span>
                  </button>
                  <button
                    type="button"
                    className="c2-btn c2-btn--icon c2-btn--sm"
                    aria-label={`Закрити ${fileName}`}
                    disabled={writing.current.has(buffer)}
                    onClick={() => {
                      if (buffer.draft !== undefined && !window.confirm('Закрити вкладку без збереження правок?')) return;
                      if (buffer.draft !== undefined) {
                        buffer.draft = undefined;
                        void api.trackChatFileDraft({ ...location, path: buffer.path, dirty: false }).catch(report);
                      }
                      buffers.tabs = buffers.tabs.filter(item => item !== buffer);
                      buffers.selected = buffers.tabs.at(-1)?.path;
                      update(); persist();
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>

          {active ? (
            <>
              <div className="c2-editor-subbar">
                <Breadcrumbs items={active.path.split('/').map((part, idx, arr) => ({ id: `${part}-${idx}`, label: part, onClick: idx < arr.length - 1 ? () => setMode('files') : undefined }))} />
                <div className="c2-editor-subbar__actions" style={{ flexWrap: 'wrap' }}>
                  {active.file.kind === 'text' && (
                    <>
                      <button type="button" className="c2-btn c2-btn--secondary c2-btn--sm" disabled={!dirtied || active.file.readOnly || active.conflict || active.inaccessible || writing.current.has(active)} onClick={() => void save(active)}>
                        <Save size={13} />Зберегти
                      </button>
                      <label className="c2-checkbox" style={{ fontSize: 'var(--c2-fs-status)' }}>
                        <input type="checkbox" checked={autoSave} onChange={event => setAutoSave(event.target.checked)} />
                        <span>Автозбереження при втраті фокуса</span>
                      </label>
                      {!active.inaccessible && (active.file.manualEdit || active.file.readOnly) && (
                        <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => {
                          const allowEdit = active.file.kind === 'text' && !active.file.manualEdit;
                          void api.chatFilePermission({ ...location, path: active.path, allowEdit }).then(() => check(active)).catch(report);
                        }}>
                          {active.file.readOnly && <Lock size={12} />}
                          {active.file.manualEdit ? 'Відкликати ручний доступ' : 'Дозволити ручне редагування'}
                        </button>
                      )}
                    </>
                  )}
                  <label className="c2-checkbox" style={{ fontSize: 'var(--c2-fs-status)' }}>
                    <input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} />
                    <Eye size={13} />
                    <span>Стежити за агентом</span>
                  </label>
                  <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" disabled={writing.current.has(active)} onClick={() => {
                    if (dirtied && !window.confirm('Закрити вкладку без збереження правок?')) return;
                    if (dirtied) {
                      active.draft = undefined;
                      void api.trackChatFileDraft({ ...location, path: active.path, dirty: false }).catch(report);
                    }
                    buffers.tabs = buffers.tabs.filter(item => item !== active);
                    buffers.selected = buffers.tabs.at(-1)?.path;
                    update(); persist();
                  }}>
                    Закрити файл
                  </button>
                </div>
              </div>

              {active.inaccessible && <p className="c2-editor-banner" role="status">Файл видалено, переміщено або доступ відкликано. Незбережені правки можна скопіювати.</p>}
              {active.conflict && (
                <div className="c2-editor-banner" role="alert">
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <AlertTriangle size={15} />
                    <span>Файл змінився на диску. Правки залишилися у вкладці.</span>
                  </div>
                  <div className="c2-editor-banner__actions">
                    <button className="c2-btn c2-btn--secondary c2-btn--sm" type="button" onClick={() => void inspectConflict(active, false)}><GitCompare size={13} />Порівняти версії</button>
                    <button className="c2-btn c2-btn--secondary c2-btn--sm" type="button" onClick={() => { if (window.confirm('Відкинути правки й перечитати файл?')) void check(active, true); }}>Перечитати з диска</button>
                    <button className="c2-btn c2-btn--primary c2-btn--sm" type="button" onClick={() => void inspectConflict(active, true)}>Замінити дискову версію</button>
                  </div>
                </div>
              )}
              {active.changed && !active.conflict && <p className="muted" role="status" style={{ padding: '4px var(--c2-space-2)' }}>Файл оновлено з диска.</p>}
              {(active.draft !== undefined && (active.conflict || active.inaccessible)) && (
                <div className="c2-editor-subbar">
                  <button className="c2-btn c2-btn--secondary c2-btn--sm" type="button" onClick={() => void api.copyText(active.draft ?? '').catch(report)}>Копіювати правки</button>
                  <button className="c2-btn c2-btn--secondary c2-btn--sm" type="button" onClick={() => setCopyPath('')}>Зберегти копію</button>
                  {copyPath !== undefined && (
                    <form className="toolbar" onSubmit={event => {
                      event.preventDefault();
                      if (!copyPath.trim()) return;
                      void api.chatFileAction({ ...location, path: copyPath.trim(), action: 'create', text: active.draft }).then(() => { setCopyPath(undefined); refreshTree(); }).catch(report);
                    }}>
                      <input className="c2-input c2-input--sm" aria-label="Відносний шлях копії" value={copyPath} onChange={event => setCopyPath(event.target.value)} />
                      <button className="c2-btn c2-btn--primary c2-btn--sm">Зберегти</button>
                    </form>
                  )}
                </div>
              )}

              {active.file.kind === 'text' && (!active.inaccessible || dirtied) && (
                <Suspense fallback={<LoadingState label="Завантаження редактора…" />}>
                  <Editor
                    key={active.path}
                    filename={active.path}
                    text={active.draft ?? active.file.text}
                    readOnly={active.file.readOnly || Boolean(active.inaccessible)}
                    theme={theme}
                    position={active.position}
                    onPosition={value => {
                      active.position = value;
                      onCursorChange?.({ lineNumber: value.lineNumber, column: value.column });
                      persist();
                    }}
                    onChange={text => {
                      if (active.file.kind !== 'text') return;
                      const wasDirty = active.draft !== undefined;
                      active.draft = active.file.text === text ? undefined : text;
                      const dirty = active.draft !== undefined;
                      if (dirty !== wasDirty) void api.trackChatFileDraft({ ...location, path: active.path, dirty }).catch(report);
                      update();
                    }}
                    onSave={() => void save(active)}
                    onBlur={() => { if (autoSave) void save(active); }}
                    onInsert={insert}
                  />
                </Suspense>
              )}
              {!active.inaccessible && active.file.kind === 'image' && <img className="workspace-files__preview" src={active.file.src} alt={active.path} />}
              {!active.inaccessible && active.file.kind === 'unsupported' && <EmptyState title="Формат не підтримується" description={active.file.reason} />}
            </>
          ) : (
            <EmptyState icon={<FileCode2 size={24} />} title="Немає відкритого файла" description="Відкрийте файл з дерева провідника." />
          )}
        </div>
      </div>
    )}

    {mode === 'activity' && (
      <div style={{ padding: 'var(--c2-space-3)', display: 'grid', gap: 'var(--c2-space-2)', borderBottom: '1px solid var(--c2-border-subtle)' }}>
        <strong className="c2-surface__title">Файлові операції</strong>
        {fileOperations.length === 0 ? (
          <span className="muted">Поки немає файлових операцій у цьому чаті.</span>
        ) : (
          fileOperations.slice(-12).reverse().map(({ op }) => (
            <div className="c2-kv-row" key={op.operationId}>
              <span className="c2-kv-row__key">{op.label} · {op.target}</span>
              <small className="c2-kv-row__val">{({ pending: 'Очікує', running: 'Виконується', completed: 'Завершено', failed: 'Помилка', cancelled: 'Скасовано', awaiting_approval: 'Очікує дозволу' })[op.status]}{op.error ? ` · ${op.error}` : ''}</small>
            </div>
          ))
        )}
      </div>
    )}

    {mode === 'changes' && (
      <div className="c2-diff" data-testid="diff-viewer">
        <div className="c2-pane-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <button
              className={'c2-btn c2-btn--ghost c2-btn--sm' + (changeSource === 'agent' ? ' c2-btn--active' : '')}
              type="button"
              aria-pressed={changeSource === 'agent'}
              onClick={() => { setChangeSource('agent'); setReview(undefined); request.current++; }}
            >
              Операції агента
            </button>
            <button
              className={'c2-btn c2-btn--ghost c2-btn--sm' + (changeSource === 'git' ? ' c2-btn--active' : '')}
              type="button"
              aria-pressed={changeSource === 'git'}
              onClick={() => {
                setChangeSource('git'); setReview(undefined); setError(''); const index = ++request.current;
                void api.gitChanges({ ...location, path: '' }).then(result => {
                  if (live.current && index === request.current) {
                    setChanges(result);
                    onGitStatusChange?.({ isRepo: result !== null, dirtyCount: result?.length ?? 0 });
                  }
                }).catch(report);
              }}
            >
              Зміни Git
            </button>
          </div>
          {review && (
            <div className="c2-pane-toolbar__actions">
              <button className="c2-btn c2-btn--ghost c2-btn--sm" type="button" onClick={() => setSideBySide(!sideBySide)}>
                {sideBySide ? <Columns2 size={14} /> : <Rows2 size={14} />}
                <span>{sideBySide ? 'Об’єднано' : 'Поруч'}</span>
              </button>
              {review.after !== null && (
                <button className="c2-btn c2-btn--ghost c2-btn--sm" type="button" onClick={() => void open(review.path)}>
                  <FileCode2 size={14} />Відкрити файл
                </button>
              )}
            </div>
          )}
        </div>

        <div className="c2-diff__list c2-scroll">
          {changeSource === 'agent' && (agentChanges.length ? agentChanges.slice(-50).reverse().map(({ run, op, change }) => (
            <button
              className={'c2-list-item' + (review?.path === change.path ? ' c2-list-item--selected' : '')}
              type="button"
              key={op.operationId}
              onClick={() => void loadReview(api.agentFileReview({ ...location, path: change.path, run, revision: change.revisionId! }))}
            >
              <span className="c2-list-item__title">{change.path} · +{change.added} −{change.removed}</span>
            </button>
          )) : <p className="muted" style={{ padding: '4px 8px' }}>Немає підтверджених ревізій агента.</p>)}

          {changeSource === 'git' && (changes?.length ? changes.map(change => (
            <button
              className={'c2-list-item' + (review?.path === change.path ? ' c2-list-item--selected' : '')}
              type="button"
              key={`${change.source}:${change.path}`}
              onClick={() => void loadReview(api.gitFileReview({ ...location, path: change.path, source: change.source }))}
            >
              <span className="c2-list-item__title">
                {({ staged: 'В індексі', unstaged: 'Робоче дерево', untracked: 'Новий файл' })[change.source]} · {change.status} · {change.previousPath ? `${change.previousPath} → ` : ''}{change.path}
              </span>
            </button>
          )) : <p className="muted" style={{ padding: '4px 8px' }}>{changes === null ? 'У цій папці немає репозиторію Git.' : changes ? 'Немає змін Git.' : 'Завантаження змін…'}</p>)}
        </div>

        {review ? (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="c2-pane-toolbar">
              <strong className="c2-pane-toolbar__title">{review.path} · +{review.added} −{review.removed}</strong>
            </div>
            <Suspense fallback={<LoadingState label="Завантаження порівняння…" />}>
              <Editor filename={review.path} original={review.before ?? ''} text={review.after ?? ''} theme={theme} readOnly sideBySide={sideBySide} onChange={() => undefined} />
            </Suspense>
          </div>
        ) : (
          <EmptyState title="Оберіть файл для перегляду змін" />
        )}
      </div>
    )}

    <ContextMenu
      open={Boolean(menuState.entry)}
      onClose={() => setMenuState({ entry: null, point: null, fromToolbar: false })}
      cursorPoint={menuState.fromToolbar ? null : menuState.point}
      anchorRef={menuState.fromToolbar ? moreBtnRef : undefined}
      align={menuState.fromToolbar ? 'end' : 'start'}
      ariaLabel={menuState.entry ? `Дії для ${menuState.entry.name}` : 'Контекстне меню'}
      items={menuState.entry ? buildContextMenuItems(menuState.entry) : []}
    />

    <Dialog
      open={Boolean(deleteConfirm)}
      onClose={() => setDeleteConfirm(null)}
      title="Підтвердити видалення"
      footer={
        <div className="c2-dialog__footer-group" style={{ marginLeft: 'auto' }}>
          <button type="button" className="c2-btn c2-btn--ghost" onClick={() => setDeleteConfirm(null)}>Скасувати</button>
          <button type="button" className="c2-btn c2-btn--danger" onClick={() => {
            if (deleteConfirm) action('delete', undefined, deleteConfirm);
            setDeleteConfirm(null);
          }}>Видалити</button>
        </div>
      }
    >
      <p>Видалити «{deleteConfirm?.path}» з робочого простору?</p>
    </Dialog>
  </div>;
}
