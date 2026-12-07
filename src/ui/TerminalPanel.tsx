import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { ChevronDown, Clipboard, Eraser, Folder, MessageSquarePlus, MoreHorizontal, Pencil, Plus, TerminalSquare, Trash2, X } from 'lucide-react';
import type { ManualTerminal } from '../contracts';
import { Splitter } from '../../shared/ui/components/Splitter';
import { InlineRenameInput } from '../../shared/ui/components/Input';
import { ContextMenu } from '../../shared/ui/components/Overlay';
import type { ContextMenuItem, CursorPoint } from '../../shared/ui/components/Overlay';
import { api } from './controls';

export function TerminalPanel({ profile, chat, persistent, initialPath, createRequest, theme, onDragStateChange, onInsert }: {
  profile: string;
  chat: string;
  persistent: boolean;
  initialPath?: string;
  createRequest: number;
  theme: string;
  onDragStateChange?: (dragging: boolean) => void;
  onInsert: (text: string) => void;
}) {
  const [items, setItems] = useState<ManualTerminal[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [height, setHeight] = useState(240);
  const [spawning, setSpawning] = useState(false);
  const [previousTabs, setPreviousTabs] = useState<string[]>([]);
  const [rename, setRename] = useState<string>();
  const [menuState, setMenuState] = useState<{ open: boolean; point: CursorPoint | null }>({ open: false, point: null });
  const element = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | undefined>(undefined);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const handledCreate = useRef(0);
  const owner = { profile, chat };
  const storageKey = `continuum-terminal:${profile}:${chat}`;
  const active = items.find(item => item.id === selected);

  function syncTheme() {
    if (!terminal.current || !element.current) return;
    const colors = getComputedStyle(element.current);
    terminal.current.options.theme = {
      background: colors.getPropertyValue('--c2-bg-panel').trim() || '#171920',
      foreground: colors.getPropertyValue('--c2-text-primary').trim() || '#ededf5',
      cursor: colors.getPropertyValue('--c2-accent').trim() || '#a99afa',
      selectionBackground: colors.getPropertyValue('--c2-bg-selected').trim() || '#272440',
    };
  }

  function report(failure: unknown) {
    setError(failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '') : String(failure));
  }

  async function create(path?: string) {
    if (!api.manualTerminal || spawning) return;
    setError('');
    setSpawning(true);
    try {
      const item = await api.manualTerminal({ ...owner, action: 'create', path });
      setItems(current => [...current.filter(entry => entry.id !== item.id), item]);
      setSelected(item.id);
    } catch (failure) { report(failure); }
    finally { setSpawning(false); }
  }

  useEffect(() => {
    let alive = true;
    let priorSelection: string | undefined;
    if (persistent) {
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as { height?: number; tabs?: string[]; selected?: string } | null;
        if (typeof saved?.height === 'number') setHeight(Math.max(140, Math.min(520, saved.height)));
        if (Array.isArray(saved?.tabs)) setPreviousTabs(saved.tabs.filter(title => typeof title === 'string').slice(0, 8));
        if (typeof saved?.selected === 'string') priorSelection = saved.selected;
      } catch { }
    }
    void api.manualTerminal?.({ ...owner, action: 'list' }).then(rows => {
      if (!alive) return;
      setItems(current => [...rows, ...current.filter(item => !rows.some(row => row.id === item.id))]);
      setSelected(current => current || rows.find(item => item.id === priorSelection)?.id || rows[0]?.id || '');
      if (rows.length) setPreviousTabs([]);
    }).catch(failure => { if (alive) report(failure); });
    return () => { alive = false; };
  }, [storageKey, persistent]);

  useEffect(() => {
    if (!createRequest || handledCreate.current === createRequest) return;
    handledCreate.current = createRequest;
    void create(initialPath);
  }, [createRequest, initialPath]);

  useEffect(() => {
    if (persistent && (items.length || previousTabs.length)) {
      localStorage.setItem(storageKey, JSON.stringify({ height, selected, tabs: items.length ? items.map(item => item.title) : previousTabs }));
    }
  }, [storageKey, persistent, height, items, previousTabs, selected]);

  useEffect(() => {
    const invoke = api.manualTerminal;
    if (!selected || !element.current || !invoke) return;
    const target = { ...owner, terminal: selected };
    const viewport = new Terminal({
      scrollback: 3000,
      screenReaderMode: true,
      convertEol: false,
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace',
    });
    terminal.current = viewport;
    const fit = new FitAddon();
    viewport.loadAddon(fit);
    viewport.open(element.current);
    syncTheme();
    const input = viewport.onData(text => {
      for (let start = 0; start < text.length; start += 16_000) {
        void invoke({ ...target, action: 'write', text: text.slice(start, start + 16_000) }).catch(report);
      }
    });
    const resize = viewport.onResize(({ cols, rows }) => void invoke({ ...target, action: 'resize', cols, rows }).catch(report));
    const observer = new ResizeObserver(() => {
      try { fit.fit(); } catch { }
    });
    observer.observe(element.current);
    fit.fit();
    let disposed = false;
    let offset = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function receive() {
      try {
        const snapshot = await invoke!({ ...target, action: 'read', offset });
        if (disposed) return;
        offset = snapshot.offset;
        if (snapshot.reset) viewport.reset();
        if (snapshot.text) await new Promise<void>(resolve => viewport.write(snapshot.text, resolve));
        if (disposed) return;
        setItems(rows => rows.map(item => item.id === selected && item.status !== snapshot.terminal.status ? snapshot.terminal : item));
        if (snapshot.terminal.status === 'running' || snapshot.text.length) timer = setTimeout(() => void receive(), 90);
      } catch (failure) { if (!disposed) report(failure); }
    }
    void receive();
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer.disconnect();
      input.dispose();
      resize.dispose();
      viewport.dispose();
      terminal.current = undefined;
    };
  }, [selected, storageKey]);

  useEffect(syncTheme, [theme]);

  async function closeSession(session: ManualTerminal) {
    if (!api.manualTerminal) return;
    try {
      const closed = await api.manualTerminal({ ...owner, action: 'close', terminal: session.id });
      if (!closed) return;
      const remaining = items.filter(item => item.id !== session.id);
      setItems(remaining);
      setSelected(remaining.at(-1)?.id ?? '');
      if (persistent && !remaining.length) localStorage.removeItem(storageKey);
    } catch (failure) { report(failure); }
  }

  function copySelection() {
    const selection = terminal.current?.getSelection();
    if (selection) void api.copyText(selection).catch(report);
  }

  function sendSelectionToChat() {
    const selection = terminal.current?.getSelection();
    if (selection) onInsert(selection.slice(0, 8000));
  }

  const menuItems: ContextMenuItem[] = active ? [
    { id: 'copy', label: 'Копіювати', icon: <Clipboard size={14} />, onSelect: copySelection },
    { id: 'clear', label: 'Очистити', icon: <Eraser size={14} />, onSelect: () => terminal.current?.clear() },
    { id: 'rename', label: 'Перейменувати', icon: <Pencil size={14} />, separatorBefore: true, onSelect: () => setRename(active.title) },
    { id: 'insert', label: 'Додати виділене до чату', icon: <MessageSquarePlus size={14} />, onSelect: sendSelectionToChat },
    { id: 'close', label: 'Закрити', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => void closeSession(active) },
  ] : [];

  return <>
    <Splitter
      orientation="horizontal"
      invertDelta
      value={height}
      min={140}
      max={520}
      ariaLabel="Розділювач висоти термінала"
      onChange={setHeight}
      onDragStateChange={onDragStateChange}
      onReset={() => setHeight(240)}
    />
    <section className="c2-terminal terminal-panel" aria-label="Інтегрований термінал" data-testid="integrated-terminal" style={{ height }}>
      <div className="c2-terminal__bar">
        <div className="c2-terminal__left">
          <TerminalSquare size={15} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />
          <span className="c2-terminal__title">Термінал</span>
          {active && (
            <span className="c2-badge" title={active.cwd}>
              <Folder size={11} aria-hidden="true" />
              <span style={{ maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{active.cwd}</span>
            </span>
          )}
        </div>

        <div className="c2-terminal__right">
          <div className="c2-tabs terminal-panel__tabs" role="tablist" aria-label="Термінальні сесії">
            {items.map(item => (
              <button
                className={'c2-tab' + (item.id === selected ? ' c2-tab--active' : '')}
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === selected}
                title={item.cwd}
                onClick={() => setSelected(item.id)}
              >
                {item.title}{item.status === 'exited' ? ` (${item.exitCode ?? 0})` : ''}
              </button>
            ))}
          </div>

          {api.manualTerminal && (
            <button
              className="c2-btn c2-btn--ghost c2-btn--sm"
              type="button"
              disabled={spawning}
              aria-label="Новий термінал"
              title="Новий термінал"
              onClick={() => void create()}
            >
              <Plus size={14} />
              <span>Новий термінал</span>
            </button>
          )}
          {active && (
            <>
              <button
                ref={moreBtnRef}
                type="button"
                className="c2-btn c2-btn--icon c2-btn--sm"
                aria-label="Меню термінала"
                title="Дії термінала"
                onClick={() => setMenuState({ open: true, point: null })}
              >
                <MoreHorizontal size={14} />
              </button>
              <button
                type="button"
                className="c2-btn c2-btn--icon c2-btn--sm"
                aria-label="Закрити"
                title="Закрити активну сесію"
                onClick={() => void closeSession(active)}
              >
                <X size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {!api.manualTerminal && (
        <div className="c2-state-box" style={{ padding: 'var(--c2-space-4)' }}>
          <p className="muted">Інтерактивний PowerShell доступний у десктопному Continuum.</p>
        </div>
      )}
      {api.manualTerminal && (
        <details className="terminal-panel__details">
          <summary style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <ChevronDown size={12} aria-hidden="true" />
            <span>{active?.cwd ?? 'Про термінал'}</span>
          </summary>
          <span> PowerShell працює з правами вашого облікового запису Windows. Початкова папка не обмежує ваші команди. Агент має окремі дозволи.</span>
        </details>
      )}
      {error && <p className="alert" role="alert">{error}</p>}

      {active && rename !== undefined && (
        <div style={{ padding: '4px var(--c2-space-2)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <InlineRenameInput
            value={rename}
            ariaLabel="Назва термінала"
            onChange={setRename}
            onCommit={() => {
              const title = rename.trim();
              if (!title) { setRename(undefined); return; }
              void api.manualTerminal?.({ ...owner, action: 'rename', terminal: active.id, title }).then(() => {
                setItems(rows => rows.map(item => item.id === active.id ? { ...item, title } : item));
                setRename(undefined);
              }).catch(report);
            }}
            onCancel={() => setRename(undefined)}
          />
        </div>
      )}

      {active && (
        <div
          ref={element}
          className="c2-terminal__xterm terminal-panel__viewport"
          role="tabpanel"
          aria-label={active.title}
          onContextMenu={(event: MouseEvent<HTMLDivElement>) => {
            event.preventDefault();
            setMenuState({ open: true, point: { x: event.clientX, y: event.clientY } });
          }}
        />
      )}

      {!active && previousTabs.length > 0 && (
        <p className="muted" style={{ padding: 'var(--c2-space-2)' }}>Попередні завершені вкладки: {previousTabs.join(', ')}</p>
      )}

      <ContextMenu
        open={menuState.open}
        onClose={() => setMenuState({ open: false, point: null })}
        cursorPoint={menuState.point}
        anchorRef={menuState.point ? undefined : moreBtnRef}
        align={menuState.point ? 'start' : 'end'}
        ariaLabel="Дії термінала"
        items={menuItems}
      />
    </section>
  </>;
}
