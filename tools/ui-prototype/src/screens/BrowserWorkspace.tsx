import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Globe2,
  Plus,
  RotateCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '../components/Button';
import { BROWSER_FIXTURE_PAGES } from '../fixtures/browser';
import { usePrototype } from '../state/store';

export function BrowserWorkspace() {
  const { state, dispatch } = usePrototype();
  const activeTab = state.browserTabs.find(t => t.id === state.activeBrowserTabId) ?? state.browserTabs[0];
  if (!activeTab) return null;

  const page = BROWSER_FIXTURE_PAGES[activeTab.pageKey];

  return (
    <div className="c2-browser" data-testid="browser-workspace">
      <div className="c2-editor-tabs" role="tablist" aria-label="Вкладки демонстраційного браузера">
        {state.browserTabs.map(tab => {
          const selected = tab.id === activeTab.id;
          return (
            <div key={tab.id} role="tab" aria-selected={selected} className={`c2-editor-tab ${selected ? 'c2-editor-tab--active' : ''}`.trim()}>
              <button
                type="button"
                title={tab.url}
                onClick={() => dispatch({ type: 'BROWSER_SELECT_TAB', id: tab.id })}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}
              >
                <Globe2 size={13} aria-hidden="true" />
                <span className="c2-editor-tab__name">{tab.title}</span>
              </button>
              {state.browserTabs.length > 1 ? (
                <Button
                  variant="icon"
                  size="sm"
                  label={`Закрити вкладку ${tab.title}`}
                  onClick={() => dispatch({ type: 'BROWSER_CLOSE_TAB', id: tab.id })}
                >
                  <X size={12} />
                </Button>
              ) : null}
            </div>
          );
        })}
        <Button
          variant="icon"
          size="sm"
          label="Нова вкладка браузера"
          onClick={() => dispatch({ type: 'BROWSER_NEW_TAB' })}
          style={{ alignSelf: 'center', marginLeft: '4px' }}
        >
          <Plus size={14} />
        </Button>
      </div>

      <div className="c2-browser__nav">
        <Button
          variant="icon"
          size="sm"
          label="Назад"
          disabled={activeTab.historyIndex <= 0}
          onClick={() => dispatch({ type: 'BROWSER_HISTORY', direction: 'back' })}
        >
          <ArrowLeft size={14} />
        </Button>
        <Button
          variant="icon"
          size="sm"
          label="Вперед"
          disabled={activeTab.historyIndex >= activeTab.history.length - 1}
          onClick={() => dispatch({ type: 'BROWSER_HISTORY', direction: 'forward' })}
        >
          <ArrowRight size={14} />
        </Button>
        <Button
          variant="icon"
          size="sm"
          label="Оновити сторінку"
          onClick={() => dispatch({ type: 'BROWSER_HISTORY', direction: 'reload' })}
        >
          <RotateCw size={14} />
        </Button>

        <select
          aria-label="Адресний рядок локальних fixtures"
          className="c2-select"
          style={{ height: '26px', padding: '2px 8px', fontSize: 'var(--c2-fs-secondary)', flex: 1 }}
          value={activeTab.pageKey}
          onChange={event =>
            dispatch({
              type: 'BROWSER_NAVIGATE',
              pageKey: event.target.value as 'arcade' | 'tokens' | 'docs',
            })
          }
        >
          <option value="arcade">{BROWSER_FIXTURE_PAGES.arcade.url}</option>
          <option value="tokens">{BROWSER_FIXTURE_PAGES.tokens.url}</option>
          <option value="docs">{BROWSER_FIXTURE_PAGES.docs.url}</option>
        </select>

        <Button
          variant="icon"
          size="sm"
          label="Зробити скриншот у чат"
          onClick={() =>
            dispatch({
              type: 'ADD_ATTACHMENT',
              attachment: {
                id: `shot-${Date.now()}`,
                name: `screenshot-${activeTab.pageKey}.png`,
                kind: 'image',
                sizeLabel: '48 КБ',
              },
            })
          }
        >
          <Camera size={14} />
        </Button>
      </div>

      <div className="c2-pane-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          {[390, 768, 1280].map(w => (
            <Button
              key={w}
              variant="ghost"
              size="sm"
              active={activeTab.viewportWidth === w}
              onClick={() => dispatch({ type: 'BROWSER_SET_VIEWPORT', width: w })}
            >
              {w}px
            </Button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          active={activeTab.allowedForAgent}
          onClick={() => dispatch({ type: 'BROWSER_TOGGLE_ALLOW_AGENT' })}
        >
          <ShieldCheck size={14} /> {activeTab.allowedForAgent ? 'Дозволено агенту' : 'Лише перегляд'}
        </Button>
      </div>

      <div className="c2-browser__viewport">
        <iframe
          title={page.title}
          srcDoc={page.html}
          sandbox=""
          className="c2-browser__iframe"
          style={{ width: `min(100%, ${activeTab.viewportWidth}px)` }}
        />
      </div>
    </div>
  );
}
