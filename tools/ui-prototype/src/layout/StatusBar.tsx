import { GitBranch, Loader2 } from 'lucide-react';
import { StatusIndicator } from '../components/Feedback';
import { usePrototype } from '../state/store';

export function StatusBar() {
  const { state } = usePrototype();
  const activeChat = state.chats.find(c => c.id === state.activeChatId);
  const activeTab = state.editorTabs.find(t => t.path === state.activeEditorPath);
  const editorVisible = state.layout.rightOpen && state.layout.rightMode === 'editor' && Boolean(activeTab);

  return (
    <footer className="c2-statusbar" data-testid="status-bar" aria-label="Рядок стану">
      <div className="c2-statusbar__group">
        {activeChat?.folderPath ? (
          <span className="c2-statusbar__item">
            <GitBranch size={12} aria-hidden="true" />
            <span>feature/ui-2-prototype</span>
          </span>
        ) : null}
        <span className="c2-statusbar__item">
          {activeChat?.folderPath ? 'Проєкт готовий (демо)' : 'Незалежний режим'}
        </span>
        {activeChat?.running ? (
          <span className="c2-statusbar__item" style={{ color: 'var(--c2-accent-text)' }}>
            <Loader2 size={12} className="c2-spin" aria-hidden="true" />
            <span>Виконується завдання агента…</span>
          </span>
        ) : null}
      </div>

      <div className="c2-statusbar__group">
        {editorVisible && activeTab ? (
          <>
            <span className="c2-statusbar__item">UTF-8</span>
            <span className="c2-statusbar__item">
              Ряд {activeTab.cursorLine}, Кол {activeTab.cursorCol}
            </span>
          </>
        ) : null}
        <span className="c2-statusbar__item">{state.settings.resourceMode}</span>
        <StatusIndicator
          tone={state.ollamaOnline ? 'success' : 'danger'}
          label={state.ollamaOnline ? 'Ollama (fixture)' : 'Ollama офлайн'}
        />
      </div>
    </footer>
  );
}
