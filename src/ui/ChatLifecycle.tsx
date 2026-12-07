import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  MessageSquare,
  MessageSquareDashed,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import { chatMemoryPolicies, chatPermissionPresets, chatRetentions } from '../contracts';
import type { Chat, ChatConversion, ChatDeleteMode, ChatMemoryPolicy, ChatPermissionPreset, ChatRetention, PickedFolderPreview, Project, State, WorkspacePermissions } from '../contracts';
import { api, chatPresetLabels, date, permissionLabels, resolveUiPresetPermissions } from './controls';
import { OverlayMenu } from './OverlayMenu';
import { ContextMenu } from '../../shared/ui/components/Overlay';
import type { CursorPoint } from '../../shared/ui/components/Overlay';

type ChatModal = { chat: Chat; action: 'rename' | 'delete' | 'convert' | 'move' };
const labels: Record<ChatMemoryPolicy, string> = {
  normal: 'Читання й запис',
  'read-only': 'Лише читання',
  'write-only': 'Лише запис',
  isolated: 'Читання і запис вимкнено',
};
const retentionLabels: Record<ChatRetention, string> = {
  manual: 'До ручного видалення',
  hour: '1 година',
  day: '24 години',
  week: '7 днів',
  'task-completed': 'Після завершення завдання',
};
const deletionLabels: Record<ChatDeleteMode, string> = {
  keep: 'Видалити чат, зберегти пам’ять',
  forget: 'Видалити чат разом із пам’яттю',
  select: 'Вибрати, що залишити в пам’яті',
};
const conversionLabels: Record<ChatConversion, string> = {
  history: 'Зберегти історію без запису пам’яті',
  future: 'Зберегти історію та дозволити подальший запис',
  consolidate: 'Зберегти історію та консолідувати корисні факти',
};

function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '');
}

function ChatRow({
  chat,
  current,
  archive,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onContextMenu,
  onOpen,
  onShowModal,
  run,
  update,
}: {
  chat: Chat;
  current?: Chat;
  archive: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onContextMenu: (point: CursorPoint) => void;
  onOpen: (chat: Chat) => void;
  onShowModal: (chat: Chat, action: ChatModal['action'], trigger: HTMLButtonElement | null) => void;
  run: (action: () => Promise<unknown>) => Promise<void>;
  update: (state: State, deletedId?: string) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = current?.id === chat.id;

  const act = (action: () => void) => {
    onCloseMenu();
    action();
  };

  return <div
    className={'c2-list-item chat-history__row' + (selected ? ' c2-list-item--selected' : '')}
    onContextMenu={event => {
      if (chat.deleting) return;
      event.preventDefault();
      onContextMenu({ x: event.clientX, y: event.clientY });
    }}
  >
    <button
      type="button"
      className={'c2-list-item__body chat-history__title' + (selected ? ' chat-history__title--active' : '')}
      title={chat.title}
      disabled={chat.deleting}
      onClick={() => onOpen(chat)}
      style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, textAlign: 'left' }}
    >
      {chat.temporary ? <MessageSquareDashed size={14} aria-hidden="true" /> : <MessageSquare size={14} aria-hidden="true" />}
      <span className="c2-list-item__title">
        {chat.title}
        {chat.temporary && <small className="chat-history__mark">Тимчасовий</small>}
        {chat.deleting && <small className="chat-history__mark">Очищення</small>}
      </span>
      {!archive && chat.unread > 0 && <b className="c2-nav-item__count" aria-label={'Непрочитаних ' + chat.unread}>{chat.unread}</b>}
    </button>
    <span className="c2-list-item__actions">
      <button
        ref={triggerRef}
        type="button"
        className="c2-btn c2-btn--icon c2-btn--sm"
        data-chat-menu={chat.id}
        aria-label={'Дії чату ' + chat.title}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        disabled={chat.deleting}
        onClick={onToggleMenu}
      >
        <MoreHorizontal size={14} />
      </button>
    </span>
    <OverlayMenu
      open={menuOpen}
      onClose={onCloseMenu}
      anchorRef={triggerRef}
      align="end"
      minWidth={210}
      ariaLabel={'Дії чату ' + chat.title}
      anchorIdentity={chat.id}
      className="chat-history__overlay"
    >
      <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => act(() => onShowModal(chat, 'rename', triggerRef.current))}>
        Перейменувати
      </button>
      {api.moveChat && (
        <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => act(() => onShowModal(chat, 'move', triggerRef.current))}>
          Перенести в проєкт
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        className="overlay-menu__item"
        onClick={() => act(() => void run(async () => update(await api.updateChat({ chat: chat.id, pinned: !chat.pinned }))))}
      >
        {chat.pinned ? 'Відкріпити' : 'Закріпити'}
      </button>
      <button
        type="button"
        role="menuitem"
        className="overlay-menu__item"
        onClick={() => act(() => void run(async () => update(await api.updateChat({ chat: chat.id, archived: !chat.archived }))))}
      >
        {archive ? 'Відновити з архіву' : 'Архівувати'}
      </button>
      <button
        type="button"
        role="menuitem"
        className="overlay-menu__item"
        onClick={() => act(() => void run(() => api.exportChat({ chat: chat.id, format: 'md' })))}
      >
        Експорт Markdown
      </button>
      <button
        type="button"
        role="menuitem"
        className="overlay-menu__item"
        onClick={() => act(() => void run(() => api.exportChat({ chat: chat.id, format: 'json' })))}
      >
        Експорт JSON
      </button>
      {chat.temporary && (
        <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => act(() => onShowModal(chat, 'convert', triggerRef.current))}>
          Перетворити на звичайний чат
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        className="overlay-menu__item overlay-menu__item--danger chat-history__danger"
        onClick={() => act(() => onShowModal(chat, 'delete', triggerRef.current))}
      >
        {chat.temporary ? 'Завершити тимчасовий чат' : 'Видалити'}
      </button>
    </OverlayMenu>
  </div>;
}

function ProjectHeaderRow({
  project,
  active,
  menuOpen,
  onToggleCollapse,
  onOpenProject,
  onOpenSettings,
  onNewChat,
  onToggleMenu,
  onCloseMenu,
  onContextMenu,
  onUpdateProject,
  onDeleteProject,
}: {
  project: Project;
  active: boolean;
  menuOpen: boolean;
  onToggleCollapse: () => void;
  onOpenProject: () => void;
  onOpenSettings: () => void;
  onNewChat: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onContextMenu: (point: CursorPoint) => void;
  onUpdateProject: (patch: Parameters<NonNullable<typeof api.updateProject>>[0]) => Promise<void>;
  onDeleteProject: (trigger: HTMLButtonElement | null) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);

  return <div
    className={'c2-list-item project-group__row' + (active ? ' c2-list-item--selected' : '')}
    onContextMenu={event => {
      event.preventDefault();
      onContextMenu({ x: event.clientX, y: event.clientY });
    }}
  >
    <button
      type="button"
      className="c2-btn c2-btn--icon c2-btn--sm project-group__chevron"
      aria-label={(project.collapsed ? 'Розгорнути проєкт ' : 'Згорнути проєкт ') + project.name}
      aria-expanded={!project.collapsed}
      onClick={onToggleCollapse}
    >
      {project.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
    </button>
    <button
      type="button"
      className={'c2-list-item__body project-group__title' + (active ? ' project-group__title--active' : '')}
      title={project.name}
      onClick={onOpenProject}
      style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1, textAlign: 'left' }}
    >
      {project.collapsed ? <Folder size={14} aria-hidden="true" /> : <FolderOpen size={14} aria-hidden="true" />}
      <span className="c2-list-item__title">{project.name}</span>
      {project.pinned && <small className="chat-history__mark">Закріплено</small>}
    </button>
    <span className="c2-list-item__actions">
      {!project.archivedAt && (
        <button
          type="button"
          className="c2-btn c2-btn--icon c2-btn--sm"
          data-project-new-chat={project.id}
          aria-label={'Новий чат у проєкті ' + project.name}
          title={'Новий чат у проєкті ' + project.name}
          onClick={onNewChat}
        >
          <Plus size={13} />
        </button>
      )}
      <button
        ref={triggerRef}
        type="button"
        className="c2-btn c2-btn--icon c2-btn--sm"
        data-project-menu={project.id}
        aria-label={'Дії проєкту ' + project.name}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={onToggleMenu}
      >
        <MoreHorizontal size={13} />
      </button>
    </span>
    <OverlayMenu
      open={menuOpen}
      onClose={onCloseMenu}
      anchorRef={triggerRef}
      align="end"
      minWidth={210}
      ariaLabel={'Дії проєкту ' + project.name}
      anchorIdentity={'project:' + project.id}
      className="chat-history__overlay"
    >
      <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => { onCloseMenu(); onOpenSettings(); }}>
        Налаштування проєкту
      </button>
      {!project.archivedAt && (
        <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => { onCloseMenu(); onNewChat(); }}>
          + Новий чат у проєкті
        </button>
      )}
      <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => { onCloseMenu(); void onUpdateProject({ id: project.id, pinned: !project.pinned }); }}>
        {project.pinned ? 'Відкріпити проєкт' : 'Закріпити проєкт'}
      </button>
      <button type="button" role="menuitem" className="overlay-menu__item" onClick={() => { onCloseMenu(); void onUpdateProject({ id: project.id, archived: !project.archivedAt }); }}>
        {project.archivedAt ? 'Відновити з архіву' : 'Архівувати проєкт'}
      </button>
      <button type="button" role="menuitem" className="overlay-menu__item overlay-menu__item--danger" onClick={() => { onCloseMenu(); onDeleteProject(triggerRef.current); }}>
        Видалити проєкт
      </button>
    </OverlayMenu>
  </div>;
}

export function ChatLifecycle({
  state,
  current,
  selectedProjectId,
  open,
  openProject,
  openProjectSettings,
  confirmDirty,
  newChatInProject,
  update,
  deleteProjectRequest,
  onClearDeleteProjectRequest,
}: {
  state?: State;
  current?: Chat;
  selectedProjectId?: string;
  open: (chat: Chat) => void;
  openProject?: (projectId: string) => void;
  openProjectSettings?: (projectId: string) => void;
  confirmDirty?: (chatIds: string[]) => boolean;
  newChatInProject?: (projectId: string) => void;
  update: (state: State, deletedId?: string) => void;
  deleteProjectRequest?: Project | null;
  onClearDeleteProjectRequest?: () => void;
}) {
  const [archive, setArchive] = useState(false);
  const [modal, setModal] = useState<ChatModal>();
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<string>();
  const [contextChatMenu, setContextChatMenu] = useState<{ chat: Chat; point: CursorPoint } | null>(null);
  const [contextProjectMenu, setContextProjectMenu] = useState<{ project: Project; point: CursorPoint } | null>(null);
  const history = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (deleteProjectRequest) {
      setDeletingProject(deleteProjectRequest);
    }
  }, [deleteProjectRequest]);

  const projects = (state?.projects ?? [])
    .filter(project => Boolean(project.archivedAt) === archive)
    .slice()
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);

  const allArchiveFilteredChats = (state?.chats ?? []).filter(chat => Boolean(chat.archived) === archive);
  const independentChats = allArchiveFilteredChats.filter(chat => !chat.projectId);

  const run = async (action: () => Promise<unknown>) => {
    setError('');
    try { await action(); } catch (failure) { setError(errorText(failure)); }
  };

  const show = (chat: Chat, action: ChatModal['action'], trigger: HTMLButtonElement | null) => {
    restoreFocus.current = trigger;
    setModal({ chat, action });
  };

  const renderChatRow = (chat: Chat) => (
    <ChatRow
      key={chat.id}
      chat={chat}
      current={current}
      archive={archive}
      menuOpen={menu === 'chat:' + chat.id}
      onToggleMenu={() => setMenu(prev => prev === 'chat:' + chat.id ? undefined : 'chat:' + chat.id)}
      onCloseMenu={() => setMenu(undefined)}
      onContextMenu={point => { setMenu(undefined); setContextProjectMenu(null); setContextChatMenu({ chat, point }); }}
      onOpen={open}
      onShowModal={show}
      run={run}
      update={update}
    />
  );

  return <div className="c2-sidebar__lists c2-scroll sidebar__history" ref={history}>
    <div className="c2-sidebar__section">
      <div className="c2-sidebar__heading">
        <span>{archive ? 'Архів проєктів' : 'Проєкти'}</span>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
          <button
            type="button"
            className="c2-btn c2-btn--icon c2-btn--sm"
            aria-label={archive ? 'Повернутися до історії' : 'Архів'}
            title={archive ? 'Повернутися до історії' : 'Архів'}
            onClick={() => { setArchive(!archive); setMenu(undefined); }}
          >
            {archive ? <ArrowLeft size={13} /> : <Archive size={13} />}
          </button>
          {api.createProject && !archive && (
            <button
              type="button"
              className="c2-btn c2-btn--icon c2-btn--sm"
              aria-label="Новий проєкт"
              title="Створити проєкт"
              data-new-project
              onClick={() => setCreateProjectOpen(true)}
            >
              <FolderPlus size={13} />
            </button>
          )}
        </div>
      </div>

      {error && <p className="chat-history__danger" role="alert">{error}</p>}

      {projects.length === 0 && <p className="muted" style={{ padding: '2px 8px' }}>{archive ? 'Немає архівованих проєктів' : 'Ще немає проєктів'}</p>}
      {projects.map(project => {
        const projectChats = allArchiveFilteredChats.filter(chat => chat.projectId === project.id);
        const pinnedChats = projectChats.filter(c => c.pinned);
        const regularChats = projectChats.filter(c => !c.pinned);
        return <div className="project-group" key={project.id} data-project-id={project.id} style={{ display: 'grid', gap: '1px' }}>
          <ProjectHeaderRow
            project={project}
            active={selectedProjectId === project.id}
            menuOpen={menu === 'project:' + project.id}
            onToggleCollapse={() => {
              if (!api.updateProject) return;
              void run(async () => update(await api.updateProject!({ id: project.id, collapsed: !project.collapsed })));
            }}
            onOpenProject={() => openProject?.(project.id)}
            onOpenSettings={() => openProjectSettings?.(project.id)}
            onNewChat={() => newChatInProject?.(project.id)}
            onToggleMenu={() => setMenu(prev => prev === 'project:' + project.id ? undefined : 'project:' + project.id)}
            onCloseMenu={() => setMenu(undefined)}
            onContextMenu={point => { setMenu(undefined); setContextChatMenu(null); setContextProjectMenu({ project, point }); }}
            onUpdateProject={async patch => {
              if (!api.updateProject) return;
              await run(async () => update(await api.updateProject!(patch)));
            }}
            onDeleteProject={trigger => {
              restoreFocus.current = trigger;
              setDeletingProject(project);
            }}
          />
          {!project.collapsed && <div className="c2-sidebar__project-chats project-group__chats">
            {pinnedChats.map(renderChatRow)}
            {regularChats.map(renderChatRow)}
            {projectChats.length === 0 && <p className="muted" style={{ padding: '2px 8px' }}>Поки немає чатів</p>}
          </div>}
        </div>;
      })}
    </div>

    <div className="c2-sidebar__section">
      <div className="c2-sidebar__heading">
        <span>{archive ? 'Архівовані звичайні чати' : 'Звичайні чати'}</span>
      </div>
      {independentChats.some(chat => chat.pinned) && (
        <>
          <div className="c2-sidebar__heading"><span>Закріплені</span></div>
          {independentChats.filter(chat => chat.pinned).map(renderChatRow)}
        </>
      )}
      {independentChats.filter(chat => !chat.pinned).map(renderChatRow)}
    </div>

    <ContextMenu
      open={Boolean(contextChatMenu)}
      onClose={() => setContextChatMenu(null)}
      cursorPoint={contextChatMenu?.point}
      ariaLabel={contextChatMenu ? `Дії чату ${contextChatMenu.chat.title}` : 'Дії чату'}
      items={contextChatMenu ? [
        { id: 'rename', label: 'Перейменувати', onSelect: () => show(contextChatMenu.chat, 'rename', null) },
        ...(api.moveChat ? [{ id: 'move', label: 'Перенести в проєкт', onSelect: () => show(contextChatMenu.chat, 'move', null) }] : []),
        { id: 'pin', label: contextChatMenu.chat.pinned ? 'Відкріпити' : 'Закріпити', onSelect: () => void run(async () => update(await api.updateChat({ chat: contextChatMenu.chat.id, pinned: !contextChatMenu.chat.pinned }))) },
        { id: 'archive', label: archive ? 'Відновити з архіву' : 'Архівувати', onSelect: () => void run(async () => update(await api.updateChat({ chat: contextChatMenu.chat.id, archived: !contextChatMenu.chat.archived }))) },
        { id: 'export-md', label: 'Експорт Markdown', onSelect: () => void run(() => api.exportChat({ chat: contextChatMenu.chat.id, format: 'md' })) },
        { id: 'export-json', label: 'Експорт JSON', onSelect: () => void run(() => api.exportChat({ chat: contextChatMenu.chat.id, format: 'json' })) },
        ...(contextChatMenu.chat.temporary ? [{ id: 'convert', label: 'Перетворити на звичайний чат', onSelect: () => show(contextChatMenu.chat, 'convert', null) }] : []),
        { id: 'delete', label: contextChatMenu.chat.temporary ? 'Завершити тимчасовий чат' : 'Видалити', danger: true, separatorBefore: true, onSelect: () => show(contextChatMenu.chat, 'delete', null) },
      ] : []}
    />

    <ContextMenu
      open={Boolean(contextProjectMenu)}
      onClose={() => setContextProjectMenu(null)}
      cursorPoint={contextProjectMenu?.point}
      ariaLabel={contextProjectMenu ? `Дії проєкту ${contextProjectMenu.project.name}` : 'Дії проєкту'}
      items={contextProjectMenu ? [
        { id: 'settings', label: 'Налаштування проєкту', onSelect: () => openProjectSettings?.(contextProjectMenu.project.id) },
        ...(!contextProjectMenu.project.archivedAt ? [{ id: 'new-chat', label: '+ Новий чат у проєкті', onSelect: () => newChatInProject?.(contextProjectMenu.project.id) }] : []),
        { id: 'pin', label: contextProjectMenu.project.pinned ? 'Відкріпити проєкт' : 'Закріпити проєкт', onSelect: () => { if (api.updateProject) void run(async () => update(await api.updateProject!({ id: contextProjectMenu.project.id, pinned: !contextProjectMenu.project.pinned }))); } },
        { id: 'archive', label: contextProjectMenu.project.archivedAt ? 'Відновити з архіву' : 'Архівувати проєкт', onSelect: () => { if (api.updateProject) void run(async () => update(await api.updateProject!({ id: contextProjectMenu.project.id, archived: !contextProjectMenu.project.archivedAt }))); } },
        { id: 'delete', label: 'Видалити проєкт', danger: true, separatorBefore: true, onSelect: () => setDeletingProject(contextProjectMenu.project) },
      ] : []}
    />

    {modal && <ChatDialog
      key={modal.chat.id + modal.action}
      modal={modal}
      state={state}
      update={update}
      close={() => {
        setModal(undefined);
        requestAnimationFrame(() => {
          if (restoreFocus.current?.isConnected) restoreFocus.current.focus();
          else history.current?.querySelector('button')?.focus();
        });
      }}
    />}

    {createProjectOpen && <CreateProjectDialog
      onCreated={async project => {
        setCreateProjectOpen(false);
        const latest = await api.state();
        update(latest);
        openProject?.(project.id);
      }}
      close={() => setCreateProjectOpen(false)}
    />}

    {deletingProject && <DeleteProjectDialog
      project={deletingProject}
      confirmDirty={() => confirmDirty?.(state?.chats.filter(chat => chat.projectId === deletingProject.id).map(chat => chat.id) ?? []) ?? true}
      update={update}
      close={() => {
        setDeletingProject(null);
        onClearDeleteProjectRequest?.();
        requestAnimationFrame(() => {
          if (restoreFocus.current?.isConnected) restoreFocus.current.focus();
        });
      }}
    />}
  </div>;
}

export function ChatPrivacy({ chat, update }: { chat: Chat; update: (state: State) => void }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const change = async (value: { memoryPolicy?: ChatMemoryPolicy; retention?: ChatRetention }) => {
    setError('');
    setPending(true);
    try { update(await api.updateChat({ chat: chat.id, ...value })); }
    catch (failure) { setError(errorText(failure)); }
    finally { setPending(false); }
  };
  return <section className="chat-privacy" aria-label="Пам’ять і зберігання чату">
    {chat.temporary && <strong>Тимчасовий чат</strong>}
    {chat.archived && <strong>Архівований чат</strong>}
    {chat.deleting && <strong>Триває очищення чату</strong>}
    <label className="chat-privacy__field">Довгострокова пам’ять
      <select aria-label="Довгострокова пам’ять" disabled={pending || chat.deleting} value={chat.memoryPolicy ?? (chat.temporary ? 'isolated' : 'normal')} onChange={event => void change({ memoryPolicy: event.target.value as ChatMemoryPolicy })}>
        {chatMemoryPolicies.filter(policy => !chat.temporary || policy === 'read-only' || policy === 'isolated').map(policy => <option key={policy} value={policy}>{labels[policy]}</option>)}
      </select>
    </label>
    {chat.temporary && <label className="chat-privacy__field">Зберігання
      <select aria-label="Зберігання" disabled={pending || chat.deleting} value={chat.retention ?? 'manual'} onChange={event => void change({ retention: event.target.value as ChatRetention })}>
        {chatRetentions.map(retention => <option key={retention} value={retention}>{retentionLabels[retention]}</option>)}
      </select>
    </label>}
    {error && <span role="alert" className="chat-history__danger">{error}</span>}
  </section>;
}

function ChatDialog({ modal, state, update, close }: { modal: ChatModal; state?: State; update: (state: State, deletedId?: string) => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLInputElement | HTMLButtonElement | null>(null);
  const [title, setTitle] = useState(modal.chat.title);
  const [mode, setMode] = useState<ChatDeleteMode>(modal.chat.temporary ? 'forget' : 'keep');
  const [conversion, setConversion] = useState<ChatConversion>('history');
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.previewChatDeletion>>>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [consolidate, setConsolidate] = useState(false);
  const [cancelActive, setCancelActive] = useState(false);
  const [moveTargetId, setMoveTargetId] = useState<string>(modal.chat.projectId ?? '');
  const [createInline, setCreateInline] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [workspaceAction, setWorkspaceAction] = useState<'keep' | 'detach' | 'bind'>('keep');
  const [bindWorkspaceId, setBindWorkspaceId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { id, temporary } = modal.chat;

  useEffect(() => {
    ref.current?.showModal();
    initialFocus.current?.focus();
    let live = true;
    if (modal.action === 'delete') void api.previewChatDeletion(id).then(value => { if (live) setPreview(value); }).catch(error => { if (live) setError(errorText(error)); });
    return () => { live = false; };
  }, [id, modal.action]);

  const activeProjects = (state?.projects ?? []).filter(p => !p.archivedAt);
  const targetProject = !createInline && moveTargetId ? activeProjects.find(p => p.id === moveTargetId) : undefined;
  const workspaceMismatch = Boolean(
    modal.chat.workspace &&
    targetProject &&
    !targetProject.workspaceIds.includes(modal.chat.workspace),
  );
  const targetWorkspaces = targetProject
    ? (state?.workspaces ?? []).filter(w => targetProject.workspaceIds.includes(w.id))
    : [];

  useEffect(() => {
    if (workspaceAction === 'bind' && !bindWorkspaceId && targetWorkspaces.length > 0) {
      setBindWorkspaceId(targetWorkspaces[0].id);
    }
  }, [workspaceAction, bindWorkspaceId, targetWorkspaces]);

  const confirmation = Boolean(preview?.active || preview?.unfinished);
  const canConsolidate = !temporary && !confirmation && !['isolated', 'read-only'].includes(modal.chat.memoryPolicy ?? 'normal');
  const kept = (entry: NonNullable<typeof preview>['entries'][number]) => chosen.includes(entry.id) || entry.independent;
  const selected = preview?.entries.filter(kept).length ?? 0;
  const review = preview?.entries.filter(entry => !kept(entry) && entry.requiresReview).length ?? 0;

  async function submit() {
    setPending(true);
    setError('');
    try {
      if (modal.action === 'rename') update(await api.updateChat({ chat: id, title }));
      else if (modal.action === 'convert') update(await api.convertChat({ chat: id, mode: conversion }));
      else if (modal.action === 'move') {
        if (!api.moveChat) throw new Error('Перенесення чатів недоступне.');
        update(await api.moveChat({
          chatId: id,
          projectId: createInline ? null : (moveTargetId || null),
          ...(createInline ? { newProjectName: newProjectName.trim() } : {}),
          ...(workspaceMismatch ? { workspaceAction, ...(workspaceAction === 'bind' ? { bindWorkspaceId } : {}) } : {}),
        }));
      } else {
        update(await api.deleteChat({ chat: id, mode, keepIds: mode === 'select' ? chosen : undefined, cancelActive, consolidate: mode === 'keep' && consolidate, preview: preview?.version }), id);
      }
      close();
    } catch (failure) {
      setError(errorText(failure));
    } finally { setPending(false); }
  }

  return <dialog className="chat-dialog" ref={ref} aria-labelledby="chat-dialog-title" onCancel={event => { event.preventDefault(); if (!pending) close(); }}>
    <form className="chat-dialog__form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <h2 id="chat-dialog-title">
        {modal.action === 'rename'
          ? 'Перейменувати чат'
          : modal.action === 'convert'
            ? 'Перетворити тимчасовий чат'
            : modal.action === 'move'
              ? 'Перенести чат'
              : temporary ? 'Завершити тимчасовий чат' : 'Видалити чат'}
      </h2>
      {modal.action === 'rename' ? (
        <label className="chat-dialog__field">Назва чату <input ref={element => { initialFocus.current = element; }} required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
      ) : (
        <strong>{modal.chat.title}</strong>
      )}
      {modal.action === 'move' && <>
        <fieldset disabled={pending}>
          <legend>Цільовий проєкт</legend>
          <label>
            <input type="radio" name="move-kind" checked={!createInline} onChange={() => setCreateInline(false)} /> Обрати наявний проєкт або винести зі списку проєктів
          </label>
          {!createInline && (
            <select aria-label="Цільовий проєкт" value={moveTargetId} onChange={event => setMoveTargetId(event.target.value)}>
              <option value="">Без проєкту (Звичайні чати)</option>
              {activeProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <label>
            <input type="radio" name="move-kind" checked={createInline} onChange={() => setCreateInline(true)} /> Створити новий проєкт
          </label>
          {createInline && (
            <input
              type="text"
              required
              maxLength={120}
              placeholder="Назва нового проєкту"
              value={newProjectName}
              onChange={event => setNewProjectName(event.target.value)}
            />
          )}
        </fieldset>
        {workspaceMismatch && (
          <fieldset disabled={pending}>
            <legend>Невідповідність робочого простору</legend>
            <p className="muted">Робочий простір цього чату не прив’язаний до вибраного проєкту. Continuum не розширює доступи автоматично.</p>
            <label>
              <input type="radio" name="ws-mismatch" checked={workspaceAction === 'keep'} onChange={() => setWorkspaceAction('keep')} />
              Залишити поточний простір, але встановити права чату «Без доступу»
            </label>
            <label>
              <input type="radio" name="ws-mismatch" checked={workspaceAction === 'detach'} onChange={() => setWorkspaceAction('detach')} />
              Відв’язати робочий простір від чату
            </label>
            {targetWorkspaces.length > 0 && <>
              <label>
                <input type="radio" name="ws-mismatch" checked={workspaceAction === 'bind'} onChange={() => setWorkspaceAction('bind')} />
                Прив’язати до робочого простору цільового проєкту
              </label>
              {workspaceAction === 'bind' && (
                <select value={bindWorkspaceId} onChange={event => setBindWorkspaceId(event.target.value)}>
                  {targetWorkspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              )}
            </>}
          </fieldset>
        )}
      </>}
      {modal.action === 'convert' && <fieldset disabled={pending}><legend>Що зберегти</legend>
        {Object.entries(conversionLabels).map(([value, label]) => <label key={value}><input name="conversion" type="radio" checked={conversion === value} onChange={() => setConversion(value as ChatConversion)} /> {label}</label>)}
        {conversion === 'consolidate' && <p>Continuum надішле доступні повідомлення локальній моделі для виділення фактів.</p>}
      </fieldset>}
      {modal.action === 'delete' && <>
        <p>Історію та службові дані чату буде видалено. Зміни в робочому просторі та Git залишаться на диску. Дія видаляє дані із застосунку. Копії на носії та в резервних копіях можуть зберігатися.</p>
        {!temporary && <fieldset disabled={pending}><legend>Довгострокова пам’ять</legend>
          {Object.entries(deletionLabels).map(([value, label]) => <label key={value}><input name="deletion" type="radio" checked={mode === value} onChange={() => setMode(value as ChatDeleteMode)} /> {label}</label>)}
        </fieldset>}
        {canConsolidate && mode === 'keep' && <label><input type="checkbox" checked={consolidate} disabled={pending} onChange={event => setConsolidate(event.target.checked)} /> Перед видаленням виділити факти за допомогою локальної моделі</label>}
        {mode === 'select' && preview && <section className="chat-dialog__memory" aria-label="Пов’язані записи пам’яті">
          <div className="chat-dialog__actions">
            <button type="button" className="button" disabled={pending} onClick={() => setChosen(preview.entries.map(entry => entry.id))}>Вибрати всі</button>
            <button type="button" className="button" disabled={pending} onClick={() => setChosen([])}>Зняти вибір</button>
          </div>
          <p role="status">Залишиться {selected}. Буде видалено {preview.entries.length - selected - review}. До ручного перегляду {review}.</p>
          {preview.entries.map(entry => <label className="chat-dialog__entry" key={entry.id}>
            <input type="checkbox" checked={chosen.includes(entry.id)} disabled={pending} onChange={() => setChosen(chosen.includes(entry.id) ? chosen.filter(id => id !== entry.id) : [...chosen, entry.id])} />
            <span><strong>{entry.summary}</strong>
              <small>{entry.category} · {date(entry.created)} · {entry.status === 'review' ? 'Потребує перегляду' : 'Використовується'}</small>
              <small>Джерела {entry.sources.map(source => source.sourceChatId ?? source.sourceChatIds?.join(', ') ?? 'Пам’ять профілю').join(' · ')}. {entry.independent ? 'Є незалежне джерело' : 'Незалежних джерел не підтверджено'}.</small>
              {entry.workspaces.length > 0 && <small>Простори {entry.workspaces.map(id => state?.workspaces.find(item => item.id === id)?.name ?? id).join(', ')}</small>}
            </span>
          </label>)}
        </section>}
        {confirmation && <label><input type="checkbox" checked={cancelActive} disabled={pending} onChange={event => setCancelActive(event.target.checked)} /> Скасувати незавершене завдання й видалити його контрольні точки</label>}
      </>}
      {error && <p className="chat-history__danger" role="alert">{error}</p>}
      <div className="chat-dialog__actions">
        <button type="button" className="button" ref={element => { if (modal.action !== 'rename') initialFocus.current = element; }} disabled={pending} onClick={close}>Скасувати</button>
        <button
          type="submit"
          className={'button ' + (modal.action === 'delete' ? 'chat-dialog__confirm' : 'button--primary')}
          disabled={pending || (modal.action === 'delete' && (!preview || confirmation && !cancelActive)) || (modal.action === 'move' && createInline && !newProjectName.trim())}
        >
          {pending ? 'Зачекайте…' : modal.action === 'delete' ? 'Підтвердити видалення' : modal.action === 'move' ? 'Перенести' : 'Зберегти'}
        </button>
      </div>
    </form>
  </dialog>;
}

function CreateProjectDialog({
  onCreated,
  close,
}: {
  onCreated: (project: Project) => Promise<void>;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [folderMode, setFolderMode] = useState<'none' | 'pick'>('none');
  const [folderInput, setFolderInput] = useState('');
  const [pickedPreview, setPickedPreview] = useState<PickedFolderPreview | null>(null);
  const [picking, setPicking] = useState(false);
  const [permissionPreset, setPermissionPreset] = useState<ChatPermissionPreset>('read_only');
  const [customPermissions, setCustomPermissions] = useState<WorkspacePermissions>(() => resolveUiPresetPermissions('read_only', true));
  const [confirmFullAccess, setConfirmFullAccess] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const hasFolderSelected = folderMode === 'pick' && Boolean(pickedPreview);

  useEffect(() => {
    ref.current?.showModal();
    inputRef.current?.focus();
  }, []);

  async function pickFolder() {
    if (!api.pickProjectFolder) return;
    setPicking(true);
    setError('');
    try {
      const preview = await api.pickProjectFolder();
      if (preview) {
        setPickedPreview(preview);
        setFolderInput(preview.path);
        if (!nameEdited) setName(preview.name);
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPicking(false);
    }
  }

  async function inspectFolder() {
    if (!api.inspectProjectFolder || !folderInput.trim()) return;
    setPicking(true);
    setError('');
    try {
      const preview = await api.inspectProjectFolder(folderInput.trim());
      setPickedPreview(preview);
      setFolderInput(preview.path);
      if (!nameEdited) setName(preview.name);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPicking(false);
    }
  }

  async function submit() {
    if (!api.createProject) return;
    if (folderMode === 'pick' && !pickedPreview) {
      setError('Спочатку виберіть локальну папку або оберіть інший режим.');
      return;
    }
    if (hasFolderSelected && permissionPreset === 'full' && !confirmFullAccess) {
      setError('Підтвердіть надання повного доступу до вибраної папки.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const created = await api.createProject({
        name: name.trim(),
        ...(folderMode === 'pick' && pickedPreview
          ? {
              folderPath: pickedPreview.path,
              defaultPermissionPreset: permissionPreset,
              ...(permissionPreset === 'custom' ? { defaultPermissions: customPermissions } : {}),
              ...(permissionPreset === 'full' ? { confirmFullAccess } : {}),
            }
          : {}),
      });
      await onCreated(created);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  return <dialog className="chat-dialog" ref={ref} aria-labelledby="create-project-title" onCancel={event => { event.preventDefault(); if (!pending && !picking) close(); }}>
    <form className="chat-dialog__form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <h2 id="create-project-title">Створити проєкт</h2>
      <label className="chat-dialog__field">
        Назва проєкту
        <input ref={inputRef} required maxLength={120} value={name} onChange={event => {setNameEdited(true); setName(event.target.value);}} placeholder="Напр., Мій веб-застосунок" />
      </label>
      <fieldset className="chat-dialog__field create-project__mode">
        <legend>Робоча папка проєкту</legend>
        <label className="chat-dialog__check">
          <input type="radio" name="create-project-folder-mode" checked={folderMode === 'none'} onChange={() => { setFolderMode('none'); setError(''); }} />
          Без папки (лише контекст проєкту)
        </label>
        <label className="chat-dialog__check">
          <input type="radio" name="create-project-folder-mode" checked={folderMode === 'pick'} onChange={() => { setFolderMode('pick'); setError(''); }} />
          Вибрати папку на комп’ютері
        </label>
      </fieldset>
      {folderMode === 'pick' && (
        <div className="create-project__folder-card">
          {api.desktop ? (
            <div className="toolbar">
              <button type="button" className="button" disabled={picking || pending} onClick={() => void pickFolder()}>
                {picking ? 'Відкриття…' : pickedPreview ? 'Змінити папку…' : 'Вибрати папку…'}
              </button>
              {pickedPreview && (
                <button type="button" className="button" disabled={picking || pending} onClick={() => { setPickedPreview(null); setFolderInput(''); }}>
                  Скасувати вибір
                </button>
              )}
            </div>
          ) : <>
            <p className="create-project__notice">У вебрежимі браузер не відкриває системний вибір каталогу диска напряму — вкажіть локальний шлях папки нижче або скористайтеся десктопним застосунком.</p>
            <div className="create-project__path-row">
              <input
                type="text"
                value={folderInput}
                onChange={event => setFolderInput(event.target.value)}
                placeholder="Абсолютний шлях до папки (напр., D:\\Projects\\App)"
                aria-label="Шлях до папки проєкту"
              />
              <button type="button" className="button" disabled={picking || pending || !folderInput.trim()} onClick={() => void inspectFolder()}>
                {picking ? 'Перевірка…' : 'Перевірити папку'}
              </button>
            </div>
          </>}
          {pickedPreview && (
            <div className="create-project__picked">
              <strong>{pickedPreview.name}</strong>
              <small>{pickedPreview.path}</small>
              {pickedPreview && !api.desktop && (
                <div>
                  <button type="button" className="button" disabled={picking || pending} onClick={() => { setPickedPreview(null); setFolderInput(''); }}>
                    Скинути вибір
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {hasFolderSelected && (
        <div className="create-project__perms">
          <label className="chat-dialog__field">
            Початковий доступ до папки
            <select
              value={permissionPreset}
              onChange={event => {
                const next = event.target.value as ChatPermissionPreset;
                setPermissionPreset(next);
                setConfirmFullAccess(false);
                if (next !== 'custom') setCustomPermissions(resolveUiPresetPermissions(next, true));
              }}
            >
              {chatPermissionPresets.map(preset => <option key={preset} value={preset}>{chatPresetLabels[preset]}</option>)}
            </select>
          </label>
          {permissionPreset === 'custom' && (
            <div className="permissions-grid">
              {permissionLabels.map(([key, label]) => (
                <label className="card--row" key={key}>
                  <input
                    type="checkbox"
                    checked={Boolean(customPermissions[key])}
                    onChange={event => setCustomPermissions(prev => ({ ...prev, [key]: event.target.checked }))}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}
          {permissionPreset === 'full' && (
            <label className="permission-picker__confirm">
              <span className="chat-dialog__check">
                <input type="checkbox" checked={confirmFullAccess} onChange={event => setConfirmFullAccess(event.target.checked)} />
                Я підтверджую повний доступ для вибраної папки (за замовчуванням діє безпечніший режим).
              </span>
            </label>
          )}
          <p className="create-project__notice">У Windows локальні команди в робочій папці виконуються без ОС-пісочниці з правами поточного користувача. Небезпечні дії (git push, масове видалення понад 10 файлів, публікація) усе одно потребують окремого підтвердження.</p>
        </div>
      )}
      {error && <p className="chat-history__danger" role="alert">{error}</p>}
      <div className="chat-dialog__actions">
        <button type="button" className="button" disabled={pending || picking} onClick={close}>Скасувати</button>
        <button type="submit" className="button button--primary" disabled={pending || picking || !name.trim()}>
          {pending ? 'Створення…' : 'Створити'}
        </button>
      </div>
    </form>
  </dialog>;
}

function DeleteProjectDialog({
  project,
  confirmDirty,
  update,
  close,
}: {
  project: Project;
  confirmDirty: () => boolean;
  update: (state: State) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'keep_chats' | 'delete_chats'>('keep_chats');
  const [keepFolderBindings, setKeepFolderBindings] = useState(false);
  const [memoryMode, setMemoryMode] = useState<'keep' | 'forget'>('keep');
  const [cancelActive, setCancelActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function submit() {
    if (!api.deleteProject || !confirmDirty()) return;
    setPending(true);
    setError('');
    try {
      const nextState = await api.deleteProject({
        id: project.id,
        mode,
        memoryMode,
        cancelActive,
        keepFolderBindings:mode === 'keep_chats' && keepFolderBindings,
      });
      update(nextState);
      close();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  return <dialog className="chat-dialog" ref={ref} aria-labelledby="delete-project-title" onCancel={event => { event.preventDefault(); if (!pending) close(); }}>
    <form className="chat-dialog__form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <h2 id="delete-project-title">Видалити проєкт</h2>
      <strong>{project.name}</strong>
      <fieldset disabled={pending}>
        <legend>Доля чатів проєкту</legend>
        <label>
          <input type="radio" name="delete-project-mode" checked={mode === 'keep_chats'} onChange={() => setMode('keep_chats')} />
          Видалити проєкт, але зберегти чати як «Звичайні чати»
        </label>
        <label>
          <input type="radio" name="delete-project-mode" checked={mode === 'delete_chats'} onChange={() => setMode('delete_chats')} />
          Видалити проєкт і всі чати всередині
        </label>
      </fieldset>
      <fieldset disabled={pending}>
        <legend>Пам’ять проєкту</legend>
        <label>
          <input type="radio" name="delete-project-mem" checked={memoryMode === 'keep'} onChange={() => setMemoryMode('keep')} />
          Зберегти незалежну пам’ять
        </label>
        <label>
          <input type="radio" name="delete-project-mem" checked={memoryMode === 'forget'} onChange={() => setMemoryMode('forget')} />
          Видалити пам’ять цього проєкту
        </label>
      </fieldset>
      {mode === 'keep_chats' && <label className="chat-dialog__check"><input type="checkbox" checked={keepFolderBindings} disabled={pending} onChange={event => setKeepFolderBindings(event.target.checked)} />Зберегти прив’язки папок у цих чатах</label>}
      <label className="chat-dialog__check">
        <input type="checkbox" checked={cancelActive} disabled={pending} onChange={event => setCancelActive(event.target.checked)} />
        Завершити термінали, активні запуски та плани проєкту
      </label>
      {error && <p className="chat-history__danger" role="alert">{error}</p>}
      <div className="chat-dialog__actions">
        <button type="button" className="button" disabled={pending} onClick={close}>Скасувати</button>
        <button type="submit" className="button chat-dialog__confirm" disabled={pending}>
          {pending ? 'Видалення…' : 'Підтвердити видалення'}
        </button>
      </div>
    </form>
  </dialog>;
}
