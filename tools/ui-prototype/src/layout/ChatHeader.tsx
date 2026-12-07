import { Globe2, PanelLeft, PanelRight, TerminalSquare } from 'lucide-react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import type { BreadcrumbPart } from '../components/Breadcrumbs';
import { Button } from '../components/Button';
import { ChatSettingsPopover } from '../screens/ChatSettingsPopover';
import { usePrototype } from '../state/store';

const SCREEN_TITLES: Record<string, string> = {
  inbox: 'Вхідні',
  tasks: 'Завдання',
  memory: 'Пам’ять',
  skills: 'Навички',
  autonomy: 'Автономність',
  experiment: 'Експеримент',
  log: 'Журнал активності',
  settings: 'Налаштування',
  gallery: 'Component Gallery',
};

export function ChatHeader({
  effectiveSidebarOpen,
  effectiveRightOpen,
}: {
  effectiveSidebarOpen: boolean;
  effectiveRightOpen: boolean;
}) {
  const { state, dispatch, openRightMode } = usePrototype();
  const activeChat = state.chats.find(c => c.id === state.activeChatId);
  const project = activeChat?.projectId ? state.projects.find(p => p.id === activeChat.projectId) : undefined;

  const crumbs: BreadcrumbPart[] = [];
  if (state.screen === 'chat') {
    if (project) {
      crumbs.push({
        id: 'project',
        label: project.name,
        onClick: () => dispatch({ type: 'OPEN_PROJECT_DIALOG', projectId: project.id }),
      });
    }
    crumbs.push({
      id: 'chat',
      label: activeChat?.title ?? 'Новий чат',
    });
  } else {
    crumbs.push({
      id: 'section',
      label: SCREEN_TITLES[state.screen] ?? 'Continuum',
    });
  }

  return (
    <header className="c2-header" data-testid="chat-header">
      <div className="c2-header__left">
        {!effectiveSidebarOpen ? (
          <Button
            variant="icon"
            label="Показати бічну панель"
            onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { sidebarOpen: true } })}
          >
            <PanelLeft size={17} />
          </Button>
        ) : null}
        <Breadcrumbs items={crumbs} />
      </div>

      <div className="c2-header__actions">
        {state.screen === 'chat' ? <ChatSettingsPopover /> : null}

        <Button
          variant="icon"
          label={effectiveSidebarOpen ? 'Згорнути ліву панель' : 'Показати ліву панель'}
          active={effectiveSidebarOpen}
          onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { sidebarOpen: !effectiveSidebarOpen } })}
        >
          <PanelLeft size={17} />
        </Button>

        {state.screen !== 'settings' ? (
          <>
            <Button
              variant="icon"
              label={effectiveRightOpen ? 'Згорнути праву панель' : 'Відкрити праву робочу область'}
              active={effectiveRightOpen}
              onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { rightOpen: !effectiveRightOpen } })}
            >
              <PanelRight size={17} />
            </Button>

            <Button
              variant="icon"
              label={state.layout.terminalOpen ? 'Згорнути термінал (Ctrl+`)' : 'Відкрити термінал (Ctrl+`)'}
              active={state.layout.terminalOpen}
              onClick={() => dispatch({ type: 'PATCH_LAYOUT', patch: { terminalOpen: !state.layout.terminalOpen } })}
            >
              <TerminalSquare size={17} />
            </Button>

            <Button
              variant="icon"
              label="Відкрити вбудований браузер"
              active={effectiveRightOpen && state.layout.rightMode === 'browser'}
              onClick={() => openRightMode('browser')}
            >
              <Globe2 size={17} />
            </Button>
          </>
        ) : null}
      </div>
    </header>
  );
}
