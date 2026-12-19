import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Activity, Atom, Bell, BookOpen, ChevronRight, CircleStop, Globe2, History, LayoutGrid, MessageSquareDashed, PanelLeft, PanelRight, Plus, Settings2, Sparkles, TerminalSquare, X } from 'lucide-react';
import { chatAllowsCloud, chatTextProvider, providerModelKey } from '../contracts';
import type { ActivityEvent, AgentRun, Chat, ChatProvider, CloudContext, Entry, ExecutionPlan, Message, Metrics, PlanEvent, Project, Settings, State, StreamEvent, WorkspacePermissions } from '../contracts';
import { Splitter } from '../../shared/ui/components/Splitter';
import { StatusIndicator } from '../../shared/ui/components/Feedback';
import { api, IconButton, permissionLabels, Timeline, workspaceBasePermissions } from './controls';
import { StatusBar } from './components/StatusBar';
import { ChatLifecycle } from './ChatLifecycle';
import { ChatSettingsPopover } from './ChatSettingsPopover';
import { Conversation } from './Conversation';
import type { Capture, PastedImage } from './Conversation';
import { ProjectView } from './ProjectView';
import { WorkspaceView } from './WorkspaceView';
import type { FileTarget } from './WorkspaceView';
import { WorkspaceInspector } from './WorkspaceInspector';
import { WorkspaceFiles } from './WorkspaceFiles';
import type { OpenWorkspaceFiles, WorkspaceFileMode, WorkspaceFileTarget } from './WorkspaceFiles';
import { TerminalPanel } from './TerminalPanel';
import { BrowserView } from './BrowserView';
import { Autonomy, Experiment, Inbox, MemoryPage, Preferences, Tasks } from './Pages';
import { SkillsPage } from './SkillsPage';

const sections = [
  ['skills', 'Навички', Sparkles], ['tasks', 'Завдання', LayoutGrid], ['memory', 'Пам’ять', BookOpen],
  ['autonomy', 'Автономність', Atom], ['experiment', 'Експеримент', Activity], ['log', 'Журнал активності', History],
  ['settings', 'Налаштування', Settings2],
] as const;
type View = 'chat' | 'inbox' | 'project' | 'spaces' | typeof sections[number][0];
type ComposerDraft = { text: string; attachments: string[]; pastedImages: PastedImage[]; capture: Capture; draftModel?: string; draftProvider?: ChatProvider; privateContext?: boolean };
const emptyDraft: ComposerDraft = { text: '', attachments: [], pastedImages: [], capture: 'off' };
const emptyTree: Entry[] = [];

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
  const [state, setSnapshot] = useState<State>();
  const acceptedVersion = useRef(0);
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
  const [activeStreamMessageId, setActiveStreamMessageId] = useState<string>();
  const [pending, setPending] = useState(false);
  useEffect(() => { if (!pending) setActiveStreamMessageId(undefined); }, [pending]);
  const [creatingChat, setCreatingChat] = useState(false);
  const [error, setError] = useState('');
  const [treeResult, setTree] = useState<{context: string; entries: Entry[]}>();
  const treeRequest = useRef(0);
  const [target, setTarget] = useState<FileTarget>();
  const [fileTarget, setFileTarget] = useState<{context:string; file:WorkspaceFileTarget}>();
  const [fileModes, setFileModes] = useState<Record<string, WorkspaceFileMode>>({});
  const [rightWidths, setRightWidths] = useState<Record<string, number>>({});
  const [terminalPanels, setTerminalPanels] = useState<Record<string, boolean>>({});
  const [terminalStart, setTerminalStart] = useState<{key:string; sequence:number; path:string}>();
  const terminalSequence = useRef(0);
  const buffersByContext = useRef(new Map<string, OpenWorkspaceFiles>());
  const [leftPreview, setLeft] = useState<number>();
  const [rightPreview, setRight] = useState<number>();
  const leftPreviewRef = useRef<number | undefined>(undefined);
  const rightPreviewRef = useRef<number | undefined>(undefined);
  const draggingSideRef = useRef<'left' | 'right' | null>(null);
  const [rightPaneMode, setRightPaneMode] = useState<'inspector' | 'browser'>('inspector');
  const [forceCompactInspector, setForceCompactInspector] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth));
  const [draggingSide, setDraggingSide] = useState<'left' | 'right' | null>(null);
  const [terminalDrag, setTerminalDrag] = useState(false);
  const [gitRepoState, setGitRepoState] = useState<{ isRepo: boolean; dirtyCount: number }>({ isRepo: false, dirtyCount: 0 });
  const [editorCursor, setEditorCursor] = useState<{ lineNumber: number; column: number } | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [projectSettingsId, setProjectSettingsId] = useState('');
  const projectDialog = useRef<HTMLDialogElement>(null);
  const [deleteProjectRequest, setDeleteProjectRequest] = useState<Project | null>(null);
  const active = useRef<string | undefined>(undefined);
  const navigation = useRef(0);
  const openChatRef = useRef<(item: Chat) => Promise<void>>(async () => undefined);
  const currentChat = state?.chats.find(item => item.id === chat?.id) ?? chat;
  const draftKey = currentChat?.id ?? '__new__';
  const currentDraft = drafts[draftKey] ?? emptyDraft;
  const currentProject = view === 'project'
    ? state?.projects?.find(item => item.id === selectedProjectId)
    : view === 'chat' && currentChat?.projectId
      ? state?.projects?.find(item => item.id === currentChat.projectId)
      : undefined;
  const effectiveSpaceId = view === 'chat' && !currentChat?.deleting && (!currentChat?.projectId || currentProject?.workspaceIds.includes(currentChat.workspace))
    ? currentChat?.workspace : view === 'spaces' ? spaceId : undefined;
  const boundSpace = state?.workspaces.find(item => item.id === effectiveSpaceId);
  const ceiling = effectiveSpaceId ? currentProject?.workspacePermissions?.[effectiveSpaceId] : undefined;
  const space = boundSpace && ceiling ? (() => {
    const permissions = {...workspaceBasePermissions(boundSpace)};
    for (const [key] of permissionLabels) permissions[key] = permissions[key] && ceiling[key];
    return {...boundSpace,permissions};
  })() : boundSpace;
  const treeContext = JSON.stringify([state?.profile, view, view === 'chat' ? currentChat?.id : null, effectiveSpaceId, space?.mode, space?.permissions, currentChat?.permissionPolicy]);
  const tree = treeResult?.context === treeContext ? treeResult.entries : emptyTree;
  const profile = state?.profile;
  const chatContext = profile && view === 'chat' && currentChat ? `${profile}:${currentChat.id}` : undefined;
  const filesContext = chatContext && space ? `${chatContext}:${space.id}` : undefined;
  const fileBuffers = filesContext ? buffersByContext.current.get(filesContext) ?? {tabs:[]} : undefined;
  if (filesContext && fileBuffers) buffersByContext.current.set(filesContext, fileBuffers);
  const projectSettings = state?.projects?.find(project => project.id === projectSettingsId);
  const settings = state?.settings;
  const storedRightWidth = chatContext && !currentChat?.temporary ? Number(localStorage.getItem(`continuum-inspector-width:${chatContext}`)) : 0;
  const rightWidth = (chatContext ? rightWidths[chatContext] : undefined) || (Number.isFinite(storedRightWidth) ? storedRightWidth : 0) || settings?.right || settings?.rightPreferredWidth || 310;
  const activeChatModel = currentChat?.model || currentDraft.draftModel || settings?.model || 'Ollama';
  const [switchingModel,setSwitchingModel]=useState(false);
  const choice=currentChat?.provider ?? currentDraft.draftProvider ?? 'auto';
  const routingAvailable=Boolean(api.provider && api.chatModel && chatAllowsCloud(currentChat));
  const provider=settings && routingAvailable ? chatTextProvider(settings,choice) : 'ollama';
  const [cloudSession,setCloudSession]=useState<string>();
  const [cloudContext,setCloudContext]=useState<CloudContext>({history:true,memory:false,agent:false});
  const consentModel=provider!=='ollama' && settings && view==='chat' && api.revokeCloudSession
    ? settings[providerModelKey(provider)] : undefined;
  useEffect(()=>()=>{
    if (cloudSession && cloudSession!=='pending') void api.revokeCloudSession?.(cloudSession).catch(()=>undefined);
  },[cloudSession]);
  useEffect(()=>setCloudSession(undefined),[profile,provider,consentModel,view,settings?.modelMode]);
  useEffect(()=>{
    setCloudContext(previous=>({...previous,memory:false,agent:false}));
  },[profile,view]);
  const displayModel=provider==='ollama' || !settings ? activeChatModel : settings[providerModelKey(provider)] || 'Оберіть модель';
  const modelLocked = Boolean(
    switchingModel || pending ||
    activeRun?.status === 'running' ||
    plans.some(p => ['planning', 'running', 'paused', 'verifying'].includes(p.status)),
  );
  const unread = state?.chats.filter(item => !item.archived && !item.deleting).reduce((sum, item) => sum + item.unread, 0) ?? 0;

  function setState(latest: State) {
    if (latest.version !== undefined && latest.version < acceptedVersion.current) return false;
    if (latest.version !== undefined) acceptedVersion.current = latest.version;
    setSnapshot(latest);
    return true;
  }

  function updateDraft(key: string, updater: (draft: ComposerDraft) => ComposerDraft) {
    setDrafts(previous => ({ ...previous, [key]: updater(previous[key] ?? emptyDraft) }));
  }

  async function run<T>(work: () => Promise<T>) {
    const request = navigation.current;
    setError('');
    try { return await work(); } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      if (navigation.current === request) setError(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, ''));
      return undefined;
    }
  }

  useEffect(() => {
    if (projectSettings && !projectDialog.current?.open) projectDialog.current?.showModal();
  }, [projectSettings?.id]);

  useEffect(() => {
    void run(async () => setState(await api.state()));
    const unsub = api.onState(latest => {
      if (!setState(latest)) return;
      const id = active.current;
      if (id && !latest.chats.some(item => item.id === id)) clearDeletedChat(id);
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
    if (event.messageId && !event.done) setActiveStreamMessageId(event.messageId);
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
      }).catch(() => { if (event.chat === active.current) setPending(false); });
    }
  }), []);

  useEffect(() => api.onActivity((event: ActivityEvent) => {
    if (event.chat !== active.current || (event.profile && event.profile !== profile)) return;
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
  }), [settings?.browserAutoOpen, profile]);

  useEffect(() => api.onPlan((event: PlanEvent) => {
    if (event.chat !== active.current) return;
    setPlans(previous => previous.some(item => item.id === event.plan.id)
      ? previous.map(item => item.id === event.plan.id ? event.plan : item)
      : [...previous, event.plan]);
  }), []);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  async function refreshTree() {
    const request = ++treeRequest.current;
    if (!space) return;
    try {
      const input = { id: space.id, path: '' };
      const entries = view === 'chat' && currentChat && profile ? await api.chatTree({ ...input, profile, chat: currentChat.id }) : await api.tree(input);
      if (request === treeRequest.current) setTree({ context: treeContext, entries });
    } catch {
      if (request === treeRequest.current) setTree({ context: treeContext, entries: [] });
    }
  }

  useEffect(() => {
    void refreshTree();
    return () => { treeRequest.current += 1; };
  }, [treeContext]);

  function fresh(clearNewDraft = false) {
    setCloudSession(undefined);
    setCloudContext(previous=>({...previous,memory:false,agent:false}));
    navigation.current += 1;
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
    setBrowserOpen(false);
    setBrowserExpanded(false);
    setRightPaneMode('inspector');
    setTerminalStart(undefined);
    setView('chat');
  }

  function clearDeletedChat(id: string) {
    for (const key of buffersByContext.current.keys()) {
      if (key.split(':')[1] === id) buffersByContext.current.delete(key);
    }
    setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== id)));
    if (active.current === id) {
      setBrowserOpen(false);
      fresh();
    }
  }

  async function openChat(item: Chat) {
    fresh();
    const request = navigation.current;
    active.current = item.id;
    setChat(item);
    if (profile && item.projectId && !item.temporary && !item.archived) localStorage.setItem(`continuum-project-chat:${profile}:${item.projectId}`,item.id);
    await run(async () => {
      const [rows, loadedRuns, loadedPlans] = await Promise.all([api.messages(item.id), api.runs(item.id), api.plans(item.id)]);
      if (active.current === item.id && navigation.current === request) {
        setMessages(rows);
        setRuns(loadedRuns);
        setPlans(loadedPlans);
      }
    });
  }
  openChatRef.current = openChat;

  function newIndependentChat() {
    setSelectedProjectId('');
    fresh(true);
    const request = navigation.current;
    setCreatingChat(true);
    void run(async () => {
      const created = await api.newChat();
      const latest = await api.state();
      if (request !== navigation.current) return;
      setState(latest);
      setDrafts(previous => ({...previous,[created.id]:previous.__new__ ?? emptyDraft,__new__:emptyDraft}));
      await openChat(created);
    }).finally(() => setCreatingChat(false));
  }

  function insertContext(text: string) {
    updateDraft(draftKey, draft => ({...draft, privateContext:true, text:[draft.text, text.slice(0, 8000)].filter(Boolean).join('\n\n')}));
  }

  function showFiles() {
    setBrowserOpen(false);
    setRightPaneMode('inspector');
    if (window.innerWidth < 1100) setForceCompactInspector(true);
    if (settings && !settings.right) void modify({right:settings.rightPreferredWidth || 310});
  }

  function toggleTerminal() {
    if (creatingChat) return;
    if (chatContext) {
      setTerminalPanels(previous => ({...previous, [chatContext]:!previous[chatContext]}));
      setTerminalStart(undefined);
      return;
    }
    if (view !== 'chat') return;
    const request = navigation.current;
    void run(async () => {
      const created = await api.newChat();
      const latest = await api.state();
      if (navigation.current !== request) return;
      setState(latest);
      setTerminalPanels(previous => ({...previous, [`${latest.profile}:${created.id}`]:true}));
      await openChat(created);
    });
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (view === 'chat' && event.code === 'Backquote' && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault(); toggleTerminal();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [view, chatContext, creatingChat]);

  async function submitPrompt(submittedText: string, submittedAttachments: string[], submittedImages: PastedImage[], submittedCapture: Capture, existingClientId?: string, overrideModel?: string, privateContext?: boolean, draftProvider?: ChatProvider) {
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
      private: privateContext,
    };
    setError('');
    setPending(true);
    setStream('');
    setThinking('');
    setActiveRun(undefined);
    setMessages(previous => existingClientId
      ? previous.map(m => m.clientMessageId === existingClientId || m.id === existingClientId ? { ...m, status: 'sending', error: undefined } : m)
      : [...previous, optimistic]);

    const request = navigation.current;
    try {
      const item = chat ?? await api.newChat();
      if (!chat && (draftProvider || (overrideModel && overrideModel !== item.model)) && api.chatModel) {
        setState(await api.chatModel({ chat: item.id, model: overrideModel || item.model || activeChatModel, provider:draftProvider }));
      }
      if (navigation.current === request) {
        active.current = item.id;
        setChat(item);
        if (!chat) setDrafts(previous=>({...previous,__new__:emptyDraft}));
      }
      const command=/^\/(openai|gemini)\s+(\S+)/iu.exec(submittedText.trim());
      const sameTarget=command && command[1].toLowerCase()===provider && command[2]===consentModel;
      const cloud=consentModel && provider!=='ollama' && !existingClientId && !privateContext &&
        (!submittedText.trim().startsWith('/') || (sameTarget && !submittedAttachments.length && !submittedImages.length)) ? cloudContext : undefined;
      let session=cloud ? cloudSession : undefined;
      if(session==='pending' && api.grantCloudSession && profile && provider!=='ollama' && consentModel && cloud){
        if(navigation.current!==request) throw new Error('Чат змінився.');
        session=await api.grantCloudSession({profile,chat:item.id,provider,model:consentModel,context:cloud});
        if(navigation.current!==request){
          await api.revokeCloudSession?.(session);
          throw new Error('Чат змінився.');
        }
        setCloudSession(session);
      }
      await api.send({
        chat: item.id,
        text: submittedText,
        cloudSession:session,
        cloudContext:cloud,
        attachments: submittedAttachments,
        images: imagePayloads.length ? imagePayloads : undefined,
        browserImage: submittedCapture === 'image',
        browserPage: submittedCapture === 'page',
        clientMessageId,
        privateContext,
      });
      if (active.current === item.id) {
        const [rows, loadedRuns, loadedPlans] = await Promise.all([api.messages(item.id), api.runs(item.id), api.plans(item.id)]);
        if (active.current !== item.id) return;
        if (rows.at(-1)?.errorDetail?.startsWith('Дозвіл застарів') || rows.at(-1)?.errorDetail==='Передачу відхилено.') setCloudSession(undefined);
        setMessages(previous => reconcileMessages(previous, rows));
        setRuns(loadedRuns);
        setPlans(loadedPlans);
        setPending(false);
        setStream('');
      }
    } catch (failure) {
      if (navigation.current !== request) return;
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
    if (creatingChat || switchingModel || pending || (!currentDraft.text.trim() && !currentDraft.attachments.length && !currentDraft.pastedImages.length && currentDraft.capture === 'off')) return;
    const submittedText = currentDraft.text;
    const submittedAttachments = currentDraft.attachments;
    const submittedImages = currentDraft.pastedImages;
    const submittedCapture = currentDraft.capture;
    const submittedModel = currentDraft.draftModel;
    setDrafts(previous => ({ ...previous, [draftKey]: currentChat ? emptyDraft : {...emptyDraft,draftProvider:currentDraft.draftProvider,draftModel:submittedModel} }));
    void submitPrompt(submittedText, submittedAttachments, submittedImages, submittedCapture, undefined, submittedModel, currentDraft.privateContext, currentDraft.draftProvider);
  }

  async function pick(folder: boolean) {
    await run(async () => {
      const items = await api.pick(folder ? 'folder' : 'files');
      if (!items.length) return;
      setState(await api.state());
      setSpace(items[0].id); setTarget(undefined); setView('spaces');
    });
  }

  async function pickChatFolder() {
    if (currentProject) { setProjectSettingsId(currentProject.id); return; }
    const request = navigation.current;
    await run(async () => {
      const items = await api.pick('folder');
      if (!items.length || request !== navigation.current) return;
      await bindChatFolder(items[0].id);
    });
  }

  async function bindChatFolder(workspaceId: string) {
    if (currentChat) {
      if (currentChat.workspace !== workspaceId && fileBuffers?.tabs.some(tab => tab.draft !== undefined) && !window.confirm('Поточні правки залишаться у вкладках попередньої папки. Змінити папку?')) return;
      setState(await api.chatWorkspace({chat:currentChat.id,workspace:workspaceId}));
    } else if (workspaceId) {
      const request = navigation.current;
      const created = await api.newChat(workspaceId);
      const latest = await api.state();
      if (request !== navigation.current) return;
      setState(latest);
      setDrafts(previous => ({...previous,[created.id]:previous.__new__ ?? emptyDraft,__new__:emptyDraft}));
      await openChat(created);
    }
  }

  async function pickAttachments() {
    if (!api.pickAttachments) {
      setError('Вибір вкладень недоступний у цьому режимі.');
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

  function clampRightWidth(rawWidth: number, currentLeftWidth: number): number {
    const maxAllowedByViewport = Math.max(240, viewportWidth - currentLeftWidth - 360);
    return Math.max(240, Math.min(760, maxAllowedByViewport, rawWidth));
  }

  function saveRightWidth(value: number) {
    if (!chatContext) return modify({ right: value, rightPreferredWidth: value });
    setRightWidths(previous => ({ ...previous, [chatContext]: value }));
    if (!currentChat?.temporary) localStorage.setItem(`continuum-inspector-width:${chatContext}`, String(value));
    return Promise.resolve();
  }

  function handleLeftSplitterChange(next: number) {
    const clamped = Math.max(175, Math.min(380, next));
    leftPreviewRef.current = clamped;
    setLeft(clamped);
    if (draggingSideRef.current !== 'left') {
      void modify({ left: clamped }).finally(() => {
        if (draggingSideRef.current !== 'left') {
          leftPreviewRef.current = undefined;
          setLeft(undefined);
        }
      });
    }
  }

  function handleLeftSplitterDrag(dragging: boolean) {
    if (dragging) {
      draggingSideRef.current = 'left';
      setDraggingSide('left');
      return;
    }
    draggingSideRef.current = null;
    setDraggingSide(null);
    const commitVal = leftPreviewRef.current;
    if (commitVal !== undefined) {
      void modify({ left: commitVal }).finally(() => {
        leftPreviewRef.current = undefined;
        setLeft(undefined);
      });
    }
  }

  function handleRightSplitterChange(next: number) {
    const clamped = clampRightWidth(next, leftWidth);
    rightPreviewRef.current = clamped;
    setRight(clamped);
    if (draggingSideRef.current !== 'right') {
      void saveRightWidth(clamped).finally(() => {
        if (draggingSideRef.current !== 'right') {
          rightPreviewRef.current = undefined;
          setRight(undefined);
        }
      });
    }
  }

  function handleRightSplitterDrag(dragging: boolean) {
    if (dragging) {
      setBrowserExpanded(false);
      draggingSideRef.current = 'right';
      setDraggingSide('right');
      return;
    }
    draggingSideRef.current = null;
    setDraggingSide(null);
    const commitVal = rightPreviewRef.current;
    if (commitVal !== undefined) {
      void saveRightWidth(commitVal).finally(() => {
        rightPreviewRef.current = undefined;
        setRight(undefined);
      });
    }
  }

  function go(next: View) { navigation.current += 1; setView(next); setError(''); }

  function openProject(projectId: string) {
    const chats = state?.chats.filter(item => item.projectId === projectId && !item.archived && !item.deleting) ?? [];
    const visited = profile ? localStorage.getItem(`continuum-project-chat:${profile}:${projectId}`) : null;
    const latest = chats.find(item => item.id === visited) ?? chats[0];
    if (latest) { void openChat(latest); return; }
    fresh();
    setSelectedProjectId(projectId);
    go('project');
  }

  function createProjectChat(projectId: string) {
    const request = navigation.current;
    void run(async () => {
      const created = await api.newChat(undefined, projectId);
      const latest = await api.state();
      if (request !== navigation.current) return;
      setState(latest);
      await openChat(created);
    });
  }

  const title = view === 'chat'
    ? currentChat?.title ?? 'Новий чат'
    : view === 'project'
      ? (currentProject?.name ?? 'Проєкт')
      : view === 'spaces' ? 'Розширені файлові доступи' : view === 'inbox'
        ? 'Вхідні'
        : sections.find(section => section[0] === view)?.[1];

  const compactViewport = viewportWidth < 1100;
  const effectiveLeftStored = compactViewport && (settings?.left ?? 235) > 220 ? 220 : (settings?.left ?? 235);
  const leftWidth = leftPreview ?? effectiveLeftStored;
  const leftOpen = Boolean(leftWidth > 0);
  const showBrowser = view === 'chat' && browserOpen && currentChat && !currentChat.archived && !currentChat.deleting;
  const rightUserOpen = Boolean(settings?.right);
  const effectiveRightOpen = rightUserOpen && (!compactViewport || forceCompactInspector);
  const displayBrowserInRight = Boolean(showBrowser && (rightPaneMode === 'browser' || !effectiveRightOpen));
  const inspectorOpen = effectiveRightOpen && !displayBrowserInRight;
  const numericRightWidth = clampRightWidth(rightPreview ?? rightWidth, leftWidth);
  const resolvedRightWidth = displayBrowserInRight && browserExpanded
    ? 'min(65vw, 950px)'
    : displayBrowserInRight
      ? `${Math.max(330, rightPreview ?? rightWidth)}px`
      : inspectorOpen
        ? `${numericRightWidth}px`
        : '0px';
  const maxRightAllowed = Math.max(240, Math.min(760, viewportWidth - leftWidth - 360));
  const rememberedTab = chatContext && !currentChat?.temporary ? localStorage.getItem(`continuum-inspector:${chatContext}`) : null;
  const savedTab = rememberedTab && ['files','editor','changes','activity','resources'].includes(rememberedTab) ? rememberedTab as WorkspaceFileMode : undefined;
  const selectedTab = chatContext ? fileModes[chatContext] ?? savedTab ?? settings?.inspectorTab ?? 'files' : settings?.inspectorTab ?? 'files';
  const inspectorTab = !filesContext && (selectedTab === 'editor' || selectedTab === 'changes') ? 'files' : selectedTab;
  function changeInspectorTab(tab: WorkspaceFileMode) {
    if (chatContext) {
      setFileModes(previous => ({...previous, [chatContext]:tab}));
      if (!currentChat?.temporary) localStorage.setItem(`continuum-inspector:${chatContext}`, tab);
    } else if (tab !== 'editor' && tab !== 'changes') void modify({inspectorTab:tab});
  }
  const planWorkspaceLocked = plans.some(plan => ['planning', 'running', 'paused', 'verifying'].includes(plan.status));
  const activeEditorPath = filesContext ? fileBuffers?.selected : undefined;
  const shellClass = [
    'c2-shell',
    'shell',
    draggingSide ? 'c2-shell--resizing-col shell--resizing' : terminalDrag ? 'c2-shell--resizing-row shell--resizing' : '',
  ].filter(Boolean).join(' ');

  useEffect(() => {
    if (!filesContext || !space) {
      setGitRepoState({ isRepo: false, dirtyCount: 0 });
      setEditorCursor(null);
      return;
    }
    let alive = true;
    void api.gitChanges({ profile: profile!, chat: currentChat!.id, id: space.id, path: '' })
      .then(result => {
        if (!alive) return;
        setGitRepoState({ isRepo: result !== null, dirtyCount: result?.length ?? 0 });
      })
      .catch(() => { if (alive) setGitRepoState({ isRepo: false, dirtyCount: 0 }); });
    return () => { alive = false; };
  }, [filesContext, tree]);

  return <div className={shellClass} data-theme={settings?.theme ?? 'dark'} data-testid="c2-shell">
    <div className="c2-frame">
      <div className="c2-body">
        {leftOpen && (
          <>
            <aside
              className={'c2-sidebar sidebar' + (viewportWidth < 740 ? ' c2-sidebar--mobile-drawer' : '')}
              aria-label="Головна навігація"
              data-testid="sidebar"
              style={{ width: `${leftWidth}px` }}
            >
              <div className="c2-sidebar__top">
                <div className="c2-sidebar__brand brand">
                  <div className="c2-sidebar__logo">
                    <span className="c2-sidebar__mark brand__mark" aria-hidden="true"><Atom size={16} /></span>
                    <span>Continuum</span>
                  </div>
                  <small className="muted">Локальний агент</small>
                </div>
                <div className="c2-sidebar__actions">
                  <button className="c2-btn c2-btn--secondary c2-btn--sm sidebar__new" disabled={creatingChat} onClick={newIndependentChat}>
                    <Plus size={14} /><span>Новий чат</span>
                  </button>
                  <button
                    className="c2-btn c2-btn--icon c2-btn--sm sidebar__temporary"
                    aria-label="Тимчасовий чат"
                    title="Тимчасовий чат"
                    onClick={() => void run(async () => {
                      const request = navigation.current;
                      const created = await api.newTemporaryChat();
                      const latest = await api.state();
                      if (navigation.current !== request) return;
                      setState(latest);
                      await openChat(created);
                    })}
                  >
                    <MessageSquareDashed size={15} />
                  </button>
                </div>
              </div>
              <nav className="c2-sidebar__nav navigation" aria-label="Навігація">
                <button className={'c2-nav-item' + (view === 'inbox' ? ' c2-nav-item--active navigation__item navigation__item--active' : ' navigation__item')} onClick={() => go('inbox')}>
                  <Bell size={15} aria-hidden="true" />
                  <span className="c2-nav-item__label">Вхідні</span>
                  {unread > 0 && <b className="c2-nav-item__count navigation__count">{unread}</b>}
                </button>
                {sections.map(([key, label, Icon]) => (
                  <button key={key} className={'c2-nav-item' + (view === key ? ' c2-nav-item--active navigation__item navigation__item--active' : ' navigation__item')} onClick={() => go(key)}>
                    <Icon size={15} aria-hidden="true" />
                    <span className="c2-nav-item__label">{label}</span>
                  </button>
                ))}
              </nav>
              <ChatLifecycle
                key={state?.profile}
                state={state}
                current={currentChat}
                selectedProjectId={currentProject?.id}
                open={item => void openChat(item)}
                openProject={openProject}
                openProjectSettings={setProjectSettingsId}
                confirmDirty={ids => ![...buffersByContext.current.entries()].some(([key, buffers]) => ids.includes(key.split(':')[1]) && buffers.tabs.some(buffer => buffer.draft !== undefined)) || window.confirm('У проєкті є незбережені правки. Продовжити видалення проєкту?')}
                newChatInProject={createProjectChat}
                deleteProjectRequest={deleteProjectRequest}
                onClearDeleteProjectRequest={() => setDeleteProjectRequest(null)}
                update={(latest, deletedId) => {
                  if (deletedId) clearDeletedChat(deletedId);
                  setState(latest);
                }}
              />
              <div className="c2-sidebar__footer sidebar__status">
                <button
                  type="button"
                  className={'c2-btn c2-btn--ghost c2-btn--sm' + (view === 'settings' ? ' c2-btn--active' : '')}
                  onClick={() => go('settings')}
                >
                  <Settings2 size={14} aria-hidden="true" />
                  <span>Налаштування</span>
                </button>
                <StatusIndicator tone={health?.online ? 'success' : 'danger'} label={health?.online ? 'Онлайн' : 'Офлайн'} />
              </div>
            </aside>
            {viewportWidth >= 740 && (
              <Splitter
                orientation="vertical"
                value={leftWidth}
                min={175}
                max={380}
                ariaLabel="Розділювач ширини лівої панелі"
                onChange={handleLeftSplitterChange}
                onDragStateChange={handleLeftSplitterDrag}
                onReset={() => void modify({ left: 235 })}
              />
            )}
          </>
        )}

        <div className="c2-workbench">
          <div className="c2-workbench__top">
            <main className="c2-main main" data-testid="main-area">
              <header className="c2-header topbar" data-testid="chat-header">
                <div className="c2-header__left topbar__title">
                  {!leftOpen && settings && (
                    <IconButton
                      label="Розгорнути ліву панель"
                      active={false}
                      dataAttr="toggle-left-panel-inline"
                      onClick={() => void modify({ left: 235 })}
                    >
                      <PanelLeft size={17} />
                    </IconButton>
                  )}
                  <div className="c2-breadcrumbs">
                    <span className="c2-breadcrumbs__item">Continuum</span>
                    <ChevronRight size={14} aria-hidden="true" />
                    {view === 'chat' && currentProject && (
                      <>
                        <button
                          type="button"
                          className="c2-breadcrumbs__btn topbar__crumb"
                          title={currentProject.name}
                          onClick={() => setProjectSettingsId(currentProject.id)}
                        >
                          {currentProject.name}
                        </button>
                        <ChevronRight size={14} aria-hidden="true" />
                      </>
                    )}
                    <strong className="c2-breadcrumbs__item c2-breadcrumbs__item--current" title={title}>{title}</strong>
                  </div>
                </div>
                {settings && (
                  <div className="c2-header__actions topbar__actions">
                    {view === 'chat' && (
                      <ChatSettingsPopover
                        key={chatContext ?? 'new'}
                        chat={currentChat}
                        project={currentProject}
                        space={space}
                        workspaces={state?.workspaces ?? []}
                        skills={state?.skills ?? []}
                        adaptiveMode={settings.adaptiveMode}
                        activeModel={displayModel}
                        modelProfile={provider==='ollama' ? health?.profiles?.[activeChatModel] ?? health?.profiles?.[activeChatModel + ':latest'] : undefined}
                        planWorkspaceLocked={planWorkspaceLocked}
                        draftText={currentDraft.text}
                        onBindWorkspace={workspaceId => void run(() => bindChatFolder(workspaceId))}
                        onPickFolder={() => void pickChatFolder()}
                        onOpenWorkspace={workspaceId => { if (workspaceId === space?.id) {changeInspectorTab('files'); showFiles();} }}
                        onUpdateChatPrivacy={async value => {
                          if (!currentChat) return;
                          setState(await api.updateChat({ chat: currentChat.id, ...value }));
                        }}
                        onPinSkills={skillIds => {
                          void run(async () => {
                            const targetChat = currentChat ?? await api.newChat();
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
                        onInsertSkillToken={token => {
                          updateDraft(draftKey, draft => ({
                            ...draft,
                            text: draft.text ? `${draft.text} ${token}` : `${token} `,
                          }));
                        }}
                        onOpenGlobalSettings={() => go('settings')}
                      />
                    )}
                    <IconButton
                      label={settings.left ? 'Згорнути ліву панель' : 'Розгорнути ліву панель'}
                      active={Boolean(settings.left)}
                      dataAttr="toggle-left-panel"
                      onClick={() => void modify({ left: settings.left ? 0 : 235 })}
                    >
                      <PanelLeft size={17} />
                    </IconButton>
                    <IconButton
                      label={inspectorOpen ? 'Згорнути праву панель' : 'Розгорнути праву панель'}
                      active={inspectorOpen}
                      dataAttr="toggle-right-panel"
                      onClick={() => {
                        if (displayBrowserInRight) {
                          setRightPaneMode('inspector');
                          if (compactViewport) setForceCompactInspector(true);
                          if (!settings.right) void modify({ right: settings.rightPreferredWidth || 310 });
                        } else if (compactViewport && !inspectorOpen) {
                          showFiles();
                        } else {
                          setForceCompactInspector(false);
                          void modify({ right: settings.right ? 0 : (settings.rightPreferredWidth || 310) });
                        }
                      }}
                    >
                      <PanelRight size={17} />
                    </IconButton>
                    {view === 'chat' && !currentChat?.archived && !currentChat?.deleting && <IconButton label="Інтегрований термінал" active={Boolean(chatContext && terminalPanels[chatContext])} onClick={toggleTerminal}><TerminalSquare size={17} /></IconButton>}
                    {view === 'chat' && !currentChat?.archived && !currentChat?.deleting && (
                      <IconButton
                        label={displayBrowserInRight ? 'Приховати браузер чату' : 'Відкрити браузер чату'}
                        active={displayBrowserInRight}
                        dataAttr="toggle-browser-panel"
                        onClick={() => {
                          if (currentChat) {
                            if (displayBrowserInRight) {
                              setBrowserOpen(false);
                              setRightPaneMode('inspector');
                            } else {
                              setBrowserOpen(true);
                              setRightPaneMode('browser');
                            }
                          } else {
                            void run(async () => {
                              const request = navigation.current;
                              const created = await api.newChat();
                              const latest = await api.state();
                              if (navigation.current !== request) return;
                              setState(latest);
                              await openChat(created);
                              setBrowserOpen(true);
                              setRightPaneMode('browser');
                            });
                          }
                        }}
                      >
                        <Globe2 size={17} />
                      </IconButton>
                    )}
                    <IconButton label="Аварійна зупинка" dataAttr="emergency-stop" onClick={() => void run(() => api.emergency())}>
                      <CircleStop size={17} />
                    </IconButton>
                  </div>
                )}
              </header>
              {error && <div className="alert" role="alert"><span>{error}</span><IconButton label="Закрити повідомлення" onClick={() => setError('')}><X size={16} /></IconButton></div>}
              {view === 'chat' ? <Conversation
                key={'conversation:' + draftKey}
                chat={currentChat}
                project={currentProject}
                space={space}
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
                cloudConsent={consentModel ? {
                  target:(provider==='openai'?'OpenAI':'Gemini')+' · '+consentModel+(currentChat?.projectId?' · дані проєкту й результати інструментів':''),
                  enabled:Boolean(cloudSession),
                  toggle:enabled=>setCloudSession(enabled ? 'pending' : undefined),
                  context:cloudContext,
                  change:patch=>{
                    setCloudSession(previous=>previous ? 'pending' : undefined);
                    setCloudContext(previous=>({...previous,...patch}));
                  },
                } : undefined}
                switchingModel={switchingModel}
                routing={routingAvailable && settings && profile ? {
                  profile, settings, choice,
                  choose:provider=>{
                    setCloudSession(undefined);
                    if (currentChat && api.chatModel) {
                      setSwitchingModel(true);
                      void run(async()=>setState(await api.chatModel!({chat:currentChat.id,model:activeChatModel,provider}))).finally(()=>setSwitchingModel(false));
                    } else updateDraft(draftKey,draft=>({...draft,draftProvider:provider}));
                  },
                  save:values=>{setCloudSession(undefined); setSwitchingModel(true); void modify(values).finally(()=>setSwitchingModel(false));},
                } : undefined}
                online={health?.online ?? true}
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
                onOpenModelSettings={() => go('settings')}
                onSubmit={send}
                onText={nextText => updateDraft(draftKey, draft => ({ ...draft, text: nextText }))}
                onAttachments={nextAttachments => updateDraft(draftKey, draft => ({ ...draft, attachments: nextAttachments }))}
                onPastedImages={nextImages => updateDraft(draftKey, draft => ({ ...draft, pastedImages: nextImages }))}
                onCapture={nextCapture => updateDraft(draftKey, draft => ({ ...draft, capture: nextCapture }))}
                onPickFolder={() => void pickChatFolder()}
                onPickAttachments={() => void pickAttachments()}
                onChangePermissions={api.chatPermissions ? async input => {
                  await run(async () => {
                    const targetChat = currentChat ?? await api.newChat();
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
                    setCloudSession(undefined);
                  });
                } : undefined}
                onRetry={() => {
                  if (!currentChat) return;
                  setPending(true); setStream(''); setThinking(''); setActiveRun(undefined);
                  void run(() => api.retry(currentChat.id)).finally(() => {if (active.current === currentChat.id) setPending(false);});
                }}
                activeStreamMessageId={activeStreamMessageId}
                onContinueMessage={msg => {
                  if (!currentChat || !api.continueMessage) return;
                  setError('');
                  setPending(true);
                  setActiveStreamMessageId(msg.id);
                  setStream(msg.content);
                  setThinking('');
                  setActiveRun(undefined);
                  void run(() => api.continueMessage!({ chat: currentChat.id, messageId: msg.id })).finally(() => {
                    if (active.current === currentChat.id) setPending(false);
                  });
                }}
                onRetryMessage={failed => {
                  void submitPrompt(failed.content, [], [], 'off', failed.clientMessageId ?? failed.id, undefined, failed.private);
                }}
                onOpenWorkspace={workspaceId => {
                  if (workspaceId === space?.id) { changeInspectorTab('files'); showFiles(); }
                }}
                onOpenFile={(workspaceId, path, revisionId, diff) => {
                  if (!filesContext || workspaceId !== space?.id) return;
                  const relevant = diff && revisionId ? [activeRun, ...runs].find(run => run?.operations.some(op => op.change?.revisionId === revisionId)) : undefined;
                  setFileTarget({context:filesContext, file:{path, run:relevant?.id, revision:relevant ? revisionId : undefined}});
                  showFiles();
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
                  onTree={entries => setTree({ context: treeContext, entries })}
                />}
                {view === 'project' && currentProject && (currentProject.archivedAt ? <p className="muted">Проєкт архівовано.</p> : <button className="button button--primary" type="button" onClick={() => createProjectChat(currentProject.id)}>Новий чат у проєкті</button>)}
                {view === 'settings' && <button className="button" type="button" onClick={() => go('spaces')}>Розширені файлові доступи</button>}
                {view === 'tasks' && state && <Tasks state={state} run={run} openChat={item => void openChat(item)} />}
                {view === 'skills' && state && <SkillsPage skills={state.skills ?? []} proposals={state.skillProposals ?? []} workspaces={state.workspaces ?? []} run={run} onStateChange={async () => { const latest = await api.state(); setState(latest); }} />}
                {view === 'memory' && state && <MemoryPage projects={state.projects} run={run} workspace="" profile={state.profile} />}
                {view === 'autonomy' && state && <Autonomy state={state} modify={values => void modify(values)} />}
                {view === 'settings' && settings && <Preferences profile={state!.profile}
                  settings={settings}
                  health={health}
                  modify={values => void modify(values)}
                  onRefreshHardware={api.refreshHardware ? () => void run(async () => { await api.refreshHardware!(); setHealth(await api.metrics()); }) : undefined}
                  onRefreshModels={api.modelInventory ? () => void run(async () => { await api.modelInventory!(true); setHealth(await api.metrics()); }) : undefined}
                  onCalibrateModel={api.calibrateModel ? (modelName, mode) => void run(async () => { await api.calibrateModel!({ model: modelName, mode }); setHealth(await api.metrics()); }) : undefined}
                  onCancelCalibration={api.cancelCalibration ? () => void run(async () => { await api.cancelCalibration!(); setHealth(await api.metrics()); }) : undefined}
                  onResetDeveloper={api.resetDeveloperSettings ? () => void run(async () => { setState(await api.resetDeveloperSettings!()); }) : undefined}
                />}
                {view === 'experiment' && state && <Experiment state={state} run={run} changed={value => { setState(value); setSpace(''); setDrafts({}); buffersByContext.current.clear(); fresh(true); setView('experiment'); }} />}
                {view === 'log' && <Timeline items={state?.audit ?? []} />}
              </div>}
            </main>

            <aside
              className="c2-right inspector"
              aria-label="Права робоча область"
              data-testid="right-workspace"
              aria-hidden={!inspectorOpen && !displayBrowserInRight}
              style={{ width: resolvedRightWidth, flexDirection: 'row' }}
            >
              {(inspectorOpen || displayBrowserInRight) && (
                <Splitter
                  orientation="vertical"
                  invertDelta
                  value={parseInt(resolvedRightWidth, 10) || 310}
                  min={240}
                  max={maxRightAllowed}
                  ariaLabel="Змінити ширину правої панелі"
                  onChange={handleRightSplitterChange}
                  onDragStateChange={handleRightSplitterDrag}
                  onReset={() => void saveRightWidth(310)}
                />
              )}
              <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {displayBrowserInRight && currentChat ? (
                  <div className="c2-browser inspector__browser-shell">
                    <div className="c2-right__header inspector__browser-bar">
                      <strong>Браузер чату</strong>
                      <button
                        type="button"
                        className="c2-btn c2-btn--ghost c2-btn--sm inspector__switch"
                        onClick={() => {
                          setRightPaneMode('inspector');
                          if (settings && !settings.right) void modify({ right: settings.rightPreferredWidth || 310 });
                        }}
                      >
                        Інспектор
                      </button>
                    </div>
                    <BrowserView
                      key={currentChat.id}
                      chat={currentChat.id}
                      run={run}
                      capture={nextCapture => updateDraft(currentChat.id, draft => ({ ...draft, capture: nextCapture }))}
                      expanded={browserExpanded}
                      onExpand={() => setBrowserExpanded(!browserExpanded)}
                      activity={browserActivity}
                    />
                  </div>
                ) : null}
                <WorkspaceInspector
                  tab={inspectorTab}
                  hidden={!inspectorOpen}
                  onChangeTab={changeInspectorTab}
                  space={space}
                  project={currentProject}
                  workspaces={state?.workspaces ?? []}
                  tree={tree}
                  pending={pending}
                  busy={Boolean(state?.busy)}
                  health={health}
                  settings={settings}
                  chat={currentChat}
                  activeRun={activeRun}
                  plans={plans}
                  tasks={currentChat ? state?.tasks.filter(task => task.sourceChatId === currentChat.id || (currentProject && task.projectId === currentProject.id)) ?? [] : []}
                  audit={currentChat ? state?.audit.filter(item => item.chat === currentChat.id) ?? [] : []}
                  nextCycle={state?.next ?? null}
                  activeModel={displayModel}
                  tools={filesContext && fileBuffers && profile && currentChat && space ? <WorkspaceFiles key={filesContext} location={{profile, chat:currentChat.id, id:space.id}} mode={inspectorTab}
                    shown={inspectorOpen} setMode={changeInspectorTab} buffers={fileBuffers} theme={settings?.theme ?? 'dark'} persistent={!currentChat.temporary}
                    rightWidth={numericRightWidth}
                    target={fileTarget?.context === filesContext ? fileTarget.file : undefined} tree={tree} refreshTree={() => void refreshTree()}
                    runs={activeRun ? [...runs.filter(item => item.id !== activeRun.id), activeRun] : runs}
                    onGitStatusChange={info => setGitRepoState(info)}
                    onCursorChange={pos => setEditorCursor(pos)}
                    terminal={path => { if (chatContext) {setTerminalPanels(previous => ({...previous, [chatContext]:true})); setTerminalStart({key:chatContext,sequence:++terminalSequence.current,path});} }} insert={insertContext} /> : undefined}
                  canSwitchBrowser={Boolean(showBrowser)}
                  onSwitchToBrowser={() => setRightPaneMode('browser')}
                  onOpenFolder={workspaceId => {
                    if (space?.id === workspaceId) changeInspectorTab('files');
                  }}
                  onSelectProjectFolder={workspaceId => void run(() => bindChatFolder(workspaceId))}
                  onRefreshTree={() => void refreshTree()}
                  onOpenEntry={entry => { setTarget({ ...entry }); go('spaces'); }}
                  onPickFolder={() => void pickChatFolder()}
                />
              </div>
            </aside>
          </div>

          {view === 'chat' && chatContext && currentChat && !currentChat.archived && !currentChat.deleting && profile && terminalPanels[chatContext] && (
            <TerminalPanel
              key={chatContext}
              profile={profile}
              chat={currentChat.id}
              persistent={!currentChat.temporary}
              theme={settings?.theme ?? 'dark'}
              createRequest={terminalStart?.key === chatContext ? terminalStart.sequence : 0}
              initialPath={terminalStart?.key === chatContext ? terminalStart.path : undefined}
              onDragStateChange={setTerminalDrag}
              onInsert={text => insertContext('Виділений вивід термінала (дані):\n' + text)}
            />
          )}
        </div>
      </div>

      <StatusBar
        online={health?.online ?? false}
        workspaceName={space?.name}
        running={Boolean(pending || activeRun?.status === 'running' || state?.busy)}
        adaptiveMode={settings?.adaptiveMode}
        activeModel={displayModel}
        gitRepo={gitRepoState.isRepo}
        gitDirtyCount={gitRepoState.dirtyCount}
        editorVisible={Boolean(inspectorOpen && inspectorTab === 'editor' && activeEditorPath)}
        editorCursor={editorCursor}
        health={health}
      />
    </div>

    {projectSettings && <dialog className="chat-dialog project-settings" ref={projectDialog} aria-label="Налаштування проєкту" onCancel={() => setProjectSettingsId('')}>
      <div className="project-settings__header"><strong>Налаштування проєкту</strong><IconButton label="Закрити налаштування проєкту" onClick={() => setProjectSettingsId('')}><X size={16} /></IconButton></div>
      <ProjectView key={projectSettings.id}
          project={projectSettings}
          workspaces={state?.workspaces ?? []}
          skills={state?.skills ?? []}
          models={health?.models}
          inventory={health?.inventory}
          run={run}
          onUpdate={async patch => {
            if (!api.updateProject) return;
            setState(await api.updateProject(patch));
          }}
          onAttachWorkspace={async (projectId, workspaceId) => {
            if (!api.projectWorkspace) return;
            setState(await api.projectWorkspace({ projectId, workspaceId, action: 'attach' }));
          }}
          onDetachWorkspace={async (projectId, workspaceId) => {
            if (!api.projectWorkspace) return;
            setState(await api.projectWorkspace({ projectId, workspaceId, action: 'detach' }));
          }}
          onAttachFolder={async input => {
            if (!api.projectWorkspace) return;
            setState(await api.projectWorkspace({ ...input, action: 'attach-folder' }));
          }}
          onAddResource={async (projectId, path) => {
            if (!api.projectResource) return;
            setState(await api.projectResource({ projectId, action: 'add', path }));
          }}
          onRemoveResource={async (projectId, resourceId) => {
            if (!api.projectResource) return;
            setState(await api.projectResource({ projectId, action: 'remove', resourceId }));
          }}
          onDeleteProject={proj => {setProjectSettingsId(''); setDeleteProjectRequest(proj);}}
        />
    </dialog>}
    <div id="continuum-overlay-root" />
  </div>;
}
