import type { ExecutionPlan, ExecutionStopReason, Settings } from '../contracts';
import type { ContextBudgetManager } from './context-budget';
import type { ChatInput } from './ollama';

export class TaskBudgetStop extends Error {
  readonly stopReason: ExecutionStopReason;

  constructor(message: string, stopReason: ExecutionStopReason = 'token_budget_exhausted') {
    super(message);
    this.stopReason = stopReason;
  }
}

export function taskTokenLimit(budget: ExecutionPlan['budgets']) {
  return budget.mode === 'unlimited' ? Infinity : budget.maxTaskTokens;
}

export function plannedModelCallLimit(stageCount: number, maxIterations: number) {
  return 2 + Math.max(1, stageCount) * maxIterations;
}

export function computeInitialTaskBudget(input: {
  mode: Settings['taskBudgetMode'];
  hardLimit: number;
  configuredInitial: number;
  stageCount: number;
  mandatoryCriteriaCount: number;
  estimatedCallCost: number;
  performanceMode: Settings['adaptiveMode'];
}): number {
  if (input.mode === 'unlimited') return Number.MAX_SAFE_INTEGER;
  if (input.mode === 'fixed') return input.hardLimit;
  const factor = input.performanceMode === 'economy' ? 0.85 : input.performanceMode === 'performance' ? 1.3 : 1;
  const estimatedCalls = Math.max(3, input.stageCount * 3 + Math.min(6, input.mandatoryCriteriaCount) + 2);
  const projected = Math.round(estimatedCalls * Math.max(2048, input.estimatedCallCost) * factor);
  const floor = Math.min(input.hardLimit, Math.max(4096, input.configuredInitial));
  return Math.min(input.hardLimit, Math.max(floor, projected));
}

export function computeCompletionReserve(input: {
  mode: Settings['taskBudgetMode'];
  maxTaskTokens: number;
  remainingMandatoryCount: number;
  needsLlmVerification: boolean;
  observedCallCost: number;
  minCallCost?: number;
}): { opsReserve: number; verificationReserve: number; totalReserve: number } {
  if (input.mode === 'unlimited') {
    return { opsReserve: 0, verificationReserve: 0, totalReserve: 0 };
  }
  const minCall = input.minCallCost ?? 2048;
  const verificationReserve = input.needsLlmVerification
    ? Math.min(Math.ceil(input.maxTaskTokens * 0.15), Math.max(minCall, Math.min(input.observedCallCost, 3584)))
    : 0;
  const opsReserve = input.remainingMandatoryCount > 0
    ? Math.min(Math.ceil(input.maxTaskTokens * 0.12), input.remainingMandatoryCount * 900)
    : 0;
  const totalReserve = Math.min(Math.ceil(input.maxTaskTokens * 0.25), verificationReserve + opsReserve);
  return { opsReserve, verificationReserve, totalReserve };
}

export function allocateTaskBudget(
  plan: ExecutionPlan,
  initialTokens: number,
  estimatedCallTokens: number,
  options: { needsLlmVerification?: boolean; remainingMandatoryCount?: number; noProgress?: boolean } = {},
) {
  const { budgets, metrics } = plan;
  if (budgets.mode === 'unlimited') {
    budgets.finalReserve = 0;
    return;
  }
  const pending = plan.stages.filter(stage => ['pending', 'running', 'verifying'].includes(stage.status));
  const stageCalls = (stage: ExecutionPlan['stages'][number]) => Math.min(6, Math.max(2, stage.acceptanceCriteria.length + 1));
  const calls = plan.stages.length
    ? pending.reduce((sum, stage) => sum + stageCalls(stage), 0) + 1
    : 1;
  const observedCost = metrics.modelCalls ? Math.ceil(metrics.totalTokens / metrics.modelCalls) : estimatedCallTokens;
  const cost = Math.max(estimatedCallTokens, observedCost);
  budgets.estimatedModelCalls = metrics.modelCalls + calls;

  const reserveCalc = computeCompletionReserve({
    mode: budgets.mode ?? 'fixed',
    maxTaskTokens: budgets.maxTaskTokens,
    remainingMandatoryCount: options.remainingMandatoryCount ?? 0,
    needsLlmVerification: options.needsLlmVerification ?? true,
    observedCallCost: cost,
  });
  budgets.finalReserve = budgets.mode === 'adaptive'
    ? Math.max(reserveCalc.verificationReserve, Math.min(Math.ceil(budgets.maxTaskTokens / 5), cost))
    : reserveCalc.totalReserve;

  const effectiveLimit = budgets.mode === 'adaptive' ? budgets.maxTaskTokens : budgets.maxTaskTokens;
  const stageCost = Math.max(0, Math.min(effectiveLimit, metrics.totalTokens + calls * cost) - metrics.totalTokens - budgets.finalReserve);
  budgets.stageTokenTargets = Object.fromEntries(pending.map(stage => [
    stage.id,
    Math.floor(stageCost * stageCalls(stage) / Math.max(1, calls - 1)),
  ]));

  if (budgets.mode !== 'adaptive') return;
  if (options.noProgress) {
    budgets.reason = 'Ріст адаптивного бюджету зупинено через відсутність прогресу.';
    return;
  }
  const forecast = Math.max(initialTokens, metrics.totalTokens + calls * cost);
  const allocation = Math.min(budgets.maxTaskTokens, Math.max(budgets.allocatedTokens ?? 0, forecast));
  if (allocation !== budgets.allocatedTokens) {
    budgets.allocatedTokens = allocation;
    budgets.reason = 'Прогноз: ' + calls + ' викл. до завершення, близько ' + cost + ' токенів за виклик.';
  }
}

export function planCallAllowance(
  plan: ExecutionPlan,
  contextBudget: ContextBudgetManager,
  input: ChatInput[],
  tools: object[] | undefined,
  params: { context: number; tokens: number; thinking: boolean },
  settings: Settings,
  phase: 'planning' | 'stage' | 'verification',
  options: { needsLlmVerification?: boolean; remainingMandatoryCount?: number; noProgress?: boolean; compactFallback?: () => ChatInput[] } = {},
) {
  const modelCallLimit = plan.budgets.maxModelCalls - Number(phase === 'stage');
  if (plan.metrics.modelCalls >= modelCallLimit) {
    throw new TaskBudgetStop('Досягнуто ліміт викликів моделі (' + plan.budgets.maxModelCalls + ').', 'iteration_limit');
  }
  const { budgets, metrics } = plan;
  const hardLimit = taskTokenLimit(budgets);
  const estimate = contextBudget.snapshot(input, tools).estimatedPromptTokens;
  allocateTaskBudget(
    plan,
    settings.taskInitialTokens,
    Math.min(params.context, Math.ceil(estimate * 1.12) + 96) + params.tokens,
    options,
  );
  if (budgets.mode === 'adaptive' && !options.noProgress) {
    const reserve = phase === 'stage' ? budgets.finalReserve ?? 0 : 0;
    const requested = Math.min(hardLimit, metrics.totalTokens + params.context + reserve);
    if (requested > (budgets.allocatedTokens ?? 0)) {
      budgets.allocatedTokens = requested;
      budgets.reason = 'Бюджет збільшено для наступного виклику із резервом.';
    }
  }
  const ceiling = budgets.mode === 'adaptive' ? budgets.allocatedTokens ?? hardLimit : hardLimit;
  const finalReserve = phase === 'stage' ? budgets.finalReserve ?? 0 : 0;
  const available = ceiling - metrics.totalTokens - (metrics.uncertainReserve??0) - finalReserve;
  if(plan.cloudProvider) return {messages:input,estimate,promptReserve:estimate,context:params.context,tokens:params.tokens};
  try {
    return boundModelCall(contextBudget, input, tools, params, available);
  } catch (error) {
    if (error instanceof TaskBudgetStop && options.compactFallback) {
      const compactInput = options.compactFallback();
      return boundModelCall(contextBudget, compactInput, tools, params, available);
    }
    throw error;
  }
}

export function shortRunCallAllowance(
  contextBudget: ContextBudgetManager,
  input: ChatInput[],
  tools: object[] | undefined,
  params: { context: number; tokens: number; thinking: boolean },
  available: number,
  options: { reserveForRemaining?: number; compactFallback?: () => ChatInput[] } = {},
) {
  const reserve = Math.max(0, options.reserveForRemaining ?? 0);
  const effectiveAvailable = available - reserve >= 2048 ? available - reserve : available;
  try {
    return boundModelCall(contextBudget, input, tools, params, effectiveAvailable);
  } catch (error) {
    if (error instanceof TaskBudgetStop && options.compactFallback) {
      const compactInput = options.compactFallback();
      return boundModelCall(contextBudget, compactInput, tools, params, effectiveAvailable);
    }
    throw error;
  }
}

export function boundModelCall(
  contextBudget: ContextBudgetManager,
  input: ChatInput[],
  tools: object[] | undefined,
  params: { context: number; tokens: number; thinking: boolean },
  available: number,
) {
  let tokens = Math.min(params.tokens, Math.max(128, Math.floor((available - 2048) / 4)));
  const context = Math.min(params.context, available);
  if (context < 2048) {
    throw new TaskBudgetStop('Залишок бюджету (' + available + ') замалий для наступного виклику. Збільште ліміт у блоці плану.', 'token_budget_exhausted');
  }
  let messages = input;
  if (context < params.context) {
    contextBudget.reconfigure(context, tokens, params.thinking);
    messages = contextBudget.trimMessagesToBudget(input, tools);
  }
  const estimate = contextBudget.snapshot(messages, tools).estimatedPromptTokens;
  const promptReserve = Math.ceil(estimate * 1.12) + 96;
  if (context < params.context && promptReserve + tokens + contextBudget.thinkingReserve > context) {
    const availableOutput = context - promptReserve - contextBudget.thinkingReserve;
    if (availableOutput < Math.min(128, tokens)) {
      throw new TaskBudgetStop('Промпт із запасом на похибку (' + promptReserve + ') і мінімальна генерація перевищують залишок бюджету (' + available + ').', 'token_budget_exhausted');
    }
    tokens = Math.min(tokens, availableOutput);
  }
  return { messages, estimate, promptReserve, context, tokens };
}

export function settleTaskCall(plan:ExecutionPlan){
  const m=plan.metrics;
  const pending=m.pendingCall;
  if(!pending) return;
  const r=pending.receipt??{phase:'recovery',state:'unknown' as const,estimate:pending.estimate,reserved:pending.tokens,retry:0};
  (m.requests??=[]).push(r);
  delete m.pendingCall;
  if(r.state==='unsent'){
    m.modelCalls=Math.max(0,m.modelCalls-1);
    return;
  }
  if(r.state==='rejected') return;
  const confirmed=(r.input??0)+(r.output??0);
  m.promptTokens+=r.input??0;
  m.outputTokens+=r.output??0;
  m.totalTokens+=confirmed;
  m.uncertainReserve=(m.uncertainReserve??0)+Math.max(0,((r.input??r.estimate)+(r.output??r.reserved))-confirmed);
  m.lastContextWindow=pending.context;
  m.lastPromptTokens=r.input??0;
  m.lastEstimatedPromptTokens=r.estimate;
  m.lastMaxOutputTokens=r.reserved;
}
