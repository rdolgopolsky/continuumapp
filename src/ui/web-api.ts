import type { ActivityEvent, Continuum, PlanEvent, State, StreamEvent, Workspace } from '../contracts';

async function post<T>(method:string,input?:unknown):Promise<T> {
  const response = await fetch('/api/'+method,{method:'POST',headers:{'Content-Type':'application/json','X-Continuum-Request':'1'},body:JSON.stringify(input ?? null)});
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw new Error(parsed?.error ?? 'Відкрийте одноразове посилання запуску Continuum.');
  return parsed as T;
}

async function download(method: string, input: unknown) {
  const { filename, content } = await post<{ filename: string; content: string }>(method, input);
  const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

async function copyWebText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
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
    desktop:false,
    state:() => post('state'),
    copyText:text => copyWebText(text),
    settings:value => post('settings',value),
    newChat:(workspace, projectId) => post('new-chat',{ workspace: workspace ?? '', projectId: projectId ?? null }),
    newTemporaryChat: (workspace, projectId) => post('new-temporary-chat', { workspace: workspace ?? '', projectId: projectId ?? null }),
    projects: () => post('projects'),
    inspectProjectFolder: path => post('inspect-project-folder', path),
    async pickProjectFolder() {
      const value = window.prompt('Абсолютний шлях до локальної папки проєкту (веббраузер не може відкрити шлях диска напряму)');
      return value?.trim() ? post('inspect-project-folder', value.trim()) : null;
    },
    createProject: input => post('create-project', input),
    updateProject: input => post('update-project', input),
    deleteProject: input => post('delete-project', input),
    projectWorkspace: input => post('project-workspace', input),
    projectResource: input => post('project-resource', input),
    moveChat: input => post('move-chat', input),
    chatPermissions: input => post('chat-permissions', input),
    async pickAttachments() {
      const value = window.prompt('Абсолютні шляхи файлів вкладень (через кому або новий рядок)');
      const paths = value ? value.split(/[\r\n,]+/u).map(item => item.trim()).filter(Boolean) : [];
      return paths.length ? post('pick-attachment-paths', { paths }) : [];
    },
    legacyWorkspaceAudit: () => post('legacy-workspace-audit'),
    migrateLegacyWorkspaces: input => post('migrate-legacy-workspaces', input),
    updateChat: input => post('update-chat', input),
    previewChatDeletion: chat => post('preview-chat-deletion', chat),
    deleteChat: input => post('delete-chat', input),
    convertChat: input => post('convert-chat', input),
    exportChat: input => download('export-chat', input),
    chatWorkspace:input => post('chat-workspace',input),
    chatModel: input => post('chat-model', input),
    hardware: () => post('hardware'),
    refreshHardware: () => post('refresh-hardware'),
    modelInventory: refresh => post('model-inventory', refresh),
    calibrateModel: input => post('calibrate-model', input),
    cancelCalibration: () => post('cancel-calibration'),
    resetDeveloperSettings: () => post('reset-developer-settings'),
    messages:id => post('messages',id),
    runs:id => post('runs',id),
    plans:id => post('plans',id),
    pausePlan:id => post('pause-plan',id),
    updatePlanBudget: (planId,maxTaskTokens) => post('update-plan-budget',{planId,maxTaskTokens}),
    resumePlan:id => post('resume-plan',id),
    cancelPlan:id => post('cancel-plan',id),
    send:input => post('send',input),
    retry:id => post('retry',id),
    continueMessage: input => post('continue-message', input),
    stop:() => post('stop'),
    emergency:() => post('emergency'),
    async pick(kind) {
      const value = window.prompt(kind === 'folder' ? 'Абсолютний шлях до папки' : 'Абсолютний шлях до файлу');
      return value?.trim() ? post<Workspace[]>('pick-path',{kind,paths:[value.trim()]}) : [];
    },
    attachmentPath:() => '',
    workspace:input => post('workspace',input),
    tree:input => post('tree',input),
    chatTree:input => post('chat-tree',input),
    chatFile:input => post('chat-file',input),
    saveChatFile:input => post('save-chat-file',input),
    trackChatFileDraft:input => post('track-chat-file-draft',input),
    chatFilePermission:input => post('chat-file-permission',input),
    chatSearch:input => post('chat-search',input),
    chatWatch:input => post('chat-watch',input),
    chatFileAction:input => post('chat-file-action',input),
    agentFileReview:input => post('agent-file-review',input),
    gitChanges:input => post('git-changes',input),
    gitFileReview:input => post('git-file-review',input),
    file:input => post('file',input),
    search:input => post('search',input),
    save:input => post('save',input),
    mkdir:input => post('mkdir',input),
    revisions:input => post('revisions',input),
    deletedFiles:id => post('deleted-files',id),
    restore:input => post('restore',input),
    memory:query => post('memory',query),
    addMemory:input => post('add-memory',input),
    resolveMemory: input => post('resolve-memory', input),
    deleteMemory:id => post('delete-memory',id),
    addTask:title => post('add-task',title),
    taskStatus:input => post('task-status',input),
    taskGrant:input => post('task-grant',input),
    profile:input => post('profile',input),
    metrics:() => post('metrics'),
    processes:() => post('processes'),
    stopProcess:id => post('stop-process',id),
    export: input => download('export', input),
    terminal:() => Promise.reject(new Error('Підтвердження термінальних команд доступне у десктопному застосунку.')),
    browser:input => post('browser',input),
    skills:() => post('skills'),
    skillDetail:id => post('skill-detail',id),
    skillResource:input => post('skill-resource',input),
    skillCreate:input => post('skill-create',input),
    skillSave:input => post('skill-save',input),
    skillDelete:id => post('skill-delete',id),
    skillSettings:input => post('skill-settings',input),
    skillRevisions:id => post('skill-revisions',id),
    skillRestore:input => post('skill-restore',input),
    skillDiscoverLocal:customDirs => post('skill-discover-local',customDirs),
    skillImportFolder:input => post('skill-import-folder',input),
    skillImportZip:input => post('skill-import-zip',input),
    async skillExportZip(id) {
      const data = await post<{filename:string;base64:string}>('skill-export-zip',id);
      const bin = atob(data.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = data.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
      return true;
    },
    chatSkills:input => post('chat-skills',input),
    skillProposals:() => post('skill-proposals'),
    skillProposalDecide:input => post('skill-proposal-decide',input),
    onStream:listener => subscribe<StreamEvent>('stream-event',listener),
    onState:listener => subscribe<State>('state-event',listener),
    onActivity:listener => subscribe<ActivityEvent>('activity-event',listener),
    onPlan:listener => subscribe<PlanEvent>('plan-event',listener),
    onApproval:() => () => undefined,
    onOpenChat:() => () => undefined,
  };
}

