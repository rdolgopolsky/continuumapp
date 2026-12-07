import { useEffect, useRef, useState } from 'react';
import type { FormEvent, PointerEvent } from 'react';
import { Activity, Atom, Bell, BookOpen, ChevronRight, CircleStop, CodeXml, Folder, Globe2, History, LayoutGrid, PanelLeft, PanelRight, Plus, Settings2, Shield, Sparkles, X } from 'lucide-react';
import type { ActivityEvent, AgentRun, Chat, Entry, ExecutionPlan, Message, Metrics, PlanEvent, Project, Settings, State, StreamEvent, WorkspacePermissions } from '../contracts';
import { access, api, bytes, date, eventName, IconButton, Timeline } from './controls';
import { ChatLifecycle, ChatPrivacy } from './ChatLifecycle';
import { Conversation } from './Conversation';
import type { Capture, PastedImage } from './Conversation';
import { ProjectView } from './ProjectView';
import { WorkspaceView, Tree } from './WorkspaceView';
import type { FileTarget } from './WorkspaceView';
import { BrowserView } from './BrowserView';
import { Autonomy, Experiment, Inbox, MemoryPage, Preferences, Tasks } from './Pages';
import { SkillsPage } from './SkillsPage';

const sections = [
  ['spaces', 'Робочі простори', Folder], ['skills', 'Навички', Sparkles], ['tasks', 'Завдання', LayoutGrid], ['memory', 'Пам’ять', BookOpen],
  ['autonomy', 'Автономність', Atom], ['experiment', 'Експеримент', Activity], ['log', 'Журнал активності', History],
  ['settings', 'Налаштування', Settings2],
] as const;
type View = 'chat' | 'inbox' | 'project' | typeof sections[number][0];
type ComposerDraft = { text: string; attachments: string[]; pastedImages: PastedImage[]; capture: Capture; draftModel?: string };
const emptyDraft: ComposerDraft = { text: '', attachments: [], pastedImages: [], capture: 'off' };

function mergeIncomingMessage(list: Message[], incoming: Message): Message[] {
  const index = list.findIndex(item => item.id === incoming.id || (Boolean(incoming.clientMessageId) && item.clientMessageId === incoming.clientMessageId));
  if (index >= 0) {
    const next = [...list];
    next[index] = { ...incoming, status: incoming.status ?? 'sent' };
    return next;
  }
  return [...list, incoming];
}

function reconcileMessages(prev: Message[], serverRows: Message[]): Message[] {
  const failedLocal = prev.filter(item => item.status === 'failed' && !serverRows.some(s => s.id === item.id || (Boolean(item.clientMessageId) && s.clientMessageId === item.clientMessageId)));
  const merged = serverRows.map(item => ({ ...item, status: item.status ?? 'sent' as const }));
  return [...merged, ...failedLocal];
}

export function App() {
  const [state, setState] = useState<State>();
  const [health, setHealth] = useState<Metrics>();
  const [view, setView] = useState<View>('chat');
  const [chat, setChat] = useState<Chat>();
  const [spaceId, setSpace] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [plans, setPlans] = useState<ExecutionPlan[]>([]);
  const [activeRun, setActiveRun] = useState<AgentRun>();
  const [drafts, setDrafts] = useState<Record<string, ComposerDraft>>({});
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserExpanded, setBrowserExpanded] = useState(false);
  const [browserActivity,setBrowserActivity] = useState<{run:string; operation:string}>();
  const [stream, setStream] = useState('');
  const [thinking, setThinking] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [tree, setTree] = useState<Entry[]>([]);
  const [target, setTarget] = useState<FileTarget>();
  const [leftPreview, setLeft] = useState<number>();
  const [rightPreview, setRight] = useState<number>();
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [deleteProjectRequest, setDeleteProjectRequest] = useState<Project | null>(null);
  const active = useRef<string | undefined>(undefined);
  const openChatRef = useRef<(item: Chat) => Promise<void>>(async () => undefined);
  const currentChat = state?.chats.find(item => item.id === chat?.id) ?? chat;
  const draftKey = currentChat?.id ?? '__new__';
  const currentDraft = drafts[draftKey] ?? emptyDraft;
  const effectiveSpaceId = view === 'chat' && currentChat?.workspace ? currentChat.workspace : spaceId;
  const space = state?.workspaces.find(item => item.id === effectiveSpaceId);
  const currentProject = view === 'project'
    ? state?.projects?.find(item => item.id === selectedProjectId)
    : currentChat?.projectId
      ? state?.projects?.find(item => item.id === currentChat.projectId)
      : undefined;
  const settings = state?.settings;
  const activeChatModel = currentChat?.model || currentDraft.draftModel || settings?.model || 'Ollama';
  const modelLocked = Boolean(
    pending ||
    activeRun?.status === 'running' ||
    plans.some(p => ['planning', 'running', 'paused', 'verifying'].includes(p.status)),
  );
  const unread = state?.chats.filter(item => !item.archived && !item.deleting).reduce((sum, item) => sum + item.unread, 0) ?? 0;

  function updateDraft(key: string, updater: (draft: ComposerDraft) => ComposerDraft) {
    setDrafts(previous => ({ ...previous, [key]: updater(previous[key] ?? emptyDraft) }));
  }

  async function run<T>(work: () => Promise<T>) {
    setError('');
    try { return await work(); } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, ''));
      return undefined;
    }
  }

  useEffect(() => {
    void run(async () => setState(await api.state()));
    const unsub = api.onState(latest => {
      const id = active.current;
      if (id && !latest.chats.some(item => item.id === id)) clearDeletedChat(id);
      setState(latest);
    });
    const track = async () => {
      try { setHealth(await api.metrics()); } catch { setHealth(undefined); }
    };
    void track();
    const timer = setInterval(() => void track(), 5000);
    const unsubOpen = api.onOpenChat(chatId => {
      void run(async () => {
        const latest = await api.state();
        setState(latest);
        const found = latest.chats.find(item => item.id === chatId);
        if (found) await openChatRef.current(found);
      });
    });
    return () => { unsub(); unsubOpen(); clearInterval(timer); };
  }, []);

  useEffect(() => api.onStream((event: StreamEvent) => {
    if (event.message) {
      if (event.chat === active.current) {
        setMessages(previous => mergeIncomingMessage(previous, event.message!));
      }
      return;
    }
    if (event.chat !== active.current) return;
    if (event.content) setStream(previous => previous + event.content);
    if (event.thinking) setThinking(previous => previous + event.thinking);
    if (event.error) setError(event.error);
    if (event.done) {
      void Promise.all([api.messages(event.chat), api.runs(event.chat), api.plans(event.chat)]).then(([items, loadedRuns, loadedPlans]) => {
        if (event.chat !== active.current) return;
        setMessages(previous => reconcileMessages(previous, items));
        setRuns(loadedRuns);
        setPlans(loadedPlans);
        setActiveRun(prev => prev && prev.status !== 'running' ? undefined : prev);
        setPending(false);
        setStream('');
      }).catch(() => setPending(false));
    }
  }), []);

  useEffect(() => api.onActivity((event: ActivityEvent) => {
    if (event.chat !== active.current) return;
    setActiveRun(event.run);
    if (event.operation?.tool === 'browser_tab' && event.operation.status === 'completed') {
      setBrowserActivity({run:event.run.id,operation:event.operation.operationId});
      if (settings?.browserAutoOpen) setBrowserOpen(true);
    }
    if (event.run.status !== 'running') {
      setRuns(previous => previous.some(item => item.id === event.run.id)
        ? previous.map(item => item.id === event.run.id ? event.run : item)
        : [...previous, event.run]);
    }
  }), [settings?.browserAutoOpen]);

  useEffect(() => api.onPlan((event: PlanEvent) => {
    if (event.chat !== active.current) return;
    setPlans(previous => previous.some(item => item.id === event.plan.id)
      ? previous.map(item => item.id === event.plan.id ? event.plan : item)
      : [...previous, event.plan]);
  }), []);

  useEffect(() => {
    setTree([]);
    if (space && space.mode !== 'chat') void run(async () => setTree(await api.tree({ id: space.id, path: '' })));
  }, [space?.id, space?.mode]);

  function fresh(clearNewDraft = false) {
    active.current = undefined;
    setChat(undefined);
    setMessages([]);
    setRuns([]);
    setPlans([]);
    setActiveRun(undefined);
    setStream('');
    setThinking('');
    setPending(false);
    if (clearNewDraft) setDrafts(previous => ({ ...previous, __new__: emptyDraft }));
    setBrowserActivity(undefined);
    setView('chat');
  }

  function clearDeletedChat(id: string) {
    setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== id)));
    if (active.current === id) {
      setBrowserOpen(false);
      fresh();
    }
  }

  async function openChat(item: Chat) {
    fresh();
    active.current = item.id;
    setChat(item);
    if (item.workspace) setSpace(item.workspace);
    await run(async () => {
      const [rows, loadedRuns, loadedPlans] = await Promise.all([api.messages(item.id), api.runs(item.id), api.plans(item.id)]);
      if (active.current === item.id) {
        setMessages(rows);
        setRuns(loadedRuns);
        setPlans(loadedPlans);
      }
    });
  }
  openChatRef.current = openChat;

  async function submitPrompt(submittedText: string, submittedAttachments: string[], submittedImages: PastedImage[], submittedCapture: Capture, existingClientId?: string, overrideModel?: string) {
    const clientMessageId = existingClientId ?? crypto.randomUUID();
    const imagePayloads = submittedImages.map(image => image.data);
    const optimistic: Message = {
      id: clientMessageId,
      clientMessageId,
      chat: active.current ?? 'pending',
      role: 'user',
      content: submittedText || 'Проаналізуй вкладення.',
      images: imagePayloads.length ? imagePayloads : undefined,
      created: Date.now(),
      status: 'sending',
    };
    setError('');
    setPending(true);
    setStream('');
    setThinking('');
    setActiveRun(undefined);
    setMessages(previous => existingClientId
      ? previous.map(m => m.clientMessageId === existingClientId || m.id === existingClientId ? { ...m, status: 'sending', error: undefined } : m)
      : [...previous, optimistic]);

    try {
      const item = chat ?? await api.newChat(space?.id);
      if (!chat && overrideModel && overrideModel !== item.model && api.chatModel) {
        setState(await api.chatModel({ chat: item.id, model: overrideModel }));
      }
      active.current = item.id;
      setChat(item);
      await api.send({
        chat: item.id,
        text: submittedText,
        attachments: submittedAttachments,
        images: imagePayloads.length ? imagePayloads : undefined,
        browserImage: submittedCapture === 'image',
        browserPage: submittedCapture === 'page',
        clientMessageId,
      });
      if (active.current === item.id) {
        const [rows, loadedRuns, loadedPlans] = await Promise.all([api.messages(item.id), api.runs(item.id), api.plans(item.id)]);
        setMessages(previous => reconcileMessages(previous, rows));
        setRuns(loadedRuns);
        setPlans(loadedPlans);
        setPending(false);
        setStream('');
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      const clean = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '');
      setError(clean);
      setMessages(previous => previous.map(m => (m.clientMessageId === clientMessageId || m.id === clientMessageId)
        ? { ...m, status: 'failed', error: clean }
        : m));
      setPending(false);
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (pending || (!currentDraft.text.trim() && !currentDraft.attachments.length && !currentDraft.pastedImages.length && currentDraft.capture === 'off')) return;
    const submittedText = currentDraft.text;
    const submittedAttachments = currentDraft.attachments;
    const submittedImages = currentDraft.pastedImages;
    const submittedCapture = currentDraft.capture;
    const submittedModel = currentDraft.draftModel;
    setDrafts(previous => ({ ...previous, [draftKey]: emptyDraft }));
    void submitPrompt(submittedText, submittedAttachments, submittedImages, submittedCapture, undefined, submittedModel);
  }

  async function pick(folder: boolean, attach = false) {
    const targetDraftKey = active.current ?? '__new__';
    await run(async () => {
      const items = await api.pick(folder ? 'folder' : 'files');
      if (!items.length) return;
      setState(await api.state());
      if (attach) {
        updateDraft(targetDraftKey, draft => ({
          ...draft,
          attachments: [...new Set([...draft.attachments, ...items.map(item => item.root)])].slice(0, Math.max(0, 6 - draft.pastedImages.length)),
        }));
      } else { setSpace(items[0].id); setTarget(undefined); setView('spaces'); }
    });
  }

  async function pickAttachments() {
    if (!api.pickAttachments) {
      await pick(false, true);
      return;
    }
    const targetDraftKey = active.current ?? '__new__';
    await run(async () => {
      const items = await api.pickAttachments!();
      if (!items.length) return;
      updateDraft(targetDraftKey, draft => ({
        ...draft,
        attachments: [...new Set([...draft.attachments, ...items.map(item => item.path)])].slice(0, Math.max(0, 6 - draft.pastedImages.length)),
      }));
    });
  }

  function modify(values: Partial<Settings>) {
    return settings ? run(async () => setState(await api.settings({ ...settings, ...values }))) : Promise.resolve();
  }

  function drag(side: 'left' | 'right', event: PointerEvent<HTMLDivElement>) {
    if (!settings) return;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const start = event.clientX;
    const current = settings[side];
    const preview = side === 'left' ? setLeft : setRight;
    let value = current;
    const move = (pointer: globalThis.PointerEvent) => {
      value = Math.max(175, Math.min(side === 'left' ? 380 : 520, current + (pointer.clientX - start) * (side === 'left' ? 1 : -1)));
      preview(value);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      void modify({ [side]: value }).finally(() => preview(undefined));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function go(next: View) { setView(next); setError(''); }

  const title = view === 'chat'
    ? currentChat?.title ?? 'Новий чат'
    : view === 'project'
      ? (currentProject?.name ?? 'Проєкт')
      : view === 'inbox'
        ? 'Вхідні'
        : sections.find(section => section[0] === view)?.[1];

  const showBrowser = view === 'chat' && browserOpen && currentChat && !currentChat.archived && !currentChat.deleting;
  const rightWidth = showBrowser && browserExpanded ? 'min(65vw, 950px)' : `${showBrowser ? Math.max(330, rightPreview ?? (settings?.right || 400)) : rightPreview ?? settings?.right ?? 290}px`;

  return <div className="shell" data-theme={settings?.theme ?? 'dark'} style={{ gridTemplateColumns: `${leftPreview ?? settings?.left ?? 235}px minmax(0,1fr) ${rightWidth}` }}>
    <aside className="sidebar">
      <div className="brand"><div className="brand__mark"><Atom size={22} /></div><div><strong>Continuum</strong><small>Локальний агент</small></div></div>
      <button className="button button--primary sidebar__new" onClick={() => { setSelectedProjectId(''); fresh(true); }}><Plus size={17} />Новий чат</button>
      <button className="button sidebar__temporary" onClick={() => void run(async () => {
        const created = await api.newTemporaryChat(space?.id, currentChat?.projectId ?? null);
        setState(await api.state());
        await openChat(created);
      })}>Тимчасовий чат</button>
      <nav className="navigation" aria-label="Навігація">
        <button className={view === 'inbox' ? 'navigation__item navigation__item--active' : 'navigation__item'} onClick={() => go('inbox')}><Bell size={16} />Вхідні{unread > 0 && <b className="navigation__count">{unread}</b>}</button>
        {sections.map(([key, label, Icon]) => <button key={key} className={view === key ? 'navigation__item navigation__item--active' : 'navigation__item'} onClick={() => go(key)}><Icon size={16} />{label}</button>)}
      </nav>
      <ChatLifecycle
        key={state?.profile}
        state={state}
        current={currentChat}
        selectedProjectId={view === 'project' ? selectedProjectId : undefined}
        open={item => void openChat(item)}
        openProject={projectId => { setSelectedProjectId(projectId); go('project'); }}
        newChatInProject={projectId => void run(async () => {
          const created = await api.newChat(undefined, projectId);
          setState(await api.state());
          await openChat(created);
        })}
        deleteProjectRequest={deleteProjectRequest}
        onClearDeleteProjectRequest={() => setDeleteProjectRequest(null)}
        update={(latest, deletedId) => {
          if (deletedId) clearDeletedChat(deletedId);
          setState(latest);
        }}
      />
      <div className="sidebar__status"><i data-online={health?.online ?? false} />{health?.online ? 'Ollama підключено' : 'Ollama недоступна'}</div>
      {Boolean(settings?.left) && <div className="sidebar__resize" onPointerDown={event => drag('left', event)} />}
    </aside>
    <main className="main">
      <header className="topbar"><div className="topbar__title"><span>Continuum</span><ChevronRight size={14} />{view === 'chat' && currentProject && <><button type="button" className="topbar__crumb" onClick={() => { setSelectedProjectId(currentProject.id); go('project'); }}>{currentProject.name}</button><ChevronRight size={14} /></>}<strong>{title}</strong></div>{settings && <div className="topbar__actions">
        <IconButton label="Ліва панель" onClick={() => void modify({ left: settings.left ? 0 : 235 })}><PanelLeft size={17} /></IconButton>
        <IconButton label="Права панель" onClick={() => void modify({ right: settings.right ? 0 : 290 })}><PanelRight size={17} /></IconButton>
        {view === 'chat' && !currentChat?.archived && !currentChat?.deleting && <IconButton label={showBrowser ? 'Приховати браузер чату' : 'Відкрити браузер чату'} onClick={() => {
          if (currentChat) {
            setBrowserOpen(!showBrowser);
          } else {
            void run(async () => {
              const created = await api.newChat(space?.id);
              setState(await api.state());
              await openChat(created);
              setBrowserOpen(true);
            });
          }
        }}><Globe2 size={17} /></IconButton>}
        <IconButton label="Аварійна зупинка" onClick={() => void run(() => api.emergency())}><CircleStop size={17} /></IconButton>
      </div>}</header>
      {error && <div className="alert" role="alert"><span>{error}</span><IconButton label="Закрити повідомлення" onClick={() => setError('')}><X size={16} /></IconButton></div>}
      {view === 'chat' && currentChat && <ChatPrivacy key={'privacy:' + currentChat.id} chat={currentChat} update={setState} />}
      {view === 'chat' ? <Conversation
        key={'conversation:' + draftKey}
        chat={currentChat}
        space={space}
        workspaces={state?.workspaces ?? []}
        skills={state?.skills ?? []}
        messages={messages}
        runs={runs}
        plans={plans}
        activeRun={activeRun}
        stream={stream}
        thinking={thinking}
        pending={pending}
        text={currentDraft.text}
        attachments={currentDraft.attachments}
        pastedImages={currentDraft.pastedImages}
        capture={currentDraft.capture}
        model={activeChatModel}
        adaptiveMode={settings?.adaptiveMode}
        models={health?.models}
        inventory={health?.inventory}
        compatibilities={health?.compatibilities}
        profiles={health?.profiles}
        modelLocked={modelLocked}
        onChangeModel={nextModel => {
          if (currentChat && api.chatModel) {
            void run(async () => setState(await api.chatModel!({ chat: currentChat.id, model: nextModel })));
          } else {
            updateDraft(draftKey, draft => ({ ...draft, draftModel: nextModel }));
          }
        }}
        onSubmit={send}
        onText={nextText => updateDraft(draftKey, draft => ({ ...draft, text: nextText }))}
        onAttachments={nextAttachments => updateDraft(draftKey, draft => ({ ...draft, attachments: nextAttachments }))}
        onPastedImages={nextImages => updateDraft(draftKey, draft => ({ ...draft, pastedImages: nextImages }))}
        onCapture={nextCapture => updateDraft(draftKey, draft => ({ ...draft, capture: nextCapture }))}
        onPick={folder => void pick(folder, !folder)}
        onPickAttachments={() => void pickAttachments()}
        onChangePermissions={api.chatPermissions ? async input => {
          await run(async () => {
            const targetChat = currentChat ?? await api.newChat(space?.id, null);
            if (!currentChat) {
              active.current = targetChat.id;
              setChat(targetChat);
              setDrafts(previous => {
                const moved = previous.__new__;
                if (!moved) return previous;
                return { ...previous, [targetChat.id]: moved, __new__: emptyDraft };
              });
            }
            setState(await api.chatPermissions!({ chatId: targetChat.id, ...input }));
          });
        } : undefined}
        onRetry={() => {
          if (!currentChat) return;
          setPending(true); setStream(''); setThinking(''); setActiveRun(undefined);
          void run(() => api.retry(currentChat.id)).finally(() => setPending(false));
        }}
        onRetryMessage={failed => {
          void submitPrompt(failed.content, [], [], 'off', failed.clientMessageId ?? failed.id);
        }}
        onBindWorkspace={workspaceId => {
          setSpace(workspaceId);
          if (currentChat) {
            void run(async () => setState(await api.chatWorkspace({ chat: currentChat.id, workspace: workspaceId })));
          }
        }}
        onPinSkills={skillIds => {
          void run(async () => {
            const targetChat = currentChat ?? await api.newChat(space?.id);
            if (!currentChat) {
              active.current = targetChat.id;
              setChat(targetChat);
              setDrafts(previous => {
                const moved = previous.__new__;
                if (!moved) return previous;
                return { ...previous, [targetChat.id]: moved, __new__: emptyDraft };
              });
            }
            setState(await api.chatSkills({ chatId: targetChat.id, skillIds }));
          });
        }}
        onOpenWorkspace={workspaceId => {
          setSpace(workspaceId);
          setTarget(undefined);
          go('spaces');
        }}
        onOpenFile={(workspaceId, path, revisionId, diff) => {
          setSpace(workspaceId);
          setTarget({ path, name: path.split('/').at(-1) ?? path, directory: false, revisionId, diff });
          go('spaces');
        }}
        onPausePlan={planId => {
          void run(async () => {
            const updated = await api.pausePlan(planId);
            setPlans(prev => prev.map(p => p.id === updated.id ? updated : p));
            setPending(false);
          });
        }}
        onUpdatePlanBudget={(planId, maxTaskTokens) => void run(() => api.updatePlanBudget(planId, maxTaskTokens))}
        onResumePlan={planId => {
          setPending(true);
          setStream('');
          void run(() => api.resumePlan(planId)).finally(() => setPending(false));
        }}
        onCancelPlan={planId => {
          void run(async () => {
            const updated = await api.cancelPlan(planId);
            setPlans(prev => prev.map(p => p.id === updated.id ? updated : p));
            setPending(false);
          });
        }}
      /> : <div className="page"><h1>{title}</h1>
        {view === 'inbox' && <Inbox chats={state?.chats.filter(item => !item.archived && !item.deleting) ?? []} open={item => void openChat(item)} />}
        {view === 'spaces' && <WorkspaceView
          key={space?.id ?? ''}
          items={state?.workspaces ?? []}
          space={space}
          processes={state?.processes ?? []}
          choose={item => { setSpace(item.id); setTarget(undefined); }}
          pick={folder => void pick(folder)}
          run={run}
          theme={settings?.theme ?? 'dark'}
          chat={() => {
            if (space) {
              void run(async () => {
                const created = await api.newChat(space.id);
                setState(await api.state());
                await openChat(created);
              });
            } else {
              fresh();
            }
          }}
          onMode={mode => {
            if (space) void run(async () => setState(await api.workspace({ id: space.id, mode, background: mode !== 'chat' && Boolean(space.background) })));
          }}
          onPermissions={(mode, permissions: WorkspacePermissions, background) => {
            if (space) void run(async () => setState(await api.workspace({ id: space.id, mode, background, permissions })));
          }}
          target={target}
          tree={tree}
          onTree={setTree}
        />}
        {view === 'project' && (currentProject ? <ProjectView
          project={currentProject}
          workspaces={state?.workspaces ?? []}
          skills={state?.skills ?? []}
          models={health?.models}
          inventory={health?.inventory}
          run={run}
          onUpdate={async patch => {
            if (!api.updateProject) return;
            setState(await api.updateProject(patch));
          }}
          onNewChat={projectId => void run(async () => {
            const created = await api.newChat(undefined, projectId);
            setState(await api.state());
            await openChat(created);
          })}
          onAttachWorkspace={async (projectId, workspaceId) => {
            if (!api.projectWorkspace) return;
            setState(await api.projectWorkspace({ projectId, workspaceId, action: 'attach' }));
          }}
          onDetachWorkspace={async (projectId, workspaceId) => {
            if (!api.projectWorkspace) return;
            setState(await api.projectWorkspace({ projectId, workspaceId, action: 'detach' }));
          }}
          onOpenWorkspace={workspaceId => {
            setSpace(workspaceId);
            setTarget(undefined);
            go('spaces');
          }}
          onPickFolder={async projectId => {
            const picked = await api.pick('folder');
            if (!picked.length || !api.projectWorkspace) return;
            setState(await api.projectWorkspace({ projectId, workspaceId: picked[0].id, action: 'attach' }));
          }}
          onAddResource={async (projectId, path) => {
            if (!api.projectResource) return;
            setState(await api.projectResource({ projectId, action: 'add', path }));
          }}
          onRemoveResource={async (projectId, resourceId) => {
            if (!api.projectResource) return;
            setState(await api.projectResource({ projectId, action: 'remove', resourceId }));
          }}
          onDeleteProject={proj => setDeleteProjectRequest(proj)}
        /> : <p className="muted">Проєкт не знайдено або його було видалено.</p>)}
        {view === 'tasks' && state && <Tasks state={state} run={run} openChat={item => void openChat(item)} />}
        {view === 'skills' && state && <SkillsPage skills={state.skills ?? []} proposals={state.skillProposals ?? []} workspaces={state.workspaces ?? []} run={run} onStateChange={async () => { const latest = await api.state(); setState(latest); }} />}
        {view === 'memory' && state && <MemoryPage run={run} workspace={spaceId} profile={state.profile} />}
        {view === 'autonomy' && state && <Autonomy state={state} modify={values => void modify(values)} />}
        {view === 'settings' && settings && <Preferences
          settings={settings}
          health={health}
          modify={values => void modify(values)}
          onRefreshHardware={api.refreshHardware ? () => void run(async () => { await api.refreshHardware!(); setHealth(await api.metrics()); }) : undefined}
          onRefreshModels={api.modelInventory ? () => void run(async () => { await api.modelInventory!(true); setHealth(await api.metrics()); }) : undefined}
          onCalibrateModel={api.calibrateModel ? (modelName, mode) => void run(async () => { await api.calibrateModel!({ model: modelName, mode }); setHealth(await api.metrics()); }) : undefined}
          onCancelCalibration={api.cancelCalibration ? () => void run(async () => { await api.cancelCalibration!(); setHealth(await api.metrics()); }) : undefined}
          onResetDeveloper={api.resetDeveloperSettings ? () => void run(async () => { setState(await api.resetDeveloperSettings!()); }) : undefined}
        />}
        {view === 'experiment' && state && <Experiment state={state} run={run} changed={value => { setState(value); setSpace(''); setDrafts({}); fresh(true); setView('experiment'); }} />}
        {view === 'log' && <Timeline items={state?.audit ?? []} />}
      </div>}
    </main>
    <aside className="inspector">
      {(Boolean(settings?.right) || showBrowser) && <div className="inspector__resize" onPointerDown={event => { setBrowserExpanded(false); drag('right', event); }} />}
      {showBrowser ? <BrowserView key={currentChat.id} chat={currentChat.id} run={run} capture={nextCapture => updateDraft(currentChat.id, draft => ({ ...draft, capture: nextCapture }))} expanded={browserExpanded} onExpand={() => setBrowserExpanded(!browserExpanded)} activity={browserActivity} /> : <>
      <div className="inspector__header"><CodeXml size={18} /><strong>Робочий контекст</strong></div>
      <section className="inspector__section"><h2><Activity size={16} />Агент</h2><div className="inspector__row"><span>Стан</span><b>{pending || state?.busy ? 'Працює' : health?.online ? 'Готовий' : 'Офлайн'}</b></div><div className="inspector__row"><span>Автономність</span><b>{settings?.autonomous && !settings.gameMode ? 'Активна' : 'Вимкнена'}</b></div>{state?.next && <div className="inspector__row"><span>Наступний цикл</span><b>{date(state.next)}</b></div>}</section>
      <section className="inspector__section"><h2><Folder size={16} />Файли</h2>{space ? <><button className="button inspector__space" onClick={() => go('spaces')}>{space.name}</button><Tree items={tree.slice(0, 30)} open={entry => { setTarget({ ...entry }); go('spaces'); }} /></> : <button className="button" onClick={() => void pick(true)}><Plus size={15} />Додати папку</button>}</section>
      <section className="inspector__section"><h2><Shield size={16} />Дозволи</h2><div className="inspector__row"><span>Режим доступу</span><b>{space ? access[space.mode] : 'Лише чат'}</b></div></section>
      <section className="inspector__section"><h2><Activity size={16} />Ресурси</h2><div className="inspector__row"><span>CPU</span><b>{health?.cpu == null ? '—' : Math.round(health.cpu) + '%'}</b></div><div className="inspector__row"><span>RAM</span><b>{health ? bytes(health.ram) + ' / ' + bytes(health.ramTotal) : '—'}</b></div><div className="inspector__row"><span>VRAM моделі</span><b>{health?.vram == null ? '—' : bytes(health.vram)}</b></div></section>
      <section className="inspector__section"><h2><LayoutGrid size={16} />Відкриті завдання</h2>{state?.tasks.filter(item => item.status === 'open').slice(0, 5).map(item => <p className="inspector__task" key={item.id}>{item.title}</p>)}{!state?.tasks.some(item => item.status === 'open') && <span className="muted">Немає відкритих завдань</span>}</section>
      <section className="inspector__section"><h2><History size={16} />Останні події</h2>{state?.audit.slice(0, 4).map(item => <div className="inspector__row" key={item.id}><span>{eventName(item.kind)}</span><b>{date(item.created)}</b></div>)}</section>
      </>}
    </aside>
    <div id="continuum-overlay-root" />
  </div>;
}
