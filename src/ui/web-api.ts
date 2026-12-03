import type { ActivityEvent, Continuum, PlanEvent, State, StreamEvent, Workspace } from '../contracts';

async function post<T>(method:string,input?:unknown):Promise<T> {
  const response = await fetch('/api/'+method,{method:'POST',headers:{'Content-Type':'application/json','X-Continuum-Request':'1'},body:JSON.stringify(input ?? null)});
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw new Error(parsed?.error ?? 'Відкрийте одноразове посилання запуску Continuum.');
  return parsed as T;
}

export async function connectWeb():Promise<Continuum> {
  const key = location.hash.slice(1);
  history.replaceState(null,'',location.pathname);
  await post('session',key);
  let source:EventSource|undefined;
  let openedOnce = false;
  const stateListeners = new Set<(value:State)=>void>();
  function ensureSource() {
    if (source) return source;
    source = new EventSource('/api/events');
    source.addEventListener('open',() => {
      if (openedOnce) void post<State>('state').then(latest => stateListeners.forEach(fn => fn(latest))).catch(() => undefined);
      openedOnce = true;
    });
    return source;
  }
  function subscribe<T>(event:string,listener:(value:T)=>void) {
    const target = ensureSource();
    if (event === 'state-event') stateListeners.add(listener as unknown as (value:State)=>void);
    const handle = (message:MessageEvent<string>) => listener(JSON.parse(message.data) as T);
    target.addEventListener(event,handle);
    return () => {
      target.removeEventListener(event,handle);
      if (event === 'state-event') stateListeners.delete(listener as unknown as (value:State)=>void);
    };
  }
  return {
    state:() => post('state'),
    settings:value => post('settings',value),
    newChat:workspace => post('new-chat',workspace),
    chatWorkspace:input => post('chat-workspace',input),
    messages:id => post('messages',id),
    runs:id => post('runs',id),
    plans:id => post('plans',id),
    pausePlan:id => post('pause-plan',id),
    resumePlan:id => post('resume-plan',id),
    cancelPlan:id => post('cancel-plan',id),
    send:input => post('send',input),
    retry:id => post('retry',id),
    stop:() => post('stop'),
    emergency:() => post('emergency'),
    async pick(kind) {
      const value = window.prompt(kind === 'folder' ? 'Абсолютний шлях до папки' : 'Абсолютний шлях до файлу');
      return value?.trim() ? post<Workspace[]>('pick-path',{kind,paths:[value.trim()]}) : [];
    },
    attachmentPath:() => '',
    workspace:input => post('workspace',input),
    tree:input => post('tree',input),
    file:input => post('file',input),
    search:input => post('search',input),
    save:input => post('save',input),
    mkdir:input => post('mkdir',input),
    revisions:input => post('revisions',input),
    deletedFiles:id => post('deleted-files',id),
    restore:input => post('restore',input),
    memory:query => post('memory',query),
    addMemory:input => post('add-memory',input),
    deleteMemory:id => post('delete-memory',id),
    addTask:title => post('add-task',title),
    taskStatus:input => post('task-status',input),
    taskGrant:input => post('task-grant',input),
    profile:input => post('profile',input),
    metrics:() => post('metrics'),
    processes:() => post('processes'),
    stopProcess:id => post('stop-process',id),
    async export(input) {
      const data = await post<{filename:string;content:string}>('export',input);
      const url = URL.createObjectURL(new Blob([data.content],{type:'application/octet-stream'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = data.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
      return true;
    },
    terminal:() => Promise.reject(new Error('Підтвердження термінальних команд доступне у десктопному застосунку.')),
    browser:input => post('browser',input),
    onStream:listener => subscribe<StreamEvent>('stream-event',listener),
    onState:listener => subscribe<State>('state-event',listener),
    onActivity:listener => subscribe<ActivityEvent>('activity-event',listener),
    onPlan:listener => subscribe<PlanEvent>('plan-event',listener),
    onApproval:() => () => undefined,
  };
}

