import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import {
  ChevronDown,
  Clipboard,
  ClipboardPaste,
  Eraser,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Plus,
  TerminalSquare,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Button } from '../components/Button';
import { InlineRenameInput } from '../components/Input';
import { ContextMenu } from '../components/Overlay';
import type { ContextMenuItem, CursorPoint } from '../components/Overlay';
import { usePrototype } from '../state/store';

export function IntegratedTerminal() {
  const { state, dispatch } = usePrototype();
  const hostRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const lineBufferRef = useRef('');
  const lastRenderedCountRef = useRef(0);
  const lastRenderedSessionRef = useRef('');
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [menuState, setMenuState] = useState<{ open: boolean; point: CursorPoint | null }>({
    open: false,
    point: null,
  });

  const activeSession = state.terminals.find(t => t.id === state.activeTerminalId) ?? state.terminals[0];
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;

  const syncTheme = () => {
    const term = xtermRef.current;
    const host = hostRef.current;
    if (!term || !host) return;
    const styles = getComputedStyle(host);
    term.options.theme = {
      background: styles.getPropertyValue('--c2-bg-panel').trim() || '#171920',
      foreground: styles.getPropertyValue('--c2-text-primary').trim() || '#ededf5',
      cursor: styles.getPropertyValue('--c2-accent').trim() || '#a99afa',
      selectionBackground: styles.getPropertyValue('--c2-bg-selected').trim() || '#272440',
    };
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !activeSession) return;

    const term = new Terminal({
      scrollback: 3000,
      screenReaderMode: true,
      convertEol: true,
      cursorBlink: true,
      fontSize: 13,
      fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace',
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    xtermRef.current = term;
    fitRef.current = fit;
    syncTheme();
    fit.fit();

    const writePrompt = (cwd: string) => {
      term.write(`\r\n\x1b[35mPS ${cwd}>\x1b[0m `);
    };

    lastRenderedSessionRef.current = activeSession.id;
    lastRenderedCountRef.current = activeSession.lines.length;
    lineBufferRef.current = '';

    for (const line of activeSession.lines) {
      term.writeln(line);
    }
    term.write(`\x1b[35mPS ${activeSession.cwd}>\x1b[0m `);

    const dataSub = term.onData(chunk => {
      const current = activeSessionRef.current;
      if (!current) return;
      for (const ch of chunk) {
        if (ch === '\r') {
          const cmd = lineBufferRef.current;
          lineBufferRef.current = '';
          term.write('\r\n');
          if (cmd.trim()) {
            dispatch({ type: 'RUN_TERMINAL_COMMAND', id: current.id, command: cmd });
          } else {
            writePrompt(current.cwd);
          }
        } else if (ch === '\u007F' || ch === '\b') {
          if (lineBufferRef.current.length > 0) {
            lineBufferRef.current = lineBufferRef.current.slice(0, -1);
            term.write('\b \b');
          }
        } else if (ch >= ' ') {
          lineBufferRef.current += ch;
          term.write(ch);
        }
      }
    });

    const observer = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
      }
    });
    observer.observe(host);

    return () => {
      observer.disconnect();
      dataSub.dispose();
      term.dispose();
      xtermRef.current = null;
      fitRef.current = null;
    };
  }, [activeSession?.id, dispatch]);

  useEffect(() => {
    syncTheme();
  }, [state.theme]);

  useEffect(() => {
    const term = xtermRef.current;
    if (!term || !activeSession) return;
    if (lastRenderedSessionRef.current !== activeSession.id) return;

    if (activeSession.lines.length === 0 && lastRenderedCountRef.current > 0) {
      term.reset();
      term.write(`\x1b[35mPS ${activeSession.cwd}>\x1b[0m `);
      lastRenderedCountRef.current = 0;
      return;
    }

    if (activeSession.lines.length > lastRenderedCountRef.current) {
      const added = activeSession.lines.slice(lastRenderedCountRef.current + 1);
      for (const line of added) {
        term.writeln(line);
      }
      term.write(`\x1b[35mPS ${activeSession.cwd}>\x1b[0m `);
      lastRenderedCountRef.current = activeSession.lines.length;
    }
  }, [activeSession?.id, activeSession?.lines, activeSession?.cwd]);

  const copySelection = () => {
    const selected = xtermRef.current?.getSelection() || activeSession?.lines.at(-1) || '';
    if (selected && navigator.clipboard) {
      void navigator.clipboard.writeText(selected).catch(() => undefined);
    }
    dispatch({ type: 'PUSH_TOAST', toast: { tone: 'info', message: 'Виділений текст термінала скопійовано.' } });
  };

  const pasteIntoTerminal = async () => {
    let text = 'git status';
    if (navigator.clipboard?.readText) {
      try {
        const clip = await navigator.clipboard.readText();
        if (clip) text = clip;
      } catch {
      }
    }
    const clean = text.replace(/\r?\n/g, ' ').trim();
    if (!clean || !activeSession) return;
    lineBufferRef.current += clean;
    xtermRef.current?.write(clean);
  };

  const sendSelectionToChat = () => {
    const selected = xtermRef.current?.getSelection() || activeSession?.lines.slice(-3).join('\n') || '';
    if (!selected) return;
    dispatch({
      type: 'SET_COMPOSER_TEXT',
      text: (state.composerText ? state.composerText + '\n' : '') + '```\n' + selected.slice(0, 1200) + '\n```',
    });
    dispatch({ type: 'PUSH_TOAST', toast: { tone: 'success', message: 'Фрагмент виводу додано до Composer.' } });
  };

  const menuItems: ContextMenuItem[] = activeSession
    ? [
        { id: 'copy', label: 'Копіювати', icon: <Clipboard size={14} />, onSelect: copySelection },
        { id: 'paste', label: 'Вставити', icon: <ClipboardPaste size={14} />, onSelect: () => void pasteIntoTerminal() },
        {
          id: 'clear',
          label: 'Очистити',
          icon: <Eraser size={14} />,
          onSelect: () => dispatch({ type: 'CLEAR_TERMINAL', id: activeSession.id }),
        },
        {
          id: 'rename',
          label: 'Перейменувати вкладку',
          icon: <Pencil size={14} />,
          separatorBefore: true,
          onSelect: () => {
            setRenamingId(activeSession.id);
            setRenameText(activeSession.title);
          },
        },
        {
          id: 'add-chat',
          label: 'Додати виділене до чату',
          icon: <MessageSquarePlus size={14} />,
          onSelect: sendSelectionToChat,
        },
        {
          id: 'close',
          label: 'Закрити сесію',
          icon: <Trash2 size={14} />,
          danger: true,
          separatorBefore: true,
          onSelect: () => dispatch({ type: 'CLOSE_TERMINAL', id: activeSession.id }),
        },
      ]
    : [];

  const handleViewportContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setMenuState({ open: true, point: { x: event.clientX, y: event.clientY } });
  };

  return (
    <section
      className="c2-terminal"
      aria-label="Інтегрований термінал"
      data-testid="integrated-terminal"
      style={{ height: `${state.layout.terminalHeight}px` }}
    >
      <div className="c2-terminal__bar">
        <div className="c2-terminal__left">
          <TerminalSquare size={15} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />
          <span className="c2-terminal__title">Термінал</span>
          <span className="c2-badge">Симуляція</span>
        </div>

        <div className="c2-terminal__right">
          <div className="c2-tabs" role="tablist" aria-label="Термінальні сесії">
            {state.terminals.map(session => {
              const selected = session.id === activeSession?.id;
              if (renamingId === session.id) {
                return (
                  <div key={session.id} style={{ width: '130px' }}>
                    <InlineRenameInput
                      value={renameText}
                      ariaLabel="Нова назва термінала"
                      onChange={setRenameText}
                      onCommit={() => {
                        dispatch({ type: 'RENAME_TERMINAL', id: session.id, title: renameText });
                        setRenamingId(null);
                      }}
                      onCancel={() => setRenamingId(null)}
                    />
                  </div>
                );
              }
              return (
                <button
                  key={session.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`c2-tab ${selected ? 'c2-tab--active' : ''}`.trim()}
                  title={session.cwd}
                  onClick={() => dispatch({ type: 'SELECT_TERMINAL', id: session.id })}
                >
                  <span>{session.title}</span>
                </button>
              );
            })}
          </div>

          <Button
            variant="icon"
            size="sm"
            label="Створити новий термінал"
            onClick={() => dispatch({ type: 'CREATE_TERMINAL' })}
          >
            <Plus size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            buttonRef={moreBtnRef}
            label="Меню термінала"
            disabled={!activeSession}
            onClick={() => setMenuState({ open: true, point: null })}
          >
            <MoreHorizontal size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Закрити активну сесію"
            disabled={!activeSession}
            onClick={() => activeSession && dispatch({ type: 'CLOSE_TERMINAL', id: activeSession.id })}
          >
            <X size={14} />
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Згорнути панель термінала"
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { terminalOpen: false } })}
          >
            <ChevronDown size={14} />
          </Button>
        </div>
      </div>

      <div
        ref={hostRef}
        className="c2-terminal__xterm"
        role="tabpanel"
        aria-label={activeSession?.title ?? 'Термінал'}
        data-session-id={activeSession?.id ?? ''}
        data-buffer-lines={activeSession?.lines.length ?? 0}
        onContextMenu={handleViewportContextMenu}
        onClick={() => xtermRef.current?.focus()}
      />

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
  );
}
