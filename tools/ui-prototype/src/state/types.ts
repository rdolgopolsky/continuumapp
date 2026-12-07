export type ThemeMode = 'dark' | 'light';

export type PrimaryScreen =
  | 'chat'
  | 'inbox'
  | 'tasks'
  | 'memory'
  | 'skills'
  | 'autonomy'
  | 'experiment'
  | 'log'
  | 'settings'
  | 'gallery';

export type RightMode =
  | 'files'
  | 'editor'
  | 'changes'
  | 'browser'
  | 'activity'
  | 'resources';

export type ViewportPresetId =
  | 'auto'
  | '2560x1440'
  | '1920x1080'
  | '1600x900'
  | '1466x913'
  | '1366x768'
  | '1280x720'
  | '1024x768';

export type PermissionPreset = 'none' | 'read_only' | 'ask' | 'full' | 'custom';

export type PermissionKey =
  | 'read'
  | 'search'
  | 'create'
  | 'edit'
  | 'mkdir'
  | 'move'
  | 'delete'
  | 'terminal'
  | 'git'
  | 'install'
  | 'devServer'
  | 'tests'
  | 'network';

export type PermissionMap = Record<PermissionKey, boolean>;

export type MemoryPolicy = 'normal' | 'read-only' | 'write-only' | 'isolated';

export type MemoryScope = 'global_and_project' | 'project_only' | 'none';

export type ResourceMode = 'economy' | 'auto' | 'performance' | 'manual';

export type ResourceTelemetryState = 'normal' | 'elevated' | 'warning' | 'unavailable';

export type GitStatusCode = 'A' | 'M' | 'D' | 'R' | 'U';

export type ActiveScenarioId =
  | 'new-independent-chat'
  | 'project-chat'
  | 'long-history'
  | 'active-run'
  | 'execution-plan'
  | 'agent-error'
  | 'permission-request'
  | 'paused-task'
  | 'file-explorer'
  | 'multi-tab-editor'
  | 'dirty-editor'
  | 'file-conflict'
  | 'live-file-activity'
  | 'diff-viewer'
  | 'browser-workspace'
  | 'multi-terminal'
  | 'resource-warning'
  | 'ollama-offline'
  | 'large-project'
  | 'large-chat-list';

export interface DemoAttachment {
  id: string;
  name: string;
  kind: 'file' | 'image';
  sizeLabel: string;
}

export interface DemoProject {
  id: string;
  name: string;
  folderPath: string | null;
  instructions: string;
  defaultModel: string;
  description: string;
  memoryScope: MemoryScope;
  defaultMemoryPolicy: MemoryPolicy;
  defaultPermissionPreset: PermissionPreset;
  skillIds: string[];
  extraFolders: string[];
  references: string[];
  pinned: boolean;
  collapsed: boolean;
  archived: boolean;
}

export interface DemoChat {
  id: string;
  title: string;
  projectId: string | null;
  folderPath: string | null;
  temporary: boolean;
  pinned: boolean;
  archived: boolean;
  unread: boolean;
  running: boolean;
  modelId: string;
  permissionPreset: PermissionPreset;
  customPermissions: PermissionMap;
  memoryPolicy: MemoryPolicy;
  pinnedSkillIds: string[];
  updatedAtLabel: string;
}

export interface DemoOperation {
  id: string;
  label: string;
  target?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'waiting';
  durationLabel?: string;
  error?: string;
  paramsSummary?: string;
}

export interface DemoPlanStage {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'paused';
}

export interface DemoPlan {
  id: string;
  title: string;
  status: 'running' | 'paused' | 'completed' | 'failed';
  progressPercent: number;
  elapsedLabel: string;
  tokensUsed: number;
  tokensBudget: number;
  stages: DemoPlanStage[];
  pendingCriteria: string[];
}

export interface DemoApprovalRequest {
  id: string;
  tool: string;
  summary: string;
  commandOrPath: string;
  status: 'pending' | 'approved' | 'denied';
}

export interface DemoAgentRun {
  id: string;
  chatId: string;
  status: 'running' | 'completed' | 'failed' | 'paused' | 'waiting';
  summary: string;
  elapsedLabel: string;
  stopReason?: string;
  inferenceParams: {
    profile: string;
    numCtx: number;
    numPredict: number;
    temperature: number;
    thinking: string;
  };
  operations: DemoOperation[];
  plan?: DemoPlan;
  approval?: DemoApprovalRequest;
}

export interface DemoMessage {
  id: string;
  chatId: string;
  role: 'user' | 'agent';
  content: string;
  timestamp: string;
  attachments?: DemoAttachment[];
  run?: DemoAgentRun;
}

export interface DemoModel {
  id: string;
  shortName: string;
  fullTag: string;
  quantization: string;
  params: string;
  capabilities: ('Tools' | 'Vision' | 'Thinking')[];
  compatibility: 'Сумісна' | 'Обмежений VRAM' | 'Потрібен offload' | 'Несумісна';
  calibration: 'Відкалібровано' | 'Оцінка' | 'Не відкалібровано';
  selectable: boolean;
  warning?: string;
  fixtureNote: string;
}

export interface VfsAgentActivity {
  kind: 'reading' | 'editing' | 'creating' | 'checking';
  label: string;
  active: boolean;
}

export interface VfsNode {
  id: string;
  path: string;
  name: string;
  kind: 'folder' | 'file';
  content?: string;
  savedContent?: string;
  readOnly?: boolean;
  gitStatus?: GitStatusCode;
  agentActivity?: VfsAgentActivity;
  children?: VfsNode[];
}

export interface EditorTab {
  path: string;
  dirty: boolean;
  conflictDiskContent?: string;
  cursorLine: number;
  cursorCol: number;
  lastSavedLabel?: string;
}

export interface DiffItem {
  id: string;
  source: 'task' | 'git';
  path: string;
  status: GitStatusCode;
  added: number;
  removed: number;
  before: string;
  after: string;
}

export interface TerminalSession {
  id: string;
  title: string;
  cwd: string;
  status: 'ready' | 'running';
  lines: string[];
}

export interface BrowserTab {
  id: string;
  title: string;
  url: string;
  pageKey: 'arcade' | 'tokens' | 'docs';
  history: ('arcade' | 'tokens' | 'docs')[];
  historyIndex: number;
  allowedForAgent: boolean;
  viewportWidth: number;
}

export interface DemoInboxItem {
  id: string;
  group: 'Сьогодні' | 'Раніше';
  title: string;
  preview: string;
  source: string;
  timestamp: string;
  unread: boolean;
  chatId?: string;
}

export interface DemoTaskItem {
  id: string;
  title: string;
  project: string;
  status: 'active' | 'queued' | 'paused' | 'completed' | 'failed';
  progress: number;
  updatedAt: string;
  summary: string;
}

export interface DemoMemoryRecord {
  id: string;
  title: string;
  content: string;
  origin: 'Діалог' | 'Файловий аналіз' | 'Автономний цикл' | 'Ручний запис';
  scope: 'Глобальна' | 'Проєктна';
  projectName?: string;
  updatedAt: string;
  tags: string[];
}

export interface DemoSkillItem {
  id: string;
  slug: string;
  name: string;
  category: 'Архітектура' | 'Фронтенд' | 'Тестування' | 'Інструменти';
  description: string;
  enabled: boolean;
  trust: 'built-in' | 'verified';
  markdown: string;
}

export interface DemoAutonomyState {
  enabled: boolean;
  statusLabel: string;
  nextCycleLabel: string;
  quietHours: string;
  intervalMinutes: number;
  backgroundTasks: { id: string; title: string; status: string }[];
  policies: { id: string; title: string; allowed: boolean }[];
  recentDecisions: { id: string; time: string; decision: string; reason: string }[];
}

export interface DemoExperimentItem {
  id: string;
  title: string;
  status: 'Активний' | 'Спостереження' | 'Вимкнено';
  description: string;
  enabled: boolean;
  metricsSummary: string;
}

export interface DemoAuditLogItem {
  id: string;
  time: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  category: string;
  message: string;
  detail: string;
}

export type SettingsCategoryId =
  | 'general'
  | 'models'
  | 'memory'
  | 'autonomy'
  | 'workspace'
  | 'security'
  | 'developer';

export type SettingsSaveState =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'invalid'
  | 'restart_required'
  | 'error';

export type ThinkingMode = 'auto' | 'on' | 'off';

export type TaskBudgetMode = 'fixed' | 'adaptive' | 'unlimited';

export interface DemoSettings {
  language: string;
  tray: boolean;
  autoStart: boolean;
  browserAutoOpen: boolean;
  notifications: boolean;
  defaultTheme: ThemeMode;
  density: 'compact' | 'comfortable';
  defaultModel: string;
  embeddingModel: string;
  resourceMode: ResourceMode;
  allowCpuOffload: boolean;
  keepModelWarm: boolean;
  autoCalibrateNewModels: boolean;
  autonomous: boolean;
  gameMode: boolean;
  interval: number;
  quietStart: number;
  quietEnd: number;
  dailyLimit: number;
  backgroundTokens: number;
  backgroundMaxCallsPerCycle: number;
  editorAutoSave: boolean;
  terminalShell: string;
  developerMode: boolean;
  context: number;
  tokens: number;
  minContext: number;
  maxContext: number;
  maxOutputPerCall: number;
  temperature: number;
  minTemperature: number;
  maxTemperature: number;
  thinkingMode: ThinkingMode;
  thinking: boolean;
  taskBudgetMode: TaskBudgetMode;
  maxTaskTokens: number;
  taskInitialTokens: number;
  maxTaskSeconds: number;
  maxIterations: number;
  maxToolCalls: number;
  maxStageRetries: number;
  vramBudgetMb: number;
  keepAlive: number;
  backgroundMaxContext: number;
}

export interface LayoutState {
  sidebarOpen: boolean;
  sidebarWidth: number;
  rightOpen: boolean;
  rightWidth: number;
  rightExpanded: boolean;
  rightMode: RightMode;
  explorerSplitWidth: number;
  explorerBesideEditor: boolean;
  terminalOpen: boolean;
  terminalHeight: number;
  autoSaveOnBlur: boolean;
  followAgent: boolean;
  diffSource: 'task' | 'git';
  diffSideBySide: boolean;
}

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  message: string;
}

export interface PrototypeState {
  scenarioId: ActiveScenarioId;
  theme: ThemeMode;
  screen: PrimaryScreen;
  viewportPreset: ViewportPresetId;
  demoHudOpen: boolean;
  demoHudVisible: boolean;
  ollamaOnline: boolean;
  resourceTelemetryState: ResourceTelemetryState;
  layout: LayoutState;
  projects: DemoProject[];
  chats: DemoChat[];
  activeChatId: string;
  messages: DemoMessage[];
  composerText: string;
  composerAttachments: DemoAttachment[];
  models: DemoModel[];
  vfs: VfsNode[];
  expandedPaths: string[];
  selectedVfsPath: string | null;
  editorTabs: EditorTab[];
  activeEditorPath: string | null;
  diffs: DiffItem[];
  activeDiffId: string | null;
  terminals: TerminalSession[];
  activeTerminalId: string;
  browserTabs: BrowserTab[];
  activeBrowserTabId: string;
  inbox: DemoInboxItem[];
  tasks: DemoTaskItem[];
  memories: DemoMemoryRecord[];
  skills: DemoSkillItem[];
  autonomy: DemoAutonomyState;
  experiments: DemoExperimentItem[];
  auditLogs: DemoAuditLogItem[];
  settings: DemoSettings;
  projectDialogMode: { open: boolean; projectId: string | null };
  toasts: ToastItem[];
}
