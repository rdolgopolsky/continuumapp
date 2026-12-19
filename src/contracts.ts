import { z } from 'zod';

export const modelName = z.string().trim().regex(/^[a-zA-Z0-9_.-]+(?::[a-zA-Z0-9_.-]+)?$/).refine(name => !name.endsWith('-cloud'));
export const adaptiveModeSchema = z.enum(['economy', 'auto', 'performance', 'manual']);
export const thinkingModeSchema = z.enum(['auto', 'on', 'off']);
export const taskProfileKinds = [
  'chat',
  'file_analysis',
  'simple_code',
  'complex_diagnostics',
  'architecture_planning',
  'refactoring',
  'tool_execution',
  'final_verification',
  'autonomous_reflection',
  'memory_consolidation',
] as const;
export type TaskProfileKind = (typeof taskProfileKinds)[number];
export const taskProfileSchema = z.enum(taskProfileKinds);
export const taskBudgetLimits = { tokens: 2097152, seconds: 86400, iterations: 500, tools: 2000, retries: 10 } as const;
export const subtaskAdaptiveProposalSchema = z.object({
  profile: taskProfileSchema.optional(),
  contextWindow: z.number().int().min(2048).max(65536).optional(),
  maxOutputTokens: z.number().int().min(64).max(8192).optional(),
  temperature: z.number().min(0).max(2).optional(),
  thinking: z.boolean().optional(),
  toolCallBudget: z.number().int().min(1).max(taskBudgetLimits.tools).optional(),
  maxIterations: z.number().int().min(1).max(taskBudgetLimits.iterations).optional(),
  timeoutSeconds: z.number().int().min(10).max(taskBudgetLimits.seconds).optional(),
  recommendedSkills: z.array(z.string().trim().min(1).max(64)).max(10).optional(),
  memoryLimit: z.number().int().min(0).max(24).optional(),
  requiredFiles: z.array(z.string().trim().min(1).max(260)).max(24).optional(),
  reason: z.string().trim().max(400).optional(),
});
export type SubtaskAdaptiveProposal = z.output<typeof subtaskAdaptiveProposalSchema>;

export const planTokenLimitSchema = z.number().int().min(512).max(taskBudgetLimits.tokens);
export const taskBudgetModeSchema = z.enum(['fixed', 'adaptive', 'unlimited']);

export const metricSourceSchema = z.enum(['measured', 'estimated', 'unknown', 'unavailable']);
export type MetricSource = z.infer<typeof metricSourceSchema>;
export const compatibilityStatusSchema = z.enum([
  'recommended',
  'compatible',
  'tight',
  'cpu_offload',
  'not_recommended',
  'incompatible',
  'unknown',
]);
export type CompatibilityStatus = z.infer<typeof compatibilityStatusSchema>;
export const calibrationPresetNameSchema = z.enum(['compact', 'balanced', 'extended', 'performance']);
export type CalibrationPresetName = z.infer<typeof calibrationPresetNameSchema>;
export const calibrationStateSchema = z.enum([
  'uncalibrated',
  'estimated',
  'calibrating',
  'calibrated',
  'stale',
  'failed',
  'cancelled',
  'incompatible',
]);
export type CalibrationState = z.infer<typeof calibrationStateSchema>;

const cloudModelId = z.string().regex(/^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,99})?$/u);
export const settingsSchema = z.object({
  modelMode: z.enum(['local','hybrid','cloud']).default('local'),
  cloudProvider: z.enum(['openai','gemini']).default('openai'),
  cloudModel: cloudModelId.optional(),
  openaiModel: cloudModelId.optional(),
  geminiModel: cloudModelId.optional(),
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
  browserAutoOpen: z.boolean().default(false),
  maxIterations: z.number().int().min(1).max(taskBudgetLimits.iterations).default(16),
  maxTaskSeconds: z.number().int().min(30).max(taskBudgetLimits.seconds).default(300),
  cloudDailyCents:z.number().int().min(0).max(1000000).default(0),
  maxTaskTokens: planTokenLimitSchema.default(16384),
  taskBudgetMode: taskBudgetModeSchema.default('fixed'),
  taskInitialTokens: planTokenLimitSchema.default(16384),
  maxToolCalls: z.number().int().min(4).max(taskBudgetLimits.tools).default(60),
  maxStageRetries: z.number().int().min(0).max(taskBudgetLimits.retries).default(2),
  adaptiveMode: adaptiveModeSchema.default('auto'),
  minContext: z.number().int().min(2048).max(65536).default(4096),
  maxContext: z.number().int().min(2048).max(65536).default(16384),
  maxOutputPerCall: z.number().int().min(128).max(8192).default(2048),
  minTemperature: z.number().min(0).max(2).default(0.1),
  maxTemperature: z.number().min(0).max(2).default(0.75),
  thinkingMode: thinkingModeSchema.default('auto'),
  vramBudgetMb: z.number().int().min(1024).max(65536).default(14336),
  allowCpuOffload: z.boolean().default(false),
  keepModelWarm: z.boolean().default(true),
  autoCalibrateNewModels: z.boolean().default(false),
  developerMode: z.boolean().default(false),
  settingsSchemaVersion: z.number().int().min(1).optional(),
  backgroundMaxContext: z.number().int().min(2048).max(32768).default(8192),
  backgroundMaxCallsPerCycle: z.number().int().min(1).max(20).default(4),
  left: z.number().int().min(0).max(380).default(235),
  right: z.number().int().min(0).max(520).default(0),
  rightPreferredWidth: z.number().int().min(240).max(480).default(310),
  inspectorTab: z.enum(['files', 'activity', 'resources']).default('files'),
}).transform(({cloudModel,...settings})=>({
  ...settings,
  openaiModel:settings.openaiModel ?? (settings.cloudProvider==='openai' ? cloudModel : undefined) ?? '',
  geminiModel:settings.geminiModel ?? (settings.cloudProvider==='gemini' ? cloudModel : undefined) ?? '',
}));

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
  provider:z.enum(['openai','gemini']).optional(),
  model:cloudModelId.optional(),
  action: z.enum(['RESEARCH', 'CONTINUE_TASK']),
  workspace: z.string().uuid(),
  scope: z.enum(['files', 'folder']).default('files'),
  files: z.array(z.string().trim().max(500)).max(6).default([]),
}).superRefine((value, ctx) => {
  if(Boolean(value.provider)!==Boolean(value.model) || value.model==='') ctx.addIssue({code:'custom',message:'Потрібні провайдер і модель.'});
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
export const cloudContextSchema=z.strictObject({
  history:z.boolean(), memory:z.boolean(), agent:z.boolean(),
});
export const cloudGrantSchema=z.strictObject({
  profile:z.string().min(1).max(256),chat:z.string().uuid(),provider:z.enum(['openai','gemini']),
  model:cloudModelId,context:cloudContextSchema,
});
export type CloudGrant=z.infer<typeof cloudGrantSchema>;
export type CloudContext=z.infer<typeof cloudContextSchema>;
export type CloudProvider = Settings['cloudProvider'];
export type ChatProvider = CloudProvider | 'ollama' | 'auto';
export function chatAllowsCloud(chat?:Chat) {
  return !chat?.temporary && !chat?.privateHistory && !chat?.autonomous && (!chat?.browserOrigins?.length || Boolean(chat.projectId)) &&
    chat?.memoryPolicy !== 'isolated' && chat?.memoryPolicy !== 'read-only' && (!chat?.workspace || Boolean(chat.projectId));
}
export function chatTextProvider(settings:Settings,choice:ChatProvider='auto') {
  if (settings.modelMode==='local') return 'ollama';
  if (choice!=='auto') return choice;
  return settings.modelMode==='cloud' ? settings.cloudProvider : 'ollama';
}
export const providerModelKey = (provider:CloudProvider) => provider === 'openai' ? 'openaiModel' : 'geminiModel';
export type ProviderRequest = {profile:string;provider:CloudProvider} & (
  {action:'status'|'remove'|'check'} | {action:'save';key:string} | {action:'enable';enabled:boolean}
);
export type ProviderStatus = {
  source:'saved'|'environment'|'empty';
  enabled:boolean;
  models?:string[];
  error?:string;
};
export type Decision = z.infer<typeof decisionSchema>;
export type Mode = typeof modes[number];
export type MemoryKind = typeof memoryKinds[number];

export const skillScopes = ['global', 'workspace', 'chat', 'task'] as const;
export const skillActivationModes = ['auto', 'mandatory', 'disabled'] as const;
export const skillTrustLevels = ['builtin', 'verified', 'untrusted'] as const;
export const skillOrigins = ['builtin', 'local', 'folder', 'zip', 'codex', 'experience'] as const;
export type SkillScope = typeof skillScopes[number];
export type SkillActivationMode = typeof skillActivationModes[number];
export type SkillTrust = typeof skillTrustLevels[number];
export type SkillOrigin = typeof skillOrigins[number];

export interface SkillFrontmatter {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  metadata: Record<string, string>;
  allowedTools: string[];
}

export interface SkillResource {
  path: string;
  kind: 'reference' | 'script' | 'asset' | 'other';
  size: number;
}

export interface SkillCompatibilityReport {
  compatible: boolean;
  status: 'compatible' | 'partial' | 'incompatible';
  warnings: string[];
  errors: string[];
  requiredTools: string[];
  unsupportedTools: string[];
  agentQuirks: string[];
  securityFlags: string[];
}

export interface SkillUsageStats {
  activations: number;
  manualActivations: number;
  autoActivations: number;
  completedRuns: number;
  failedRuns: number;
  totalTokensLoaded: number;
  lastUsedAt?: string;
}

export interface SkillRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  origin: SkillOrigin;
  sourcePath?: string;
  scope: SkillScope;
  workspaceIds: string[];
  mode: SkillActivationMode;
  trust: SkillTrust;
  enabled: boolean;
  version: number;
  frontmatter: SkillFrontmatter;
  compatibility: SkillCompatibilityReport;
  resources: SkillResource[];
  usage: SkillUsageStats;
  createdAt: string;
  updatedAt: string;
}

export interface SkillDetail {
  skill: SkillRecord;
  markdown: string;
  body: string;
}

export interface SkillRevision {
  id: string;
  skillId: string;
  version: number;
  markdown: string;
  reason: string;
  createdAt: string;
}

export interface DiscoveredLocalSkill {
  slug: string;
  name: string;
  description: string;
  source: 'codex' | 'agents' | 'custom';
  directory: string;
  alreadyImported: boolean;
  compatibility: SkillCompatibilityReport;
}

export interface SkillExperienceSource {
  kind: 'run' | 'plan';
  id: string;
  summary: string;
  verifiedFiles: string[];
}

export interface SkillProposal {
  id: string;
  kind: 'create' | 'improve';
  targetSkillId?: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  rationale: string;
  verificationCriteria: string[];
  experienceSources: SkillExperienceSource[];
  markdown: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt?: string;
}

export interface ActivatedSkill {
  skillId: string;
  slug: string;
  name: string;
  reason: 'manual' | 'chat' | 'mandatory' | 'stage' | 'auto';
  score: number;
  estimatedTokens: number;
  resourcesLoaded: string[];
}

export interface BrowserInspectElement {
  selector: string;
  found: boolean;
  count: number;
  boundingBox: { x: number; y: number; width: number; height: number } | null;
  computedStyles: Record<string, string>;
  textSnippet: string;
}

export interface BrowserInspectReport {
  collapsedLayout?: boolean;
  screenshot?: string;
  url: string;
  viewport: { width: number; height: number };
  consoleErrors: string[];
  pageErrors: string[];
  horizontalOverflow: boolean;
  documentWidth: number;
  viewportWidth: number;
  elements: BrowserInspectElement[];
}

export const chatMemoryPolicies = ['normal', 'read-only', 'write-only', 'isolated'] as const;
export const chatRetentions = ['manual', 'hour', 'day', 'week', 'task-completed'] as const;
export const projectMemoryScopes = ['global_and_project', 'project_only', 'none'] as const;
export const chatPermissionPresets = ['none', 'read_only', 'ask', 'full', 'custom'] as const;
export type ChatMemoryPolicy = typeof chatMemoryPolicies[number];
export type ChatRetention = typeof chatRetentions[number];
export type ProjectMemoryScope = typeof projectMemoryScopes[number];
export type ChatPermissionPreset = typeof chatPermissionPresets[number];
export type ChatDeleteMode = 'keep' | 'forget' | 'select';
export type ChatConversion = 'history' | 'future' | 'consolidate';
export interface ProjectResource {
  id: string;
  name: string;
  path: string;
  size: number;
  ext: string;
  addedAt: number;
  kind: 'image' | 'text';
}
export interface Project {
  id: string;
  profileId: string;
  name: string;
  description: string;
  instructions: string;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  pinned?: boolean;
  collapsed?: boolean;
  defaultModel?: string | null;
  memoryScope: ProjectMemoryScope;
  defaultMemoryPolicy: ChatMemoryPolicy;
  defaultPermissionPreset: ChatPermissionPreset;
  defaultPermissions?: WorkspacePermissions;
  workspaceIds: string[];
  primaryWorkspaceId?: string | null;
  workspacePermissions?: Record<string, WorkspacePermissions>;
  skillIds: string[];
  resources?: ProjectResource[];
}
export interface ChatPermissionPolicy {
  preset: ChatPermissionPreset;
  permissions?: WorkspacePermissions;
  updatedAt: number;
}
export interface InferenceTelemetryEvent {
  id: string;
  kind: string;
  runId?: string;
  model?: string;
  queuedAt: number;
  startedAt?: number;
  finishedAt?: number;
  waitMs: number;
  status: 'completed' | 'cancelled' | 'failed' | 'deferred';
  deferredReason?: string;
  cancelledReason?: string;
  overlapDetected: boolean;
}
export interface LegacyWorkspaceClassification {
  workspaceId: string;
  name: string;
  root: string;
  kind: 'folder' | 'explicit_file' | 'attachment_artifact' | 'ambiguous';
  referencedByActivePlan: boolean;
  referencedByChats: number;
  reason?: string;
}
export interface PickedFolderPreview {
  path: string;
  name: string;
  existingWorkspaceId?: string;
  existingWorkspaceName?: string;
  existingMode?: Mode;
}
export interface MemorySource {
  profileId: string;
  projectId?: string | null;
  sourceChatId?: string;
  sourceChatIds?: string[];
  sourceMessageId?: string;
  sourceTaskId?: string;
  sourceRunId?: string;
  workspaceId?: string;
  sourceArtifactId?: string;
  sourceMemoryIds?: string[];
  createdAt: number;
  retained?: boolean;
}
export interface ChatMemoryEntry {
  id: string;
  summary: string;
  category: MemoryKind;
  created: number;
  sources: MemorySource[];
  independent: boolean;
  requiresReview: boolean;
  workspaces: string[];
  status: 'active' | 'review';
}
export type ChatUpdate = { chat: string; title?: string; pinned?: boolean; archived?: boolean; memoryPolicy?: ChatMemoryPolicy; retention?: ChatRetention };
export type ChatDelete = { chat: string; mode: ChatDeleteMode; keepIds?: string[]; cancelActive?: boolean; consolidate?: boolean; preview?: string };
export interface GPUDevice {
  id: string;
  name: string;
  vendor: 'amd' | 'nvidia' | 'intel' | 'apple' | 'other' | 'unknown';
  kind: 'discrete' | 'integrated' | 'unknown';
  vramDedicatedBytes: number | null;
  vramSharedBytes: number | null;
  vramSource: MetricSource;
  driverVersion: string | null;
  backendHint: 'cuda' | 'rocm' | 'vulkan' | 'directml' | 'metal' | 'cpu' | 'unknown';
}

export interface HardwareProfile {
  fingerprint: string;
  osPlatform: string;
  osRelease: string;
  arch: string;
  cpuModel: string;
  cpuCoresLogical: number;
  cpuCoresPhysical: number | null;
  totalRamBytes: number;
  gpus: GPUDevice[];
  primaryGpuId: string | null;
  totalDedicatedVramBytes: number | null;
  totalSharedVramBytes: number | null;
  gpuDetectionStatus: MetricSource;
  ollamaVersion: string | null;
  detectedAt: number;
  notes: string[];
}

export interface HardwareTelemetry {
  timestamp: number;
  cpuLoadPercent: number | null;
  cpuSource: MetricSource;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramFreeBytes: number;
  ramAvailableBytes: number | null;
  vramUsedBytes: number | null;
  vramTotalBytes: number | null;
  vramSource: 'ollama_ps' | 'gpu_sensor' | 'estimated' | 'unavailable';
  vramAdvisory: string | null;
  cpuOffloadBytes: number | null;
  processRssBytes: number;
  processHeapUsedBytes: number;
  activeModels: Array<{
    name: string;
    digest: string;
    sizeBytes: number;
    sizeVramBytes: number;
    contextLength: number | null;
    expiresAt?: string;
  }>;
  ollamaOnline: boolean;
}

export interface ModelCapabilitySnapshot {
  chat: boolean;
  tools: boolean;
  vision: boolean;
  thinking: boolean;
  embedding: boolean;
  raw: string[];
  source: 'ollama_show' | 'unknown';
}

export interface ModelInventoryItem {
  name: string;
  digest: string;
  sizeBytes: number | null;
  parameterSize: string | null;
  quantization: string | null;
  family: string | null;
  architecture: string | null;
  isMoE: boolean;
  maxContextLength: number | null;
  capabilities: ModelCapabilitySnapshot;
  chatEligible: boolean;
  loaded: boolean;
  loadedVramBytes: number | null;
  loadedContextLength: number | null;
  modifiedAt?: string;
  inspectedAt: number;
}

export interface ModelCompatibility {
  modelName: string;
  modelDigest: string;
  hardwareFingerprint: string;
  status: CompatibilityStatus;
  statusLabel: string;
  estimatedWeightBytes: number | null;
  estimatedKvBytesByContext: Record<number, number>;
  recommendedMaxContext: number;
  fitsInVram: boolean | null;
  requiresCpuOffload: boolean | null;
  offloadAllowed: boolean;
  reasons: string[];
  warnings: string[];
}

export interface CalibrationPreset {
  preset: CalibrationPresetName;
  numCtx: number;
  numPredict: number;
  thinking: boolean;
  keepAliveSeconds: number;
  estimatedVramBytes: number | null;
  measuredTokensPerSec?: number | null;
}

export interface CalibrationTestResult {
  step: 'load' | 'short_gen' | 'context_step' | 'tools' | 'vision';
  numCtx: number;
  status: 'passed' | 'failed' | 'skipped' | 'cancelled';
  coldLoadMs?: number | null;
  warmEvalTokensPerSec?: number | null;
  promptEvalTokensPerSec?: number | null;
  observedVramBytes?: number | null;
  observedOffloadBytes?: number | null;
  error?: string;
}

export interface ModelPerformanceProfile {
  modelName: string;
  modelDigest: string;
  hardwareFingerprint: string;
  state: CalibrationState;
  updatedAt: number;
  calibratedAt: number | null;
  coldLoadMs: number | null;
  warmTokensPerSec: number | null;
  maxVerifiedContext: number | null;
  toolsVerified: boolean | null;
  visionVerified: boolean | null;
  testedConfigurations: CalibrationTestResult[];
  recommendedConfigurations: Partial<Record<CalibrationPresetName, CalibrationPreset>>;
  error?: string;
}

export interface ModelExecutionBinding {
  modelName: string;
  modelDigest: string | null;
  chatId: string;
  runId?: string;
  planId?: string;
  selectedAt: number;
  capabilitySnapshot: ModelCapabilitySnapshot;
}

export interface ResourceDecision {
  modelName: string;
  mode: Settings['adaptiveMode'];
  profile: TaskProfileKind;
  numCtx: number;
  numPredict: number;
  temperature: number;
  thinking: boolean;
  keepAliveSeconds: number;
  presetUsed: CalibrationPresetName | 'manual' | 'estimated';
  reasons: string[];
  clampedFields: string[];
  hardwareLimited: boolean;
  timestamp: number;
}

export interface Chat { id: string; title: string; customTitle?: boolean; created: number; autonomous: number; unread: number; workspace: string; projectId?: string | null; permissionPolicy?: ChatPermissionPolicy; model?: string; provider?: ChatProvider; modelSelectedAt?: number; autonomousAt?: number; preview?: string; pinnedSkillIds?: string[]; browserOrigins?: string[]; pinned?: boolean; archived?: boolean; temporary?: boolean; retention?: ChatRetention; memoryPolicy?: ChatMemoryPolicy; retentionSince?: number; deleting?: boolean; privateHistory?: boolean; dependencies?: MemorySource }
export interface Message { dialogue?: boolean; sourceQuestion?: boolean; document?: { path: string; hash: string; workspace: string; tool: 'workspace_read' | 'workspace_search' | 'workspace_list' | 'native' }; id: string; chat: string; role: 'user' | 'assistant'; content: string; created: number; images?: string[]; attachments?: ImageAttachment[]; autonomous?: boolean; clientMessageId?: string; runId?: string; status?: 'sending' | 'sent' | 'failed'; error?: string; partial?: boolean; stopReason?: ExecutionStopReason; errorDetail?: string; model?: string; private?: boolean; dependencies?: MemorySource; revokedContext?: boolean }
export interface Workspace { id: string; root: string; name: string; mode: Mode; directory: number; background: number; permissions?: WorkspacePermissions; origin?: 'folder' | 'project_folder' | 'explicit_file' | 'attachment_legacy' | 'quarantine' }
export interface Entry { path: string; name: string; directory: boolean }
export interface Revision { id: string; path: string; created: number; before: string | null; after: string | null }
export type TaskGrant = z.output<typeof taskGrantSchema>;
export interface Task { id: string; title: string; status: 'open' | 'done'; created: number; pendingEffect?: string; grant?: TaskGrant; result?: {text:string;files:string[];finished:number;chat?:string;dependencies?:MemorySource}; sourceChatId?: string; projectId?: string | null; private?: boolean; dependencies?: MemorySource }
export interface Memory { id: string; kind: MemoryKind; text: string; source: string; link: string; workspace: string; projectId?: string | null; created: number; used: number; importance: number; confidence: number; tags: string; related: string; changes: string; sources?: MemorySource[]; provenance?: 'known' | 'legacy'; status?: 'active' | 'review'; updatedAt?: number }
export interface Audit { id: number; kind: string; body: string; created: number; chat?: string | null }
export interface CycleReport { dependencies?: MemorySource; id: number; created: number; trigger: string; contextChars: number; promptTokens: number; memoriesLoaded: number; conversationsLoaded: number; openTasksLoaded: number; action: Decision['action'] | 'DEFERRED'; reason: string; outcome: string; blockedReason: string | null; nextActivation: number | null; tokens: number }
export interface Profile { id: string; name: string; created: number }
export interface ModelCapabilities {
  name: string;
  capabilities: string[];
  thinkingSupported: boolean;
  toolsSupported: boolean;
  contextLength: number | null;
  parameterSize: string | null;
  quantization: string | null;
  family: string | null;
}
export interface ResolvedCallParams {
  profile: TaskProfileKind;
  contextWindow: number;
  maxOutputTokens: number;
  temperature: number;
  thinking: boolean;
  toolCallBudget: number;
  maxIterations: number;
  timeoutSeconds: number;
  recommendedSkills: string[];
  memoryLimit: number;
  requiredFiles: string[];
  mode: Settings['adaptiveMode'];
  reason: string;
  escalations: number;
  clampedFields: string[];
  vramAdjusted: boolean;
}
export interface ParameterChangeEvent {
  at: number;
  stageId?: string;
  profile: TaskProfileKind;
  iteration: number;
  reason: string;
  from: Partial<Pick<ResolvedCallParams, 'contextWindow' | 'maxOutputTokens' | 'temperature' | 'thinking' | 'maxIterations' | 'toolCallBudget'>>;
  to: Pick<ResolvedCallParams, 'contextWindow' | 'maxOutputTokens' | 'temperature' | 'thinking' | 'maxIterations' | 'toolCallBudget'>;
}
export interface AdaptiveRunStats {
  mode: Settings['adaptiveMode'];
  currentProfile: TaskProfileKind;
  currentStageTitle?: string;
  currentParams: ResolvedCallParams;
  actualPromptTokens: number;
  actualOutputTokens: number;
  loadDurationMs: number;
  promptEvalDurationMs: number;
  evalDurationMs: number;
  doneReason?: string;
  vramUsedMb: number | null;
  vramTotalMb: number | null;
  vramSource: 'ollama_ps' | 'unavailable';
  vramAdvisory: string | null;
  modelCapabilities: ModelCapabilities | null;
  activeSkills: string[];
  changes: ParameterChangeEvent[];
  escalations: number;
  truncatedCount: number;
  totalDurationMs: number;
}
export interface Model {
  name: string;
  digest: string;
  sizeBytes?: number;
  modifiedAt?: string;
  family?: string;
  families?: string[];
  capabilities?: string[];
  parameterSize?: string;
  quantization?: string;
  contextLength?: number;
  thinkingSupported?: boolean;
  toolsSupported?: boolean;
  visionSupported?: boolean;
  embeddingSupported?: boolean;
  chatEligible?: boolean;
}
export interface Metrics {
  cpu: number | null;
  ram: number;
  ramTotal: number;
  vram: number | null;
  vramTotal?: number | null;
  vramSource?: 'ollama_ps' | 'gpu_sensor' | 'estimated' | 'unavailable';
  vramAdvisory?: string | null;
  running: string[];
  models: Model[];
  online: boolean;
  hardware?: HardwareProfile;
  telemetry?: HardwareTelemetry;
  inventory?: ModelInventoryItem[];
  compatibilities?: Record<string, ModelCompatibility>;
  profiles?: Record<string, ModelPerformanceProfile>;
  calibrationActive?: { modelName: string; step: string; progress: number } | null;
  scheduler?: { activeKind: string | null; queuedCount: number };
  inferenceTelemetry?: InferenceTelemetryEvent[];
}
export type OperationStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'awaiting_approval';
export type FileChangeKind = 'create' | 'edit' | 'delete' | 'rename';
export interface FileChange { path: string; kind: FileChangeKind; added: number; removed: number; revisionId?: string; previousPath?: string; beforeHash?: string | null; afterHash?: string | null }
export interface RequestUsage {
  costUsd?:number; reserveUsd?:number; costUpperBound?:boolean; tariffDate?:string; cacheWrites?:number; longWrites?:number;
  phase:string;
  state:'unsent'|'rejected'|'unknown'|'confirmed'|'partial';
  estimate:number;
  reserved:number;
  input?:number;
  output?:number;
  cached?:number;
  reasoning?:number;
  finish?:string;
  retry:number;
}

export interface AgentOperation {
  browserSteps?: string[];
  browserScenario?:string;
  browserTabId?: string;
  pageCode?: { origin: string; value: string };
  operationId: string;
  stageId?: string;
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
  command?: { cwd: string; exitCode: number | null };
  change?: FileChange;
  imageAttachment?: ImageAttachment;
}
export type CriterionStatus = 'pending' | 'in_progress' | 'verified' | 'failed' | 'blocked';
export type CriterionEvidenceType = 'file' | 'command' | 'git' | 'browser' | 'test' | 'screenshot' | 'llm';
export interface ExecutionCriterion {
  id: string;
  description: string;
  source: 'user_prompt' | 'plan_stage' | 'model_proposal';
  mandatory: boolean;
  status: CriterionStatus;
  dependsOn: string[];
  evidenceType: CriterionEvidenceType;
  evidenceRef?: string;
  failureReason?: string;
  stageId?: string;
  target?: string;
}
export type ExecutionStopReason =
  | 'completed'
  | 'partial'
  | 'budget_exhausted'
  | 'time_limit_reached'
  | 'token_budget_exhausted'
  | 'model_load_error'
  | 'iteration_limit'
  | 'tool_limit'
  | 'no_progress'
  | 'permission_denied'
  | 'dependency_unavailable'
  | 'execution_error'
  | 'user_cancelled';

export interface AgentRun {
  localUsage?:RequestUsage[];
  gateway?: { requests?: RequestUsage[]; turns?:number; omitted?:number; memories?:number; files?:number; estimate?:number; limit?:number; steps?:number; provider: 'openai' | 'gemini'; model: string; input?: number; output?: number; finish?: string };
  outcome?: {
    kind: 'conversation' | 'delivery' | 'analysis' | 'action' | 'plan';
    sources?: Array<{ messageId?: string; hash: string; ranges: Array<[number, number]> }>;
    verified: boolean;
    reason?: string;
  };
  sourceDelivery?: { snapshotOf?: string; inputs?: {path: string; hash: string; ranges: [number, number][]}[]; status: 'unverified' | 'verified'; path?: string; hash?: string; revision?: string; offset?: number; totalBytes?: number; end?: number; prefixHash?: string; retries?: number; direct?: boolean };
  dependencies?: MemorySource;
  id: string;
  taskId: string;
  chatId: string;
  messageId: string;
  correlationId: string;
  workspaceId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'awaiting_input' | 'paused';
  stopReason?: ExecutionStopReason;
  planStatus?: PlanStatus;
  criteria?: ExecutionCriterion[];
  startedAt: number;
  finishedAt?: number;
  operations: AgentOperation[];
  changes: FileChange[];
  activatedSkills?: ActivatedSkill[];
  adaptive?: AdaptiveRunStats;
  modelBinding?: ModelExecutionBinding;
  resourceDecision?: ResourceDecision;
  projectId?: string | null;
  planId?: string;
  projectInstructionsSnapshot?: string;
  iterations: number;
  modelCalls?: number;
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
  profile?: string;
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
  activatedSkills?: ActivatedSkill[];
  profile?: TaskProfileKind;
  proposedParams?: SubtaskAdaptiveProposal;
  resolvedParams?: ResolvedCallParams;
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
  imageAttachments?: ImageAttachment[];
  criteria?: ExecutionCriterion[];
}
export interface PlanFinalVerification {
  passed: boolean;
  summary: string;
  checkedAt: number;
  missingRequirements: string[];
}
export interface ImageAttachment { attachmentId: string; artifactId: string }

export interface ExecutionPlan {
  cloudProvider?:CloudProvider;
  fileDraft?:{baseHash?:string;ready?:boolean;path:string;part:number;text:string;hash:string;stage:string};
  cloudScope?:string;
  cloudContext?:CloudContext;
  pendingEffect?: { tool: string; stage: string; key: string; at: number };
  completedEffects?: Array<{ key: string; stage: string; tool: string; result: string; path?: string; hash?: string }>;
  dependencies?: MemorySource;
  revokedContext?: boolean;
  id: string;
  chatId: string;
  messageId: string;
  runId: string;
  taskId?: string;
  originalRunId?: string;
  workspaceId: string;
  originalPrompt: string;
  imageAttachments?: ImageAttachment[];
  browserImages?: ImageAttachment[];
  requirements: string[];
  acceptanceCriteria: string[];
  criteria?: ExecutionCriterion[];
  status: PlanStatus;
  stopReason?: ExecutionStopReason;
  currentStageId?: string;
  stages: PlanStage[];
  checkpoints: PlanCheckpoint[];
  decisions: string[];
  modifiedFiles: string[];
  irreversibleActions: Array<{ tool: string; target: string; at: number; stageId: string }>;
  finalVerification?: PlanFinalVerification;
  adaptiveChanges?: ParameterChangeEvent[];
  adaptiveSummary?: AdaptiveRunStats;
  modelBinding?: ModelExecutionBinding;
  resourceDecision?: ResourceDecision;
  projectId?: string | null;
  projectInstructionsSnapshot?: string;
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
    lastMaxOutputTokens?: number;
    lastPromptTokens: number;
    lastEstimatedPromptTokens?: number;
    unreportedTokens?: number;
    uncertainReserve?:number;
    requests?:RequestUsage[];
    pendingCall?: { estimate: number; context: number; tokens: number; receipt?:RequestUsage };
  };
  budgets: {
    mode?: Settings['taskBudgetMode'];
    allocatedTokens?: number;
    estimatedModelCalls?: number;
    stageTokenTargets?: Record<string, number>;
    finalReserve?: number;
    reason?: string;
    maxTaskSeconds: number;
    maxTaskTokens: number;
    maxToolCalls: number;
    maxStageRetries: number;
    maxModelCalls: number;
  };
  progress?: {
    stageId: string;
    seen: string[];
    idleRounds: number;
    initialTokens?: number;
    adjusted: boolean;
  };
  error?: string;
  updatedAt: number;
}
export interface PlanEvent {
  chat: string;
  plan: ExecutionPlan;
}
export interface State { version?: number; settings: Settings; projects?: Project[]; chats: Chat[]; workspaces: Workspace[]; tasks: Task[]; processes: ManagedProcess[]; skills: SkillRecord[]; skillProposals: SkillProposal[]; audit: Audit[]; autonomyLog: CycleReport[]; identity: Audit[]; profile: string; profiles: Profile[]; next: number | null; busy: boolean; analytics: {cycles:number; messages:number; proposals:number; errors:number; memories:number; tokens:number; tokensPerSecond:number|null; started:number} }
export interface StreamEvent { chat: string; content?: string; thinking?: string; done?: boolean; error?: string; message?: Message; runId?: string; messageId?: string }
export type TerminalAction = 'git-status' | 'git-diff' | 'git-log' | 'npm-build' | 'npm-test' | 'npm-dev' | 'node-check';
export interface Approval { id: string; workspace: string; label: string }
export interface BrowserReportElement {
  tag: string;
  id: string;
  class: string | null;
  role: string | null;
  parentTag: string | null;
  bounds: { x: number; y: number; width: number; height: number } | null;
  styles: Record<string, string>;
}
export interface BrowserReport {
  url: string;
  title: string;
  text: string;
  dom: string;
  accessibility: string;
  console: string[];
  network: string[];
  tabs: { id: string; url: string; title: string; active: boolean }[];
  layout?: { viewportWidth: number; viewportHeight: number; documentWidth: number; horizontalOverflow: boolean };
  elements?: BrowserReportElement[];
  lastInspection?: Record<string, unknown>;
  screenshot?: string;
  allowedOrigins?: string[];
}
export type ChatFileLocation = {profile: string; chat: string; id: string; path: string};
export type EditorFile =
  | {kind: 'text'; text: string; hash: string; readOnly: boolean; manualEdit?: boolean}
  | {kind: 'image'; src: string}
  | {kind: 'unsupported'; reason: string};
export type EditorSave = {status: 'saved' | 'unchanged'; hash: string} | {status: 'conflict'};
export type FileReview = {path: string; before: string | null; after: string | null; added: number; removed: number};
export interface GitFileChange {path: string; previousPath?: string; status: string; source: 'staged' | 'unstaged' | 'untracked'}

export interface ManualTerminal {
  id: string;
  title: string;
  cwd: string;
  shell: string;
  pid: number;
  created: number;
  status: 'running' | 'exited';
  exitCode?: number;
}

type TerminalOwnerInput = { profile: string; chat: string };
type TerminalTargetInput = TerminalOwnerInput & { terminal: string };
export type ManualTerminalRequest =
  | (TerminalOwnerInput & { action: 'list' })
  | (TerminalOwnerInput & { action: 'create'; path?: string })
  | (TerminalTargetInput & { action: 'read'; offset: number })
  | (TerminalTargetInput & { action: 'write'; text: string })
  | (TerminalTargetInput & { action: 'resize'; cols: number; rows: number })
  | (TerminalTargetInput & { action: 'rename'; title: string })
  | (TerminalTargetInput & { action: 'close' });

export interface ManualTerminalResult {
  list: ManualTerminal[];
  create: ManualTerminal;
  read: { text: string; offset: number; reset: boolean; terminal: ManualTerminal };
  write: void;
  resize: void;
  rename: void;
  close: boolean;
}

export interface Continuum {
  desktop?: boolean;
  manualTerminal?<T extends ManualTerminalRequest>(input: T): Promise<ManualTerminalResult[T['action']]>;
  state(): Promise<State>;
  copyText(text: string): Promise<void>;
  readClipboardImage?(): Promise<string | null>;
  grantCloudSession?:(request:CloudGrant)=>Promise<string>;
  revokeCloudSession?:(session:string)=>Promise<void>;
  provider?: (request:ProviderRequest) => Promise<ProviderStatus>;
  settings(value: Settings): Promise<State>;
  newChat(workspace?: string, projectId?: string | null): Promise<Chat>;
  newTemporaryChat(workspace?: string, projectId?: string | null): Promise<Chat>;
  projects?(): Promise<Project[]>;
  pickProjectFolder?(): Promise<PickedFolderPreview | null>;
  inspectProjectFolder?(path: string): Promise<PickedFolderPreview>;
  createProject?(input: {
    name: string;
    description?: string;
    instructions?: string;
    workspaceId?: string;
    folderPath?: string;
    confirmFullAccess?: boolean;
    defaultModel?: string | null;
    memoryScope?: ProjectMemoryScope;
    defaultMemoryPolicy?: ChatMemoryPolicy;
    defaultPermissionPreset?: ChatPermissionPreset;
    defaultPermissions?: WorkspacePermissions;
  }): Promise<Project>;
  updateProject?(input: {
    id: string;
    name?: string;
    description?: string;
    instructions?: string;
    pinned?: boolean;
    collapsed?: boolean;
    archived?: boolean;
    defaultModel?: string | null;
    memoryScope?: ProjectMemoryScope;
    defaultMemoryPolicy?: ChatMemoryPolicy;
    defaultPermissionPreset?: ChatPermissionPreset;
    defaultPermissions?: WorkspacePermissions;
    skillIds?: string[];
    primaryWorkspaceId?: string | null;
  }): Promise<State>;
  deleteProject?(input: {
    id: string;
    mode: 'keep_chats' | 'delete_chats';
    memoryMode?: 'keep' | 'forget' | 'select';
    keepIds?: string[];
    cancelActive?: boolean;
    keepFolderBindings?: boolean;
  }): Promise<State>;
  projectWorkspace?(input: {
    projectId: string;
    workspaceId?: string;
    folderPath?: string;
    action: 'attach' | 'detach' | 'attach-folder';
    permissionPreset?: ChatPermissionPreset;
    permissions?: WorkspacePermissions;
    confirmFullAccess?: boolean;
    replacePrimary?: boolean;
  }): Promise<State>;
  projectResource?(input: { projectId: string; action: 'add' | 'remove'; path?: string; resourceId?: string }): Promise<State>;
  moveChat?(input: { chatId: string; projectId: string | null; newProjectName?: string; workspaceAction?: 'keep' | 'detach' | 'bind'; bindWorkspaceId?: string }): Promise<State>;
  chatPermissions?(input: { chatId: string; preset: ChatPermissionPreset; permissions?: WorkspacePermissions; grantWorkspace?: boolean }): Promise<State>;
  pickAttachments?(): Promise<Array<{ path: string; name: string; size: number; ext: string }>>;
  legacyWorkspaceAudit?(): Promise<LegacyWorkspaceClassification[]>;
  migrateLegacyWorkspaces?(input: { hideAttachmentWorkspaceIds: string[]; confirmExplicitFileIds?: string[] }): Promise<State>;
  updateChat(input: ChatUpdate): Promise<State>;
  previewChatDeletion(chat: string): Promise<{ entries: ChatMemoryEntry[]; active: boolean; unfinished: boolean; version: string }>;
  deleteChat(input: ChatDelete): Promise<State>;
  convertChat(input: { chat: string; mode: ChatConversion }): Promise<State>;
  exportChat(input: { chat: string; format: 'md' | 'json' }): Promise<boolean>;
  chatWorkspace(input: {chat: string; workspace: string}): Promise<State>;
  chatModel?(input: { chat: string; model: string; provider?: ChatProvider }): Promise<State>;
  hardware?(): Promise<HardwareProfile>;
  refreshHardware?(): Promise<HardwareProfile>;
  modelInventory?(refresh?: boolean): Promise<{
    items: ModelInventoryItem[];
    compatibilities: Record<string, ModelCompatibility>;
    profiles: Record<string, ModelPerformanceProfile>;
  }>;
  calibrateModel?(input: { model: string; mode?: 'quick' | 'standard' }): Promise<ModelPerformanceProfile>;
  cancelCalibration?(): Promise<boolean>;
  resetDeveloperSettings?(): Promise<State>;
  messages(chat: string): Promise<Message[]>;
  runs(chat: string): Promise<AgentRun[]>;
  plans(chat: string): Promise<ExecutionPlan[]>;
  pausePlan(planId: string): Promise<ExecutionPlan>;
  resumePlan(planId: string): Promise<void>;
  updatePlanBudget(planId: string, maxTaskTokens: number): Promise<ExecutionPlan>;
  cancelPlan(planId: string): Promise<ExecutionPlan>;
  send(input: {cloudContext?:CloudContext; cloudSession?:string; chat: string; text: string; attachments: string[]; images?: string[]; browserImage?: boolean; browserPage?: boolean; clientMessageId?: string; forcePlan?: boolean; privateContext?: boolean}): Promise<void>;
  retry(chat: string): Promise<void>;
  continueMessage?(input: { chat: string; messageId: string }): Promise<void>;
  stop(): Promise<void>;
  emergency(): Promise<void>;
  pick(kind: 'folder' | 'files'): Promise<Workspace[]>;
  attachmentPath(file: File): string;
  workspace(input: {id: string; mode: Mode; background: boolean; permissions?: WorkspacePermissions}): Promise<State>;
  tree(input: {id: string; path: string}): Promise<Entry[]>;
  chatTree(input: ChatFileLocation): Promise<Entry[]>;
  chatFile(input: ChatFileLocation): Promise<EditorFile>;
  saveChatFile(input: ChatFileLocation & {text: string; expectedHash: string}): Promise<EditorSave>;
  trackChatFileDraft(input: ChatFileLocation & {dirty: boolean}): Promise<void>;
  chatFilePermission(input: ChatFileLocation & {allowEdit: boolean}): Promise<EditorFile>;
  chatSearch(input: ChatFileLocation & {query: string}): Promise<Entry[]>;
  chatWatch(input: ChatFileLocation): Promise<number | null>;
  chatFileAction(input: ChatFileLocation & {action: 'create' | 'mkdir' | 'move' | 'delete' | 'path' | 'reveal'; to?: string; text?: string}): Promise<string | void>;
  agentFileReview(input: ChatFileLocation & {run: string; revision: string}): Promise<FileReview>;
  gitChanges(input: ChatFileLocation): Promise<GitFileChange[] | null>;
  gitFileReview(input: ChatFileLocation & {source: GitFileChange['source']}): Promise<FileReview>;
  file(input: {id: string; path: string}): Promise<string>;
  search(input: {id: string; query: string}): Promise<Entry[]>;
  save(input: {id: string; path: string; text: string}): Promise<Revision>;
  mkdir(input: {id: string; path: string}): Promise<void>;
  revisions(input: {id: string; path: string}): Promise<Revision[]>;
  deletedFiles(id: string): Promise<Revision[]>;
  restore(input: {id: string; revision: string}): Promise<void>;
  memory(query: string): Promise<Memory[]>;
  addMemory(input: {kind: MemoryKind; text: string; workspace: string; projectId?: string | null}): Promise<void>;
  deleteMemory(id: string): Promise<void>;
  resolveMemory(input: { id: string; text: string }): Promise<void>;
  addTask(title: string): Promise<void>;
  taskStatus(input: {id: string; status: Task['status']}): Promise<void>;
  taskGrant(input:{id:string;grant:TaskGrant|null}):Promise<void>;
  profile(input: {id?: string; name?: string}): Promise<State>;
  metrics(): Promise<Metrics>;
  processes(): Promise<ManagedProcess[]>;
  stopProcess(id: string): Promise<void>;
  export(input: {type: 'memory' | 'experiment'; format: 'json' | 'csv'}): Promise<boolean>;
  terminal(input: {id: string; action: TerminalAction; path?: string}): Promise<string>;
  browser(input: {chat: string; action: string; value?: string; second?: string}): Promise<BrowserReport>;
  skills(): Promise<SkillRecord[]>;
  skillDetail(id: string): Promise<SkillDetail>;
  skillResource(input: {skillId: string; path: string}): Promise<string>;
  skillCreate(input: {name: string; description: string; category?: string; body: string; scope?: SkillScope; workspaceIds?: string[]; compatibility?: string; license?: string; allowedTools?: string[]}): Promise<SkillDetail>;
  skillSave(input: {id: string; markdown: string; reason?: string}): Promise<SkillDetail>;
  skillDelete(id: string): Promise<State>;
  skillSettings(input: {id: string; enabled?: boolean; mode?: SkillActivationMode; scope?: SkillScope; workspaceIds?: string[]; trust?: SkillTrust; category?: string}): Promise<SkillRecord>;
  skillRevisions(id: string): Promise<SkillRevision[]>;
  skillRestore(input: {skillId: string; revisionId: string}): Promise<SkillDetail>;
  skillDiscoverLocal(customDirs?: string[]): Promise<DiscoveredLocalSkill[]>;
  skillImportFolder(input: {path?: string; origin?: SkillOrigin}): Promise<SkillDetail>;
  skillImportZip(input: {path?: string; filename?: string; base64?: string}): Promise<SkillDetail>;
  skillExportZip(id: string): Promise<boolean>;
  chatSkills(input: {chatId: string; skillIds: string[]}): Promise<State>;
  skillProposals(): Promise<SkillProposal[]>;
  skillProposalDecide(input: {id: string; approve: boolean}): Promise<State>;
  onStream(listener: (event: StreamEvent) => void): () => void;
  onState(listener: (state: State) => void): () => void;
  onActivity(listener: (event: ActivityEvent) => void): () => void;
  onPlan(listener: (event: PlanEvent) => void): () => void;
  onApproval(listener: (approval: Approval) => void): () => void;
  onOpenChat(listener: (chatId: string) => void): () => void;
}


