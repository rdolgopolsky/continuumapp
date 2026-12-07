import {
  Activity,
  Archive,
  Atom,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  Folder,
  FolderPlus,
  History,
  Inbox,
  LayoutGrid,
  Loader2,
  MessageSquare,
  MessageSquareDashed,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Button } from '../components/Button';
import { StatusIndicator } from '../components/Feedback';
import { InlineRenameInput } from '../components/Input';
import { ListItem } from '../components/ListItem';
import { ContextMenu } from '../components/Overlay';
import type { ContextMenuItem, CursorPoint } from '../components/Overlay';
import { ScrollPanel } from '../components/ScrollPanel';
import { usePrototype } from '../state/store';
import type { DemoChat, DemoProject, PrimaryScreen } from '../state/types';

const NAV_ITEMS: Array<{ id: PrimaryScreen; label: string; icon: typeof Inbox }> = [
  { id: 'inbox', label: 'Вхідні', icon: Inbox },
  { id: 'tasks', label: 'Завдання', icon: LayoutGrid },
  { id: 'memory', label: 'Пам’ять', icon: BookOpen },
  { id: 'skills', label: 'Навички', icon: Sparkles },
  { id: 'autonomy', label: 'Автономність', icon: Atom },
  { id: 'experiment', label: 'Експеримент', icon: Activity },
  { id: 'log', label: 'Журнал активності', icon: History },
];

export function Sidebar({ width }: { width: number }) {
  const { state, dispatch } = usePrototype();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renamingProjectId, setRenamingProjectId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const [chatMenu, setChatMenu] = useState<{ chat: DemoChat | null; point: CursorPoint | null }>({
    chat: null,
    point: null,
  });
  const [projMenu, setProjMenu] = useState<{ project: DemoProject | null; point: CursorPoint | null }>({
    project: null,
    point: null,
  });
  const anchorBtnRef = useRef<HTMLButtonElement | null>(null);

  const unreadCount = state.inbox.filter(i => i.unread).length;
  const activeProjects = state.projects.filter(p => !p.archived);
  const archivedProjects = state.projects.filter(p => p.archived);
  const independentChats = state.chats.filter(c => !c.projectId && !c.archived);
  const archivedChats = state.chats.filter(c => c.archived);

  const exportDemoChat = (chat: DemoChat) => {
    const msgs = state.messages.filter(m => m.chatId === chat.id);
    const md = `# ${chat.title}\n\n` + msgs.map(m => `## ${m.role}\n${m.content}`).join('\n\n');
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(md).catch(() => undefined);
    }
    dispatch({ type: 'PUSH_TOAST', toast: { tone: 'success', message: `Експортовано Markdown чату «${chat.title}» у буфер (демо).` } });
  };

  const buildChatMenuItems = (chat: DemoChat): ContextMenuItem[] => [
    {
      id: 'rename',
      label: 'Перейменувати',
      icon: <Pencil size={14} />,
      onSelect: () => {
        setRenamingChatId(chat.id);
        setRenameText(chat.title);
      },
    },
    {
      id: 'pin',
      label: chat.pinned ? 'Відкріпити' : 'Закріпити',
      icon: <Pin size={14} />,
      onSelect: () => dispatch({ type: 'UPDATE_CHAT', chatId: chat.id, patch: { pinned: !chat.pinned } }),
    },
    {
      id: 'move',
      label: chat.projectId ? 'Зробити незалежним чатом' : 'Перемістити до Continuum Arcade',
      icon: <Folder size={14} />,
      onSelect: () => {
        const targetProj = state.projects.find(p => !p.archived && p.id !== chat.projectId);
        dispatch({
          type: 'UPDATE_CHAT',
          chatId: chat.id,
          patch: chat.projectId
            ? { projectId: null, folderPath: null }
            : { projectId: targetProj?.id ?? null, folderPath: targetProj?.folderPath ?? null },
        });
      },
    },
    {
      id: 'archive',
      label: chat.archived ? 'Відновити з архіву' : 'Архівувати',
      icon: <Archive size={14} />,
      onSelect: () => dispatch({ type: 'UPDATE_CHAT', chatId: chat.id, patch: { archived: !chat.archived } }),
    },
    {
      id: 'export',
      label: 'Експортувати',
      icon: <Download size={14} />,
      onSelect: () => exportDemoChat(chat),
    },
    {
      id: 'delete',
      label: 'Видалити',
      icon: <Trash2 size={14} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => dispatch({ type: 'DELETE_CHAT', chatId: chat.id }),
    },
  ];

  const buildProjectMenuItems = (project: DemoProject): ContextMenuItem[] => [
    {
      id: 'new-chat',
      label: 'Новий чат',
      icon: <Plus size={14} />,
      onSelect: () => dispatch({ type: 'CREATE_CHAT', projectId: project.id }),
    },
    {
      id: 'settings',
      label: 'Налаштування',
      icon: <Settings2 size={14} />,
      onSelect: () => dispatch({ type: 'OPEN_PROJECT_DIALOG', projectId: project.id }),
    },
    {
      id: 'rename',
      label: 'Перейменувати',
      icon: <Pencil size={14} />,
      onSelect: () => {
        setRenamingProjectId(project.id);
        setRenameText(project.name);
      },
    },
    {
      id: 'pin',
      label: project.pinned ? 'Відкріпити' : 'Закріпити',
      icon: <Pin size={14} />,
      onSelect: () =>
        dispatch({
          type: 'SAVE_PROJECT',
          project: { ...project, pinned: !project.pinned },
        }),
    },
    {
      id: 'archive',
      label: project.archived ? 'Відновити' : 'Архівувати',
      icon: <Archive size={14} />,
      onSelect: () =>
        dispatch({
          type: 'SAVE_PROJECT',
          project: { ...project, archived: !project.archived },
        }),
    },
    {
      id: 'delete',
      label: 'Видалити',
      icon: <Trash2 size={14} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => dispatch({ type: 'DELETE_PROJECT', projectId: project.id }),
    },
  ];

  const renderChatRow = (chat: DemoChat) => {
    const selected = state.screen === 'chat' && state.activeChatId === chat.id;
    if (renamingChatId === chat.id) {
      return (
        <div key={chat.id} style={{ padding: '2px 4px' }}>
          <InlineRenameInput
            value={renameText}
            ariaLabel={`Перейменувати чат ${chat.title}`}
            onChange={setRenameText}
            onCommit={() => {
              if (renameText.trim()) {
                dispatch({ type: 'UPDATE_CHAT', chatId: chat.id, patch: { title: renameText.trim() } });
              }
              setRenamingChatId(null);
            }}
            onCancel={() => setRenamingChatId(null)}
          />
        </div>
      );
    }

    return (
      <ListItem
        key={chat.id}
        title={chat.title}
        selected={selected}
        icon={
          chat.running ? (
            <Loader2 size={14} className="c2-spin" style={{ color: 'var(--c2-accent)' }} />
          ) : chat.temporary ? (
            <MessageSquareDashed size={14} />
          ) : (
            <MessageSquare size={14} />
          )
        }
        trailing={chat.unread ? <span className="c2-sidebar__unread-dot" aria-label="Непрочитаний чат" /> : null}
        actions={
          <Button
            variant="icon"
            size="sm"
            label={`Дії чату ${chat.title}`}
            onClick={event => {
              event.stopPropagation();
              anchorBtnRef.current = event.currentTarget;
              setChatMenu({ chat, point: null });
            }}
          >
            <MoreHorizontal size={14} />
          </Button>
        }
        onClick={() => dispatch({ type: 'SELECT_CHAT', chatId: chat.id })}
        onContextMenu={(event: MouseEvent<HTMLDivElement>) => {
          event.preventDefault();
          setChatMenu({ chat, point: { x: event.clientX, y: event.clientY } });
        }}
      />
    );
  };

  return (
    <aside className="c2-sidebar" aria-label="Головна навігація" data-testid="sidebar" style={{ width: `${width}px` }}>
      <div className="c2-sidebar__top">
        <div className="c2-sidebar__brand">
          <div className="c2-sidebar__logo">
            <span className="c2-sidebar__mark" aria-hidden="true">
              <Sparkles size={15} />
            </span>
            <span>Continuum</span>
          </div>
          <span className="c2-badge c2-badge--accent">UI 2.0</span>
        </div>

        <div className="c2-sidebar__actions">
          <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'CREATE_CHAT', projectId: null })}>
            <Plus size={14} />
            <span>Новий чат</span>
          </Button>
          <Button
            variant="icon"
            size="sm"
            label="Тимчасовий чат"
            onClick={() => dispatch({ type: 'CREATE_CHAT', projectId: null, temporary: true })}
          >
            <MessageSquareDashed size={15} />
          </Button>
        </div>
      </div>

      <nav className="c2-sidebar__nav" aria-label="Розділи Continuum">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = state.screen === id;
          return (
            <button
              key={id}
              type="button"
              className={`c2-nav-item ${active ? 'c2-nav-item--active' : ''}`.trim()}
              aria-current={active ? 'page' : undefined}
              onClick={() => dispatch({ type: 'SET_SCREEN', screen: id })}
            >
              <Icon size={15} aria-hidden="true" />
              <span className="c2-nav-item__label">{label}</span>
              {id === 'inbox' && unreadCount > 0 ? <span className="c2-nav-item__count">{unreadCount}</span> : null}
            </button>
          );
        })}
      </nav>

      <ScrollPanel className="c2-sidebar__lists">
        <div className="c2-sidebar__section">
          <div className="c2-sidebar__heading">
            <span>Проєкти</span>
            <Button
              variant="icon"
              size="sm"
              label="Створити новий проєкт"
              onClick={() => dispatch({ type: 'OPEN_PROJECT_DIALOG', projectId: null })}
            >
              <FolderPlus size={13} />
            </Button>
          </div>

          {activeProjects.map(project => {
            const projChats = state.chats.filter(c => c.projectId === project.id && !c.archived);
            return (
              <div key={project.id} style={{ display: 'grid', gap: '1px' }}>
                {renamingProjectId === project.id ? (
                  <div style={{ padding: '2px 4px' }}>
                    <InlineRenameInput
                      value={renameText}
                      ariaLabel={`Перейменувати проєкт ${project.name}`}
                      onChange={setRenameText}
                      onCommit={() => {
                        if (renameText.trim()) {
                          dispatch({ type: 'SAVE_PROJECT', project: { ...project, name: renameText.trim() } });
                        }
                        setRenamingProjectId(null);
                      }}
                      onCancel={() => setRenamingProjectId(null)}
                    />
                  </div>
                ) : (
                  <ListItem
                    title={project.name}
                    icon={
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        {project.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        <Folder size={14} />
                      </span>
                    }
                    actions={
                      <>
                        <Button
                          variant="icon"
                          size="sm"
                          label={`Новий чат у проєкті ${project.name}`}
                          onClick={event => {
                            event.stopPropagation();
                            dispatch({ type: 'CREATE_CHAT', projectId: project.id });
                          }}
                        >
                          <Plus size={13} />
                        </Button>
                        <Button
                          variant="icon"
                          size="sm"
                          label={`Меню проєкту ${project.name}`}
                          onClick={event => {
                            event.stopPropagation();
                            anchorBtnRef.current = event.currentTarget;
                            setProjMenu({ project, point: null });
                          }}
                        >
                          <MoreHorizontal size={13} />
                        </Button>
                      </>
                    }
                    onClick={() => dispatch({ type: 'TOGGLE_PROJECT_COLLAPSE', projectId: project.id })}
                    onContextMenu={(event: MouseEvent<HTMLDivElement>) => {
                      event.preventDefault();
                      setProjMenu({ project, point: { x: event.clientX, y: event.clientY } });
                    }}
                  />
                )}

                {!project.collapsed && projChats.length > 0 ? (
                  <div className="c2-sidebar__project-chats" role="group" aria-label={`Чати проєкту ${project.name}`}>
                    {projChats.map(renderChatRow)}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="c2-sidebar__section">
          <div className="c2-sidebar__heading">
            <span>Звичайні чати</span>
          </div>
          {independentChats.map(renderChatRow)}
        </div>

        {archivedChats.length > 0 || archivedProjects.length > 0 ? (
          <div className="c2-sidebar__section">
            <button
              type="button"
              className="c2-sidebar__heading"
              aria-expanded={archiveOpen}
              onClick={() => setArchiveOpen(prev => !prev)}
            >
              <span>Архів ({archivedChats.length + archivedProjects.length})</span>
              {archiveOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            {archiveOpen ? (
              <div style={{ display: 'grid', gap: '2px' }}>
                {archivedProjects.map(proj => (
                  <ListItem
                    key={proj.id}
                    title={proj.name}
                    icon={<Folder size={14} />}
                    onClick={() => dispatch({ type: 'OPEN_PROJECT_DIALOG', projectId: proj.id })}
                  />
                ))}
                {archivedChats.map(renderChatRow)}
              </div>
            ) : null}
          </div>
        ) : null}
      </ScrollPanel>

      <div className="c2-sidebar__footer">
        <Button
          variant="ghost"
          size="sm"
          active={state.screen === 'settings'}
          onClick={() => dispatch({ type: 'SET_SCREEN', screen: 'settings' })}
        >
          <Settings2 size={14} />
          <span>Налаштування</span>
        </Button>

        <button
          type="button"
          title="Перемкнути демонстраційний стан Ollama"
          onClick={() => dispatch({ type: 'TOGGLE_OLLAMA' })}
        >
          <StatusIndicator
            tone={state.ollamaOnline ? 'success' : 'danger'}
            label={state.ollamaOnline ? 'Ollama' : 'Офлайн'}
          />
        </button>
      </div>

      <ContextMenu
        open={Boolean(chatMenu.chat)}
        onClose={() => setChatMenu({ chat: null, point: null })}
        cursorPoint={chatMenu.point}
        anchorRef={chatMenu.point ? undefined : anchorBtnRef}
        ariaLabel={chatMenu.chat ? `Дії чату ${chatMenu.chat.title}` : 'Дії чату'}
        items={chatMenu.chat ? buildChatMenuItems(chatMenu.chat) : []}
      />

      <ContextMenu
        open={Boolean(projMenu.project)}
        onClose={() => setProjMenu({ project: null, point: null })}
        cursorPoint={projMenu.point}
        anchorRef={projMenu.point ? undefined : anchorBtnRef}
        ariaLabel={projMenu.project ? `Дії проєкту ${projMenu.project.name}` : 'Дії проєкту'}
        items={projMenu.project ? buildProjectMenuItems(projMenu.project) : []}
      />
    </aside>
  );
}
