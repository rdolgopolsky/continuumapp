import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { ManualTerminal } from '../contracts';
import { api } from './controls';

export function TerminalPanel({profile, chat, persistent, initialPath, createRequest, theme, onInsert}: {
  profile: string;
  chat: string;
  persistent: boolean;
  initialPath?: string;
  createRequest: number;
  theme: string;
  onInsert: (text: string) => void;
}) {
  const [items, setItems] = useState<ManualTerminal[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [height, setHeight] = useState(240);
  const [spawning, setSpawning] = useState(false);
  const [previousTabs, setPreviousTabs] = useState<string[]>([]);
  const [rename, setRename] = useState<string>();
  const element = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | undefined>(undefined);
  const handledCreate = useRef(0);
  const owner = {profile, chat};
  const storageKey = `continuum-terminal:${profile}:${chat}`;
  const active = items.find(item => item.id === selected);

  function syncTheme() {
    if (!terminal.current || !element.current) return;
    const colors = getComputedStyle(element.current);
    terminal.current.options.theme = {
      background:colors.getPropertyValue('--rail').trim(), foreground:colors.getPropertyValue('--text').trim(), cursor:colors.getPropertyValue('--accent').trim(),
      selectionBackground:colors.getPropertyValue('--accent-wash').trim(),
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
      const item = await api.manualTerminal({...owner, action:'create', path});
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
        const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as {height?: number; tabs?: string[]; selected?: string} | null;
        if (typeof saved?.height === 'number') setHeight(Math.max(120, Math.min(520, saved.height)));
        if (Array.isArray(saved?.tabs)) setPreviousTabs(saved.tabs.filter(title => typeof title === 'string').slice(0, 8));
        if (typeof saved?.selected === 'string') priorSelection = saved.selected;
      } catch { }
    }
    void api.manualTerminal?.({...owner, action:'list'}).then(rows => {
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
      localStorage.setItem(storageKey, JSON.stringify({height, selected, tabs:items.length ? items.map(item => item.title) : previousTabs}));
    }
  }, [storageKey, persistent, height, items, previousTabs, selected]);

  useEffect(() => {
    const invoke = api.manualTerminal;
    if (!selected || !element.current || !invoke) return;
    const target = {...owner, terminal:selected};
    const viewport = new Terminal({scrollback:3000, screenReaderMode:true, convertEol:false, cursorBlink:true});
    terminal.current = viewport;
    const fit = new FitAddon();
    viewport.loadAddon(fit);
    viewport.open(element.current);
    syncTheme();
    const input = viewport.onData(text => {
      for (let start = 0; start < text.length; start += 16_000) {
        void invoke({...target, action:'write', text:text.slice(start, start + 16_000)}).catch(report);
      }
    });
    const resize = viewport.onResize(({cols, rows}) => void invoke({...target, action:'resize', cols, rows}).catch(report));
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(element.current);
    fit.fit();
    let disposed = false;
    let offset = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function receive() {
      try {
        const snapshot = await invoke!({...target, action:'read', offset});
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

  async function close() {
    if (!active || !api.manualTerminal) return;
    try {
      const closed = await api.manualTerminal({...owner, action:'close', terminal:active.id});
      if (!closed) return;
      const remaining = items.filter(item => item.id !== active.id);
      setItems(remaining);
      setSelected(remaining.at(-1)?.id ?? '');
      if (persistent && !remaining.length) localStorage.removeItem(storageKey);
    } catch (failure) { report(failure); }
  }

  return <section className="terminal-panel" aria-label="Інтегрований термінал" style={{height}}>
    <label className="terminal-panel__size">Висота <input type="range" min={120} max={520} value={height} onChange={event => setHeight(event.target.valueAsNumber)} /></label>
    <div className="terminal-panel__tabs" role="tablist" aria-label="Термінальні сесії">
      {items.map(item => <button className="button" key={item.id} type="button" role="tab" aria-selected={item.id === selected} onClick={() => setSelected(item.id)}>{item.title}{item.status === 'exited' ? ` (${item.exitCode ?? 0})` : ''}</button>)}
      {api.manualTerminal && <button className="button" type="button" disabled={spawning} onClick={() => void create()}>Новий термінал</button>}
    </div>
    {!api.manualTerminal && <p className="muted">Інтерактивний PowerShell доступний у десктопному Continuum.</p>}
    {api.manualTerminal && <details className="terminal-panel__details"><summary>{active?.cwd ?? 'Про термінал'}</summary>PowerShell працює з правами вашого облікового запису Windows. Початкова папка не обмежує ваші команди. Агент має окремі дозволи.</details>}
    {error && <p className="alert" role="alert">{error}</p>}
    {active && <>
      <div className="terminal-panel__actions">
        <button className="button" type="button" onClick={() => setRename(active.title)}>Перейменувати</button>
        <button className="button" type="button" onClick={() => terminal.current?.clear()}>Очистити</button>
        <button className="button" type="button" onClick={() => {
          const selection = terminal.current?.getSelection();
          if (selection) void api.copyText(selection).catch(report);
        }}>Копіювати</button>
        <button className="button" type="button" onClick={() => {
          const selection = terminal.current?.getSelection();
          if (selection) onInsert(selection.slice(0, 8000));
        }}>Додати виділене до чату</button>
        <button className="button" type="button" onClick={() => void close()}>Закрити</button>
      </div>
      {rename !== undefined && <form className="terminal-panel__actions" onSubmit={event => {
        event.preventDefault();
        const title = rename.trim();
        if (!title) return;
        void api.manualTerminal?.({...owner, action:'rename', terminal:active.id, title}).then(() => {
          setItems(rows => rows.map(item => item.id === active.id ? {...item, title} : item));
          setRename(undefined);
        }).catch(report);
      }}><input aria-label="Назва термінала" value={rename} maxLength={80} onChange={event => setRename(event.target.value)} /><button className="button">Зберегти назву</button><button className="button" type="button" onClick={() => setRename(undefined)}>Скасувати</button></form>}
      <div ref={element} className="terminal-panel__viewport" role="tabpanel" aria-label={active.title} />
    </>}
    {!active && previousTabs.length > 0 && <p className="muted">Попередні завершені вкладки: {previousTabs.join(', ')}</p>}
  </section>;
}
