import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ActivityEvent, Approval, Continuum, PlanEvent, State, StreamEvent } from './contracts';

function subscribe<T>(channel: string, listener: (value: T) => void) {
  const receiver = (_event: unknown, value: T) => listener(value);
  ipcRenderer.on(channel, receiver);
  return () => ipcRenderer.removeListener(channel, receiver);
}

const api: Continuum = {
  desktop: true,
  state: () => ipcRenderer.invoke('state'),
  copyText: text => ipcRenderer.invoke('copy-text', text),
  readClipboardImage: () => ipcRenderer.invoke('clipboard-image'),
  settings: value => ipcRenderer.invoke('settings', value),
  newChat: workspace => ipcRenderer.invoke('new-chat', workspace),
  newTemporaryChat: workspace => ipcRenderer.invoke('new-temporary-chat', workspace),
  updateChat: input => ipcRenderer.invoke('update-chat', input),
  previewChatDeletion: chat => ipcRenderer.invoke('preview-chat-deletion', chat),
  deleteChat: input => ipcRenderer.invoke('delete-chat', input),
  convertChat: input => ipcRenderer.invoke('convert-chat', input),
  exportChat: input => ipcRenderer.invoke('export-chat', input),
  chatWorkspace: input => ipcRenderer.invoke('chat-workspace', input),
  messages: chat => ipcRenderer.invoke('messages', chat),
  runs: chat => ipcRenderer.invoke('runs', chat),
  plans: chat => ipcRenderer.invoke('plans', chat),
  pausePlan: planId => ipcRenderer.invoke('pause-plan', planId),
  updatePlanBudget: (planId, maxTaskTokens) => ipcRenderer.invoke('update-plan-budget', { planId, maxTaskTokens }),
  resumePlan: planId => ipcRenderer.invoke('resume-plan', planId),
  cancelPlan: planId => ipcRenderer.invoke('cancel-plan', planId),
  send: input => ipcRenderer.invoke('send', input),
  retry: chat => ipcRenderer.invoke('retry', chat),
  stop: () => ipcRenderer.invoke('stop'),
  emergency: () => ipcRenderer.invoke('emergency'),
  pick: kind => ipcRenderer.invoke('pick', kind),
  attachmentPath: file => {
    const path = webUtils.getPathForFile(file);
    if (path) ipcRenderer.send('drag-authorize',path);
    return path;
  },
  workspace: input => ipcRenderer.invoke('workspace', input),
  tree: input => ipcRenderer.invoke('tree', input),
  file: input => ipcRenderer.invoke('file', input),
  search: input => ipcRenderer.invoke('search', input),
  save: input => ipcRenderer.invoke('save', input),
  mkdir: input => ipcRenderer.invoke('mkdir', input),
  revisions: input => ipcRenderer.invoke('revisions', input),
  deletedFiles: id => ipcRenderer.invoke('deleted-files', id),
  restore: input => ipcRenderer.invoke('restore', input),
  memory: query => ipcRenderer.invoke('memory', query),
  addMemory: input => ipcRenderer.invoke('add-memory', input),
  resolveMemory: input => ipcRenderer.invoke('resolve-memory', input),
  deleteMemory: id => ipcRenderer.invoke('delete-memory', id),
  addTask: title => ipcRenderer.invoke('add-task', title),
  taskStatus: input => ipcRenderer.invoke('task-status', input),
  taskGrant: input => ipcRenderer.invoke('task-grant', input),
  profile: input => ipcRenderer.invoke('profile', input),
  metrics: () => ipcRenderer.invoke('metrics'),
  processes: () => ipcRenderer.invoke('processes'),
  stopProcess: id => ipcRenderer.invoke('stop-process', id),
  export: input => ipcRenderer.invoke('export', input),
  terminal: input => ipcRenderer.invoke('terminal', input),
  browser: input => ipcRenderer.invoke('browser', input),
  skills: () => ipcRenderer.invoke('skills'),
  skillDetail: id => ipcRenderer.invoke('skill-detail', id),
  skillResource: input => ipcRenderer.invoke('skill-resource', input),
  skillCreate: input => ipcRenderer.invoke('skill-create', input),
  skillSave: input => ipcRenderer.invoke('skill-save', input),
  skillDelete: id => ipcRenderer.invoke('skill-delete', id),
  skillSettings: input => ipcRenderer.invoke('skill-settings', input),
  skillRevisions: id => ipcRenderer.invoke('skill-revisions', id),
  skillRestore: input => ipcRenderer.invoke('skill-restore', input),
  skillDiscoverLocal: customDirs => ipcRenderer.invoke('skill-discover-local', customDirs),
  skillImportFolder: input => ipcRenderer.invoke('skill-import-folder', input),
  skillImportZip: input => ipcRenderer.invoke('skill-import-zip', input),
  skillExportZip: id => ipcRenderer.invoke('skill-export-zip', id),
  chatSkills: input => ipcRenderer.invoke('chat-skills', input),
  skillProposals: () => ipcRenderer.invoke('skill-proposals'),
  skillProposalDecide: input => ipcRenderer.invoke('skill-proposal-decide', input),
  onStream: listener => subscribe<StreamEvent>('stream-event', listener),
  onState: listener => subscribe<State>('state-event', listener),
  onActivity: listener => subscribe<ActivityEvent>('activity-event', listener),
  onPlan: listener => subscribe<PlanEvent>('plan-event', listener),
  onApproval: listener => subscribe<Approval>('approval-event', listener),
  onOpenChat: listener => subscribe<string>('open-chat', listener),
};

contextBridge.exposeInMainWorld('continuum', api);

