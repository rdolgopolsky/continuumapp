import { z } from 'zod';

export const modelName = z.string().trim().regex(/^[a-zA-Z0-9_.-]+(?::[a-zA-Z0-9_.-]+)?$/).refine(name => !name.endsWith('-cloud'));
export const settingsSchema = z.object({
  model: modelName.default('qwen3.5:9b'),
  embeddingModel: modelName.default('embeddinggemma'),
  context: z.number().int().min(2048).max(65536).default(8192),
  tokens: z.number().int().min(16).max(8192).default(1536),
  temperature: z.number().min(0).max(2).default(0.65),
  keepAlive: z.number().int().min(0).max(1800).default(60),
  thinking: z.boolean().default(false),
  theme: z.enum(['dark', 'light']).default('dark'),
  autonomous: z.boolean().default(false),
  interval: z.number().int().min(1).max(60).default(10),
  backgroundTokens: z.number().int().min(64).max(2048).default(512),
  dailyLimit: z.number().int().min(1).max(25).default(5),
  notifications: z.boolean().default(true),
  quietStart: z.number().int().min(0).max(23).default(23),
  quietEnd: z.number().int().min(0).max(23).default(8),
  gameMode: z.boolean().default(false),
  tray: z.boolean().default(true),
  autoStart: z.boolean().default(false),
  maxIterations: z.number().int().min(1).max(50).default(16),
  maxTaskSeconds: z.number().int().min(30).max(3600).default(300),
  maxTaskTokens: z.number().int().min(512).max(524288).default(16384),
  maxToolCalls: z.number().int().min(4).max(300).default(60),
  maxStageRetries: z.number().int().min(0).max(5).default(2),
  left: z.number().int().min(0).max(380).default(235),
  right: z.number().int().min(0).max(520).default(290),
});

export const modes = ['chat', 'read', 'write', 'execute', 'full'] as const;
export const memoryKinds = ['Робоча', 'Епізодична', 'Семантична', 'Автобіографічна', 'Процедурна', 'Перспективна', 'Рефлексивна', 'Уподобання користувача', 'Уподобання агента', 'Проєктна'] as const;
export const workspacePermissionsSchema = z.object({
  read: z.boolean().default(false),
  search: z.boolean().default(false),
  create: z.boolean().default(false),
  edit: z.boolean().default(false),
  mkdir: z.boolean().default(false),
  move: z.boolean().default(false),
  delete: z.boolean().default(false),
  terminal: z.boolean().default(false),
  git: z.boolean().default(false),
  install: z.boolean().default(false),
  devServer: z.boolean().default(false),
  testBuild: z.boolean().default(false),
  network: z.boolean().default(false),
});
export type WorkspacePermissions = z.infer<typeof workspacePermissionsSchema>;
export type WorkspacePermissionKey = keyof WorkspacePermissions;

export function permissionsForMode(mode: Mode, directory: boolean): WorkspacePermissions {
  if (mode === 'chat') {
    return { read: false, search: false, create: false, edit: false, mkdir: false, move: false, delete: false, terminal: false, git: false, install: false, devServer: false, testBuild: false, network: false };
  }
  if (mode === 'read') {
    return { read: true, search: true, create: false, edit: false, mkdir: false, move: false, delete: false, terminal: false, git: false, install: false, devServer: false, testBuild: false, network: false };
  }
  if (mode === 'write') {
    return { read: true, search: true, create: true, edit: true, mkdir: directory, move: false, delete: false, terminal: false, git: false, install: false, devServer: false, testBuild: false, network: false };
  }
  if (mode === 'execute') {
    return { read: true, search: true, create: true, edit: true, mkdir: directory, move: false, delete: false, terminal: directory, git: directory, install: false, devServer: directory, testBuild: directory, network: false };
  }
  return { read: true, search: true, create: true, edit: true, mkdir: directory, move: directory, delete: directory, terminal: false, git: false, install: false, devServer: false, testBuild: false, network: false };
}

export function fullWorkspacePermissions(directory = true): WorkspacePermissions {
  return {
    read: true,
    search: true,
    create: true,
    edit: true,
    mkdir: directory,
    move: directory,
    delete: directory,
    terminal: directory,
    git: directory,
    install: directory,
    devServer: directory,
    testBuild: directory,
    network: false,
  };
}
export const taskGrantSchema = z.strictObject({
  action: z.enum(['RESEARCH', 'CONTINUE_TASK']),
  workspace: z.string().uuid(),
  scope: z.enum(['files', 'folder']).default('files'),
  files: z.array(z.string().trim().max(500)).max(6).default([]),
}).superRefine((value, ctx) => {
  if (value.scope === 'files' && value.files.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'Вкажіть хоча б один файл.', path: ['files'] });
  }
  if (value.scope === 'folder' && value.files.length > 0) {
    ctx.addIssue({ code: 'custom', message: 'Для повного доступу до папки перелік файлів має бути порожнім.', path: ['files'] });
  }
});
export const decisionSchema = z.object({
  action: z.enum(['WAIT', 'REFLECT', 'RESEARCH', 'REVIEW_MEMORY', 'CREATE_PROPOSAL', 'REQUEST_USER_INPUT', 'SEND_MESSAGE', 'CONTINUE_TASK']),
  reason: z.string().max(1000),
  text: z.string().max(2500).optional().default(''),
  taskId: z.string().max(120).optional(),
  chatId: z.string().max(120).optional(),
  workspaceId: z.string().max(120).optional(),
  nextMinutes: z.number().int().min(1).max(60).optional(),
});

export type Settings = z.infer<typeof settingsSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type Mode = typeof modes[number];
export type MemoryKind = typeof memoryKinds[number];

export interface Chat { id: string; title: string; created: number; autonomous: number; unread: number; workspace: string; autonomousAt?: number; preview?: string }
export interface Message { id: string; chat: string; role: 'user' | 'assistant'; content: string; created: number; images?: string[]; autonomous?: boolean; clientMessageId?: string; runId?: string; status?: 'sending' | 'sent' | 'failed'; error?: string }
export interface Workspace { id: string; root: string; name: string; mode: Mode; directory: number; background: number; permissions?: WorkspacePermissions }
export interface Entry { path: string; name: string; directory: boolean }
export interface Revision { id: string; path: string; created: number; before: string | null; after: string | null }
export type TaskGrant = z.output<typeof taskGrantSchema>;
export interface Task { id: string; title: string; status: 'open' | 'done'; created: number; grant?: TaskGrant; result?: {text:string;files:string[];finished:number;chat?:string} }
export interface Memory { id: string; kind: MemoryKind; text: string; source: string; link: string; workspace: string; created: number; used: number; importance: number; confidence: number; tags: string; related: string; changes: string }
export interface Audit { id: number; kind: string; body: string; created: number }
export interface CycleReport { id: number; created: number; trigger: string; contextChars: number; promptTokens: number; memoriesLoaded: number; conversationsLoaded: number; openTasksLoaded: number; action: Decision['action'] | 'DEFERRED'; reason: string; outcome: string; blockedReason: string | null; nextActivation: number | null; tokens: number }
export interface Profile { id: string; name: string; created: number }
export interface Model { name: string; digest: string; capabilities?: string[] }
export interface Metrics { cpu: number | null; ram: number; ramTotal: number; vram: number | null; running: string[]; models: Model[]; online: boolean }
export type OperationStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'awaiting_approval';
export type FileChangeKind = 'create' | 'edit' | 'delete' | 'rename';
export interface FileChange { path: string; kind: FileChangeKind; added: number; removed: number; revisionId?: string; previousPath?: string }
export interface AgentOperation {
  operationId: string;
  taskId: string;
  messageId: string;
  correlationId: string;
  tool: string;
  label: string;
  target?: string;
  status: OperationStatus;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  result?: string;
  error?: string;
  change?: FileChange;
}
export interface AgentRun {
  id: string;
  taskId: string;
  chatId: string;
  messageId: string;
  correlationId: string;
  workspaceId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt: number;
  finishedAt?: number;
  operations: AgentOperation[];
  changes: FileChange[];
  iterations: number;
  tokens: number;
  error?: string;
}
export interface ManagedProcess {
  id: string;
  workspaceId: string;
  executable: string;
  args: string[];
  cwd: string;
  pid: number | null;
  status: 'running' | 'stopped' | 'failed';
  startedAt: number;
  stoppedAt?: number;
  port: number | null;
  url: string | null;
  logs: string;
  exitCode: number | null;
}
export interface ActivityEvent {
  chat: string;
  run: AgentRun;
  operation?: AgentOperation;
}
export type PlanStatus = 'planning' | 'running' | 'paused' | 'verifying' | 'completed' | 'failed' | 'cancelled';
export type PlanStageStatus = 'pending' | 'running' | 'verifying' | 'completed' | 'failed' | 'blocked' | 'skipped';
export interface PlanStage {
  id: string;
  index: number;
  title: string;
  objective: string;
  dependsOn: string[];
  acceptanceCriteria: string[];
  verificationHint?: string;
  status: PlanStageStatus;
  attempts: number;
  maxAttempts: number;
  startedAt?: number;
  finishedAt?: number;
  resultSummary?: string;
  verificationResult?: string;
  verified: boolean;
  modifiedFiles: string[];
  errors: string[];
  decisions: string[];
}
export interface PlanCheckpoint {
  id: string;
  createdAt: number;
  stageId: string;
  reason: 'context_budget' | 'stage_complete' | 'pause' | 'recovery' | 'manual';
  summary: string;
  completedStageIds: string[];
  modifiedFiles: Array<{ path: string; hash: string | null }>;
  decisions: string[];
  openIssues: string[];
  nextAction: string;
  promptTokensAtCheckpoint: number;
  totalTokensAtCheckpoint: number;
}
export interface PlanFinalVerification {
  passed: boolean;
  summary: string;
  checkedAt: number;
  missingRequirements: string[];
}
export interface ExecutionPlan {
  id: string;
  chatId: string;
  messageId: string;
  runId: string;
  workspaceId: string;
  originalPrompt: string;
  requirements: string[];
  acceptanceCriteria: string[];
  status: PlanStatus;
  currentStageId?: string;
  stages: PlanStage[];
  checkpoints: PlanCheckpoint[];
  decisions: string[];
  modifiedFiles: string[];
  irreversibleActions: Array<{ tool: string; target: string; at: number; stageId: string }>;
  finalVerification?: PlanFinalVerification;
  metrics: {
    startedAt: number;
    finishedAt?: number;
    elapsedMs: number;
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
    modelCalls: number;
    toolCalls: number;
    compactions: number;
    retries: number;
    lastContextWindow: number;
    lastPromptTokens: number;
  };
  budgets: {
    maxTaskSeconds: number;
    maxTaskTokens: number;
    maxToolCalls: number;
    maxStageRetries: number;
    maxModelCalls: number;
  };
  error?: string;
  updatedAt: number;
}
export interface PlanEvent {
  chat: string;
  plan: ExecutionPlan;
}
export interface State { settings: Settings; chats: Chat[]; workspaces: Workspace[]; tasks: Task[]; processes: ManagedProcess[]; audit: Audit[]; autonomyLog: CycleReport[]; identity: Audit[]; profile: string; profiles: Profile[]; next: number | null; busy: boolean; analytics: {cycles:number; messages:number; proposals:number; errors:number; memories:number; tokens:number; tokensPerSecond:number|null; started:number} }
export interface StreamEvent { chat: string; content?: string; thinking?: string; done?: boolean; error?: string; message?: Message; runId?: string }
export type TerminalAction = 'git-status' | 'git-diff' | 'git-log' | 'npm-build' | 'npm-test' | 'npm-dev' | 'node-check';
export interface Approval { id: string; workspace: string; label: string }
export interface BrowserReport { url: string; title: string; text: string; dom: string; accessibility: string; console: string[]; network: string[]; screenshot?: string }
export interface Continuum {
  state(): Promise<State>;
  createDesktopShortcut?():Promise<string>;
  settings(value: Settings): Promise<State>;
  newChat(workspace?: string): Promise<Chat>;
  chatWorkspace(input: {chat: string; workspace: string}): Promise<State>;
  messages(chat: string): Promise<Message[]>;
  runs(chat: string): Promise<AgentRun[]>;
  plans(chat: string): Promise<ExecutionPlan[]>;
  pausePlan(planId: string): Promise<ExecutionPlan>;
  resumePlan(planId: string): Promise<void>;
  cancelPlan(planId: string): Promise<ExecutionPlan>;
  send(input: {chat: string; text: string; attachments: string[]; browserImage?: boolean; browserPage?: boolean; clientMessageId?: string; forcePlan?: boolean}): Promise<void>;
  retry(chat: string): Promise<void>;
  stop(): Promise<void>;
  emergency(): Promise<void>;
  pick(kind: 'folder' | 'files'): Promise<Workspace[]>;
  attachmentPath(file: File): string;
  workspace(input: {id: string; mode: Mode; background: boolean; permissions?: WorkspacePermissions}): Promise<State>;
  tree(input: {id: string; path: string}): Promise<Entry[]>;
  file(input: {id: string; path: string}): Promise<string>;
  search(input: {id: string; query: string}): Promise<Entry[]>;
  save(input: {id: string; path: string; text: string}): Promise<Revision>;
  mkdir(input: {id: string; path: string}): Promise<void>;
  revisions(input: {id: string; path: string}): Promise<Revision[]>;
  deletedFiles(id: string): Promise<Revision[]>;
  restore(input: {id: string; revision: string}): Promise<void>;
  memory(query: string): Promise<Memory[]>;
  addMemory(input: {kind: MemoryKind; text: string; workspace: string}): Promise<void>;
  deleteMemory(id: string): Promise<void>;
  addTask(title: string): Promise<void>;
  taskStatus(input: {id: string; status: Task['status']}): Promise<void>;
  taskGrant(input:{id:string;grant:TaskGrant|null}):Promise<void>;
  profile(input: {id?: string; name?: string}): Promise<State>;
  metrics(): Promise<Metrics>;
  processes(): Promise<ManagedProcess[]>;
  stopProcess(id: string): Promise<void>;
  export(input: {type: 'memory' | 'experiment'; format: 'json' | 'csv'}): Promise<boolean>;
  terminal(input: {id: string; action: TerminalAction; path?: string}): Promise<string>;
  browser(input: {action: string; value?: string; second?: string}): Promise<BrowserReport>;
  onStream(listener: (event: StreamEvent) => void): () => void;
  onState(listener: (state: State) => void): () => void;
  onActivity(listener: (event: ActivityEvent) => void): () => void;
  onPlan(listener: (event: PlanEvent) => void): () => void;
  onApproval(listener: (approval: Approval) => void): () => void;
}


