export type TestStatus =
  | 'queued'
  | 'running'
  | 'passed'
  | 'failed'
  | 'skipped'
  | 'cancelled'
  | 'timeout'
  | 'blocked';

export type TestDependency =
  | 'ollama'
  | 'electron'
  | 'chromium'
  | 'embeddings'
  | 'windows-session';

export type TestKind =
  | 'typecheck'
  | 'build'
  | 'vitest'
  | 'playwright'
  | 'benchmark';

export type CategoryId =
  | 'typescript'
  | 'production-build'
  | 'unit-tests'
  | 'integration-tests'
  | 'live-ollama'
  | 'test-center'
  | 'uncategorized'
  | 'agent-execution'
  | 'workspace-terminal'
  | 'git'
  | 'long-horizon'
  | 'execution-continuity'
  | 'context-budget'
  | 'adaptive-parameters'
  | 'adaptive-task-budget'
  | 'resource-management'
  | 'hardware-calibration'
  | 'model-selection'
  | 'skills-engine'
  | 'memory'
  | 'chat-lifecycle'
  | 'memory-retention'
  | 'memory-privacy'
  | 'temporary-chats'
  | 'storage-persistence'
  | 'autonomy'
  | 'browser'
  | 'vision'
  | 'browser-vision'
  | 'security'
  | 'project-management'
  | 'background-isolation'
  | 'ui-ux'
  | 'chat-layout'
  | 'message-composer'
  | 'model-selector'
  | 'chat-settings'
  | 'chat-permissions'
  | 'workspace-inspector'
  | 'responsive-layout'
  | 'accessibility'
  | 'overlay-positioning'
  | 'visual-acceptance'
  | 'ui-prototype'
  | 'design-system'
  | 'application-shell'
  | 'file-explorer'
  | 'editor-ui'
  | 'terminal-ui'
  | 'desktop-e2e'
  | 'web-e2e'
  | 'practical-benchmarks';

export type TestType = 'static' | 'unit' | 'integration' | 'desktop-e2e' | 'web-e2e' | 'benchmark';

export interface RegistryIssue {
  code: 'missing-test' | 'uncategorized' | 'invalid-reference' | 'deleted-file' | 'duplicate' | 'dependency' | 'profile-mismatch' | 'dynamic-group';
  path: string;
  message: string;
}

export interface TestCaseItem {
  id: string;
  fileId: string;
  categoryId: CategoryId;
  title: string;
  kind: TestKind;
  filePath: string;
  testName: string;
  dependencies: TestDependency[];
  envFlags: string[];
  estimatedTimeoutMs: number;
  heavyOllama: boolean;
  categories?: CategoryId[];
  testType?: TestType;
  modelCapabilities?: string[];
  minContext?: number;
  model?: string;
  requiredRegression?: boolean;
  resourceLimits?: { workers: number; maxTaskTokens?: number; maxTaskSeconds?: number; maxIterations?: number; maxToolCalls?: number; maxContext?: number; maxOutputPerCall?: number };
  selection?: { line?: number; fullName?: string; vitestName?: string; excludedVitestNames?: string[]; group?: boolean };
}

export interface TestFileItem {
  id: string;
  categoryId: CategoryId;
  filePath: string;
  name: string;
  kind: TestKind;
  dependencies: TestDependency[];
  envFlags: string[];
  tests: TestCaseItem[];
  heavyOllama: boolean;
}

export interface TestCategory {
  id: CategoryId;
  name: string;
  description: string;
  empty: boolean;
  emptyReason: string | null;
  files: TestFileItem[];
  totalTests: number;
}

export interface TestRegistrySnapshot {
  generatedAt: number;
  categories: TestCategory[];
  totalFiles: number;
  totalTests: number;
  issues: RegistryIssue[];
}

export type BuiltInProfileId =
  | 'quick-check'
  | 'browser-vision'
  | 'agent-runtime'
  | 'architecture'
  | 'security'
  | 'full-regression'
  | 'practical-benchmarks'
  | 'custom-selection';

export interface ProfileDefinition {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  itemIds: string[];
  dependencies: TestDependency[];
  createdAt: number;
  updatedAt: number;
  recommended?: boolean;
}

export interface PortCheck {
  port: number;
  label: string;
  inUse: boolean;
}

export interface OllamaModelCapability {
  name: string;
  sizeBytes: number | null;
  digest?: string | null;
  family: string | null;
  parameterSize: string | null;
  quantization: string | null;
  capabilities: string[];
  contextLength: number | null;
}

export interface EnvironmentBlocker {
  code: string;
  severity: 'error' | 'warning';
  dependency: TestDependency | 'runtime';
  message: string;
  affectedCount: number;
}

export interface EnvironmentSnapshot {
  checkedAt: number;
  nodeVersion: string;
  npmVersion: string | null;
  nodeModulesPresent: boolean;
  distBuilt: boolean;
  ollamaOnline: boolean;
  ollamaVersion: string | null;
  ollamaModels: string[];
  selectedModel: string;
  selectedModelInfo: OllamaModelCapability | null;
  embedServerOnline: boolean;
  electronAvailable: boolean;
  electronPath: string | null;
  chromiumAvailable: boolean;
  chromiumPath: string | null;
  gitBranch: string | null;
  gitHead: string | null;
  gitDirty: boolean;
  gitChangedFiles: string[];
  codeFingerprint: string;
  ports: PortCheck[];
  continuumDbLocked: boolean;
  blockers: EnvironmentBlocker[];
}

export interface RunPreflight {
  environment: EnvironmentSnapshot;
  embeddingAvailable: boolean;
  embeddingPort: number;
  models: Array<{ model: string; capabilities: string[] }>;
  available: number;
  blocked: Array<{ reason: string; count: number }>;
}

export interface TestTelemetry {
  durationMs: number | null;
  promptTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  modelCalls: number | null;
  toolCalls: number | null;
  skillsUsed: string[];
  contextSize: number | null;
  generationParams: Record<string, string | number | boolean> | null;
  retries: number | null;
  escalations: number | null;
  checkpoints: number | null;
  compactions: number | null;
  cpuUserMs: number | null;
  cpuSystemMs: number | null;
  ramMb: number | null;
  vramMb: number | null;
}

export interface TestErrorDetail {
  message: string;
  file: string | null;
  line: number | null;
  column: number | null;
  stack: string | null;
  expected: string | null;
  actual: string | null;
}

export interface TestArtifact {
  kind: 'screenshot' | 'trace' | 'log' | 'report';
  name: string;
  relativePath: string;
  sizeBytes: number;
}

export interface BenchmarkCheckResult {
  id: string;
  title: string;
  passed: boolean;
  details: string;
}

export interface RunItemRecord {
  id: string;
  runId: string;
  registryItemId: string;
  categoryId: CategoryId;
  filePath: string;
  testName: string;
  kind: TestKind;
  repeatIndex: number;
  dependencies: TestDependency[];
  status: TestStatus;
  reason: string | null;
  exitCode: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  error: TestErrorDetail | null;
  telemetry: TestTelemetry;
  artifacts: TestArtifact[];
  benchmarkChecks: BenchmarkCheckResult[];
  diagnostics?: Record<string, unknown>[];
  dependencyNote?: string;
  requiredRegression?: boolean;
}

export interface RunSummary {
  total: number;
  queued: number;
  running: number;
  passed: number;
  failed: number;
  skipped: number;
  cancelled: number;
  timeout: number;
  blocked: number;
  durationMs: number;
}

export interface TestCenterSettings {
  selectedModel: string;
  enableLiveTests: boolean;
  enableEmbedServer: boolean;
  enableWindowsBrowserTests: boolean;
  serializeOllamaLive: boolean;
  defaultTimeoutMs: number;
  repeatCount: number;
  theme: 'dark' | 'light';
}

export interface RunRecord {
  id: string;
  profileId: string | null;
  profileName: string;
  status: TestStatus;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  repeatCount: number;
  environment: {
    testCenterBuildId?: string;
    gitBranch: string | null;
    gitHead: string | null;
    gitDirty: boolean;
    codeFingerprint: string;
    completedCodeFingerprint?: string;
    ollamaOnline: boolean;
    ollamaVersion: string | null;
    selectedModel: string;
    selectedModelDigest?: string | null;
    selectedModelInfo?: OllamaModelCapability | null;
    nodeVersion: string;
  };
  settings: TestCenterSettings;
  summary: RunSummary;
  items: RunItemRecord[];
  logPath: string;
  reportMdPath: string | null;
  reportJsonPath: string | null;
  resultsDir: string;
}

export interface BenchmarkStarterFile {
  path: string;
  content: string;
}

export interface BenchmarkCheckDefinition {
  id: string;
  title: string;
  type:
    | 'files-exist'
    | 'node-test'
    | 'vite-build'
    | 'playwright-dom'
    | 'playwright-responsive'
    | 'playwright-drag-score'
    | 'playwright-no-errors';
  config: Record<string, string | number | boolean | string[] | number[]>;
}

export interface BenchmarkScenario {
  id: string;
  name: string;
  description: string;
  prompt: string;
  starterFiles: BenchmarkStarterFile[];
  attachments: string[];
  allowedTools: string[];
  limits: {
    maxTaskTokens: number;
    maxTaskSeconds: number;
    maxIterations: number;
    maxToolCalls: number;
    maxContext: number;
    maxOutputPerCall: number;
    thinkingMode: 'auto' | 'on' | 'off';
  };
  model: string;
  acceptanceCriteria: string[];
  checks: BenchmarkCheckDefinition[];
  timeoutMs: number;
  updatedAt: number;
}

export interface LogEntry {
  id: number;
  runId: string;
  itemId: string | null;
  timestamp: number;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

export interface RunDiffItem {
  registryItemId: string;
  testName: string;
  filePath: string;
  baseStatus: TestStatus | null;
  targetStatus: TestStatus | null;
  baseDurationMs: number | null;
  targetDurationMs: number | null;
}

export interface FlakyTestEntry {
  registryItemId: string;
  testName: string;
  filePath: string;
  passedCount: number;
  failedCount: number;
}

export interface RunComparison {
  baseRunId: string;
  targetRunId: string;
  configMismatch: boolean;
  configWarnings: string[];
  newFailures: RunDiffItem[];
  fixedFailures: RunDiffItem[];
  persistentFailures: RunDiffItem[];
  durationDeltaMs: number | null;
  transitions?: Array<RunDiffItem & { transition: 'passed_after_code_change' | 'passed_on_retry' |
    'previously_blocked_now_passed' | 'previously_blocked_now_failed' | 'stable_failure' | 'new_failure' }>;
  tokenDelta: number | null;
  flakyTests: FlakyTestEntry[];
}

export interface ReportPayload {
  runId: string;
  markdown: string;
  json: string;
  reportMdPath: string | null;
  reportJsonPath: string | null;
  resultsDir: string;
}

export type SseEvent =
  | { type: 'run-updated'; run: RunRecord }
  | { type: 'item-updated'; runId: string; item: RunItemRecord }
  | { type: 'log'; entry: LogEntry }
  | { type: 'environment-updated'; environment: EnvironmentSnapshot };
