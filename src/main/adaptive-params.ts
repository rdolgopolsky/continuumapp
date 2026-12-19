import type {
  ModelCapabilities,
  ParameterChangeEvent,
  ResolvedCallParams,
  Settings,
  SubtaskAdaptiveProposal,
  TaskProfileKind,
} from '../contracts';
import type { ResourceSnapshot } from './resources';

export interface AdaptiveProfilePreset {
  profile: TaskProfileKind;
  label: string;
  contextWindow: number;
  maxOutputTokens: number;
  temperature: number;
  thinking: boolean;
  toolCallBudget: number;
  maxIterations: number;
  timeoutSeconds: number;
  memoryLimit: number;
}

export const CALIBRATED_PROFILES: Record<TaskProfileKind, AdaptiveProfilePreset> = {
  chat: {
    profile: 'chat',
    label: 'Звичайний чат',
    contextWindow: 6144,
    maxOutputTokens: 1024,
    temperature: 0.55,
    thinking: false,
    toolCallBudget: 12,
    maxIterations: 6,
    timeoutSeconds: 120,
    memoryLimit: 5,
  },
  file_analysis: {
    profile: 'file_analysis',
    label: 'Читання й аналіз файлів',
    contextWindow: 8192,
    maxOutputTokens: 1280,
    temperature: 0.25,
    thinking: false,
    toolCallBudget: 18,
    maxIterations: 8,
    timeoutSeconds: 150,
    memoryLimit: 6,
  },
  simple_code: {
    profile: 'simple_code',
    label: 'Проста генерація коду',
    contextWindow: 8192,
    maxOutputTokens: 1536,
    temperature: 0.25,
    thinking: false,
    toolCallBudget: 24,
    maxIterations: 10,
    timeoutSeconds: 180,
    memoryLimit: 6,
  },
  complex_diagnostics: {
    profile: 'complex_diagnostics',
    label: 'Складна діагностика',
    contextWindow: 12288,
    maxOutputTokens: 2048,
    temperature: 0.2,
    thinking: true,
    toolCallBudget: 40,
    maxIterations: 14,
    timeoutSeconds: 240,
    memoryLimit: 8,
  },
  architecture_planning: {
    profile: 'architecture_planning',
    label: 'Архітектурне планування',
    contextWindow: 12288,
    maxOutputTokens: 2048,
    temperature: 0.3,
    thinking: true,
    toolCallBudget: 20,
    maxIterations: 8,
    timeoutSeconds: 210,
    memoryLimit: 10,
  },
  refactoring: {
    profile: 'refactoring',
    label: 'Рефакторинг кількох файлів',
    contextWindow: 12288,
    maxOutputTokens: 2048,
    temperature: 0.2,
    thinking: true,
    toolCallBudget: 36,
    maxIterations: 14,
    timeoutSeconds: 240,
    memoryLimit: 8,
  },
  tool_execution: {
    profile: 'tool_execution',
    label: 'Виконання інструментів і команд',
    contextWindow: 6144,
    maxOutputTokens: 1024,
    temperature: 0.15,
    thinking: false,
    toolCallBudget: 24,
    maxIterations: 10,
    timeoutSeconds: 150,
    memoryLimit: 4,
  },
  final_verification: {
    profile: 'final_verification',
    label: 'Фінальна верифікація',
    contextWindow: 8192,
    maxOutputTokens: 1536,
    temperature: 0.15,
    thinking: true,
    toolCallBudget: 20,
    maxIterations: 8,
    timeoutSeconds: 180,
    memoryLimit: 6,
  },
  autonomous_reflection: {
    profile: 'autonomous_reflection',
    label: 'Автономна рефлексія',
    contextWindow: 6144,
    maxOutputTokens: 512,
    temperature: 0.35,
    thinking: false,
    toolCallBudget: 4,
    maxIterations: 4,
    timeoutSeconds: 90,
    memoryLimit: 6,
  },
  memory_consolidation: {
    profile: 'memory_consolidation',
    label: 'Консолідація пам’яті',
    contextWindow: 4096,
    maxOutputTokens: 512,
    temperature: 0.2,
    thinking: false,
    toolCallBudget: 2,
    maxIterations: 2,
    timeoutSeconds: 60,
    memoryLimit: 8,
  },
};

export const CONTEXT_STEPS = [2048, 4096, 6144, 8192, 12288, 16384, 24576, 32768, 49152, 65536];
export const MAX_ESCALATIONS_PER_STAGE = 2;

export function profileLabel(profile: TaskProfileKind): string {
  return CALIBRATED_PROFILES[profile].label;
}

export function stepContextUp(current: number, ceiling: number): number {
  for (const step of CONTEXT_STEPS) {
    if (step > current && step <= ceiling) return step;
  }
  return Math.min(ceiling, Math.max(current, 2048));
}

export function stepContextDown(current: number, floor: number): number {
  const reversed = [...CONTEXT_STEPS].reverse();
  for (const step of reversed) {
    if (step < current && step >= floor) return step;
  }
  return Math.max(floor, Math.min(current, ceilingFallback(floor, current)));
}

function ceilingFallback(floor: number, current: number): number {
  return current >= floor ? floor : current;
}

export function snapContextToSteps(value: number, floor: number, ceiling: number): number {
  const clamped = Math.max(floor, Math.min(ceiling, value));
  for (const step of CONTEXT_STEPS) {
    if (step >= clamped && step <= ceiling) return Math.max(floor, step);
  }
  return Math.max(floor, Math.min(ceiling, clamped));
}

export function effectiveAdaptiveBounds(settings: Settings, isBackground = false) {
  const rawMinCtx = Math.min(settings.minContext, settings.maxContext);
  const rawMaxCtx = Math.max(settings.minContext, settings.maxContext);
  const legacyTightContext =
    !isBackground &&
    settings.context < 8192 &&
    settings.minContext === 4096 &&
    settings.maxContext === 16384;
  const legacyTightTokens =
    !isBackground &&
    settings.tokens < 1536 &&
    settings.maxOutputPerCall === 2048;
  const legacyDeterministicTemp =
    !isBackground &&
    settings.temperature === 0 &&
    settings.minTemperature === 0.1 &&
    settings.maxTemperature === 0.75;

  let minContext = legacyTightContext ? Math.min(rawMinCtx, settings.context) : rawMinCtx;
  let maxContext = legacyTightContext ? Math.max(2048, settings.context) : rawMaxCtx;
  if (isBackground) {
    maxContext = Math.min(maxContext, settings.backgroundMaxContext);
    minContext = Math.min(minContext, maxContext);
  }
  const maxOutput = isBackground
    ? Math.min(settings.maxOutputPerCall, settings.backgroundTokens)
    : legacyTightTokens
      ? settings.tokens
      : settings.maxOutputPerCall;
  const minTemp = legacyDeterministicTemp ? 0 : Math.min(settings.minTemperature, settings.maxTemperature);
  const maxTemp = legacyDeterministicTemp ? 0 : Math.max(settings.minTemperature, settings.maxTemperature);
  const maxToolCalls = isBackground
    ? Math.min(settings.maxToolCalls, settings.backgroundMaxCallsPerCycle * 4)
    : settings.maxToolCalls;
  const maxIterations = isBackground
    ? Math.min(settings.maxIterations, settings.backgroundMaxCallsPerCycle)
    : settings.maxIterations;

  return {
    minContext,
    maxContext,
    maxOutput,
    minTemperature: minTemp,
    maxTemperature: maxTemp,
    maxToolCalls,
    maxIterations,
    maxTaskSeconds: settings.maxTaskSeconds,
  };
}

export function classifyTaskProfile(
  text: string,
  options: {
    hasWorkspace?: boolean;
    fileCount?: number;
    isStage?: boolean;
    isCodingWorkspace?: boolean;
    isVerification?: boolean;
    isPlanning?: boolean;
    isBackground?: boolean;
    isMemoryConsolidation?: boolean;
  } = {},
): TaskProfileKind {
  if (options.isMemoryConsolidation) return 'memory_consolidation';
  if (options.isBackground) return 'autonomous_reflection';
  if (options.isVerification) return 'final_verification';
  if (options.isPlanning) return 'architecture_planning';

  const normalized = text.toLowerCase();
  const hasDiagnosticHints =
    /\b(bug|debug|diagnos|stacktrace|traceback|crash|failing|regression|root cause|fix error)\b/.test(normalized) ||
    /(діагност|помилк|збій|несправно|баг|виправ.*помил|трасуван|причин.*збою)/.test(normalized);
  if (hasDiagnosticHints) return 'complex_diagnostics';

  const hasRefactorHints =
    /\b(refactor|migrate|restructure|rename across|multiple files|cross-file)\b/.test(normalized) ||
    /(рефактор|перенес|перейменуй|кілька файл|багатьох файл|міграц|перебуду)/.test(normalized);
  if (hasRefactorHints) return 'refactoring';

  const hasArchitectureHints =
    /\b(architect|design|plan|roadmap|decompose|breakdown|strategy)\b/.test(normalized) ||
    /(архітектур|спроекту|спроєкту|сплануй|декомпоз|етапи|стратегі)/.test(normalized);
  if (hasArchitectureHints) return 'architecture_planning';

  const hasVerificationHints =
    /\b(verify|verification|acceptance|check all|audit complete)\b/.test(normalized) ||
    /(вериф|перевір.*критер|приймал|підтверд.*результат)/.test(normalized);
  if (hasVerificationHints) return 'final_verification';

  const hasToolHints =
    /\b(git|commit|status|npm|build|test|terminal|shell|command|run|launch|screenshot|browser)\b/.test(normalized) ||
    /(гіт|коміт|термінал|команд|запусти|збілд|тест|браузер|скріншот|перевір стан)/.test(normalized);
  const asksForImplementation = /\b(write code|create files?|implement|add (?:a |the )?(?:test|component|function))\b/u.test(normalized) ||
    /(реаліз|створи|напиши|відредагуй|додай|внеси зміни)/u.test(normalized);
  if (hasToolHints && !asksForImplementation) {
    return 'tool_execution';
  }

  const hasFileAnalysisHints =
    /\b(read|inspect|analyze|audit|review|summarize|explain file|compare)\b/.test(normalized) ||
    /(прочитай|дослід|проаналіз|огляд|поясни файл|порівняй|перевір файл)/.test(normalized);
  if (!asksForImplementation && (hasFileAnalysisHints || (options.fileCount ?? 0) >= 3)) return 'file_analysis';

  const hasCodeDomainHints =
    /\b(function|component|script|helper|patch|code|file|class|module|sql|html|css|scss|json|typescript|javascript|python)\b/u.test(normalized) ||
    /(функці|компонент|скрипт|код|файл|патч|клас|модуль|алгоритм|регекс|\.(?:ts|tsx|js|jsx|py|scss|css|html|json)\b)/u.test(normalized);
  const hasSimpleCodeHints =
    (Boolean(options.hasWorkspace) || hasCodeDomainHints) && (
      /\b(create|write|implement|function|component|script|helper|patch|edit|add)\b/u.test(normalized) ||
      /(створи|напиши|реалізуй|функці|компонент|скрипт|додай|зміни файл|відредагуй)/u.test(normalized)
    );
  if (hasSimpleCodeHints) return 'simple_code';

  return options.isStage ? (options.isCodingWorkspace ? 'simple_code' : 'tool_execution') : 'chat';
}

export interface ResolveAdaptiveInput {
  settings: Settings;
  profile?: TaskProfileKind;
  proposal?: SubtaskAdaptiveProposal | null;
  capabilities?: ModelCapabilities | null;
  resources?: ResourceSnapshot | null;
  estimatedPromptTokens?: number;
  previousParams?: ResolvedCallParams | null;
  isBackground?: boolean;
  skillsHint?: string[];
  filesHint?: string[];
  reason?: string;
}

export function resolveAdaptiveParams(input: ResolveAdaptiveInput): ResolvedCallParams {
  const { settings, capabilities, resources, previousParams, isBackground } = input;
  const bounds = effectiveAdaptiveBounds(settings, isBackground);
  const clampedFields: string[] = [];
  const reasons: string[] = [];
  let vramAdjusted = false;

  if (settings.adaptiveMode === 'manual') {
    const manualContext = Math.max(2048, Math.min(capabilities?.contextLength ?? 65536, isBackground ? Math.min(settings.context, settings.backgroundMaxContext) : settings.context));
    const manualOutput = isBackground ? Math.min(settings.tokens, settings.backgroundTokens) : settings.tokens;
    const requestedThinking = settings.thinkingMode === 'on' ? true : settings.thinkingMode === 'off' ? false : settings.thinking;
    const thinking = capabilities && !capabilities.thinkingSupported ? false : requestedThinking;
    if (requestedThinking && capabilities && !capabilities.thinkingSupported) {
      clampedFields.push('thinking');
      reasons.push('Thinking вимкнено: модель не підтримує thinking за даними Ollama');
    }
    return {
      profile: input.profile ?? input.proposal?.profile ?? 'chat',
      contextWindow: manualContext,
      maxOutputTokens: manualOutput,
      temperature: settings.temperature,
      thinking,
      toolCallBudget: bounds.maxToolCalls,
      maxIterations: bounds.maxIterations,
      timeoutSeconds: bounds.maxTaskSeconds,
      recommendedSkills: input.skillsHint ?? input.proposal?.recommendedSkills ?? [],
      memoryLimit: 6,
      requiredFiles: input.filesHint ?? input.proposal?.requiredFiles ?? [],
      mode: 'manual',
      reason: reasons.length ? reasons.join('; ') : 'Ручний режим параметрів користувача',
      escalations: previousParams?.escalations ?? 0,
      clampedFields,
      vramAdjusted: false,
    };
  }

  const chosenProfile = input.proposal?.profile ?? input.profile ?? 'chat';
  const preset = CALIBRATED_PROFILES[chosenProfile];
  reasons.push(`Профіль: ${preset.label}`);
  if (input.reason) reasons.push(input.reason);
  if (input.proposal?.reason) reasons.push(input.proposal.reason);

  const resourceFactor = settings.adaptiveMode === 'economy' ? 0.75 : settings.adaptiveMode === 'performance' ? 1.5 : 1;
  const outputDefault = Math.round(preset.maxOutputTokens * resourceFactor);
  let contextWindow = input.proposal?.contextWindow ?? Math.round(preset.contextWindow * resourceFactor);
  if (input.estimatedPromptTokens && input.estimatedPromptTokens > 0) {
    const needed = input.estimatedPromptTokens + (input.proposal?.maxOutputTokens ?? outputDefault) + 1024;
    if (needed > contextWindow) {
      contextWindow = snapContextToSteps(needed, bounds.minContext, bounds.maxContext);
      reasons.push(`Контекст піднято під оцінку промпта (~${input.estimatedPromptTokens} ток.)`);
    }
  }

  const maxModelCtx = capabilities?.contextLength ? Math.min(bounds.maxContext, capabilities.contextLength) : bounds.maxContext;
  if (contextWindow > maxModelCtx) {
    contextWindow = snapContextToSteps(maxModelCtx, bounds.minContext, maxModelCtx);
    clampedFields.push('contextWindow');
  }
  if (contextWindow < bounds.minContext) {
    contextWindow = bounds.minContext;
    clampedFields.push('contextWindow');
  }
  contextWindow = snapContextToSteps(contextWindow, bounds.minContext, maxModelCtx);

  if (previousParams && previousParams.contextWindow > contextWindow) {
    const delta = previousParams.contextWindow - contextWindow;
    if (delta <= 4096 && previousParams.contextWindow <= maxModelCtx) {
      contextWindow = previousParams.contextWindow;
      reasons.push('Збережено попередній num_ctx (гістерезис без зайвого перезавантаження)');
    }
  }

  let maxOutputTokens = input.proposal?.maxOutputTokens ?? outputDefault;
  if (maxOutputTokens > bounds.maxOutput) {
    maxOutputTokens = bounds.maxOutput;
    clampedFields.push('maxOutputTokens');
  }
  maxOutputTokens = Math.max(128, Math.min(bounds.maxOutput, maxOutputTokens));

  let temperature = input.proposal?.temperature ?? preset.temperature;
  if (temperature < bounds.minTemperature) {
    temperature = bounds.minTemperature;
    clampedFields.push('temperature');
  }
  if (temperature > bounds.maxTemperature) {
    temperature = bounds.maxTemperature;
    clampedFields.push('temperature');
  }
  temperature = Math.round(temperature * 100) / 100;

  let thinking = input.proposal?.thinking ?? preset.thinking;
  if (settings.thinkingMode === 'on') thinking = true;
  if (settings.thinkingMode === 'off') thinking = false;
  if (capabilities && !capabilities.thinkingSupported) {
    if (thinking) clampedFields.push('thinking');
    thinking = false;
  } else if (settings.thinkingMode === 'auto') {
    const legacyNoThinking = settings.context < 8192 && settings.tokens < 1536 && !settings.thinking;
    if (!capabilities || contextWindow <= 4096 || maxOutputTokens < 1024 || legacyNoThinking) {
      thinking = false;
    }
  }

  if (resources) {
    const unreliableVramWhenActive = resources.vramSource === 'unavailable' && resources.runningModels.length > 0;
    if ((!resources.online || unreliableVramWhenActive) && contextWindow > 8192) {
      contextWindow = Math.max(bounds.minContext, Math.min(8192, maxModelCtx));
      vramAdjusted = true;
      clampedFields.push('contextWindow');
      reasons.push('Консервативний контекст ≤ 8192: надійне живе вимірювання VRAM недоступне');
    } else if (resources.vramUsedMb !== null) {
      const overSoftwareBudget = resources.vramUsedMb > settings.vramBudgetMb;
      const unwantedOffload = !settings.allowCpuOffload && resources.cpuOffloadBytes !== null && resources.cpuOffloadBytes > 128 * 1024 * 1024;
      if (overSoftwareBudget || unwantedOffload) {
        const reduced = stepContextDown(contextWindow, bounds.minContext);
        if (reduced < contextWindow) {
          contextWindow = reduced;
          vramAdjusted = true;
          clampedFields.push('contextWindow');
        }
        if (thinking && settings.thinkingMode === 'auto') {
          thinking = false;
          vramAdjusted = true;
        }
        reasons.push(
          unwantedOffload
            ? 'Знижено навантаження через CPU offload поза межами VRAM'
            : `Знижено параметри під програмний орієнтир VRAM (${resources.vramUsedMb}/${settings.vramBudgetMb} МБ)`,
        );
      }
    }
  }

  let toolCallBudget = input.proposal?.toolCallBudget ?? preset.toolCallBudget;
  if (toolCallBudget > bounds.maxToolCalls) {
    toolCallBudget = bounds.maxToolCalls;
    clampedFields.push('toolCallBudget');
  }
  toolCallBudget = Math.max(1, toolCallBudget);

  let maxIterations = input.proposal?.maxIterations ?? Math.ceil(preset.maxIterations * resourceFactor);
  if (maxIterations > bounds.maxIterations) {
    maxIterations = bounds.maxIterations;
    clampedFields.push('maxIterations');
  }
  maxIterations = Math.max(1, maxIterations);

  let timeoutSeconds = input.proposal?.timeoutSeconds ?? preset.timeoutSeconds;
  if (timeoutSeconds > bounds.maxTaskSeconds) {
    timeoutSeconds = bounds.maxTaskSeconds;
    clampedFields.push('timeoutSeconds');
  }
  timeoutSeconds = Math.max(15, timeoutSeconds);

  const recommendedSkills = Array.from(new Set([...(input.skillsHint ?? []), ...(input.proposal?.recommendedSkills ?? [])]));
  const requiredFiles = Array.from(new Set([...(input.filesHint ?? []), ...(input.proposal?.requiredFiles ?? [])]));
  const memoryLimit = Math.max(0, Math.min(24, input.proposal?.memoryLimit ?? preset.memoryLimit));

  return {
    profile: chosenProfile,
    contextWindow,
    maxOutputTokens,
    temperature,
    thinking,
    toolCallBudget,
    maxIterations,
    timeoutSeconds,
    recommendedSkills,
    memoryLimit,
    requiredFiles,
    mode: settings.adaptiveMode,
    reason: reasons.join('; '),
    escalations: previousParams?.escalations ?? 0,
    clampedFields: Array.from(new Set(clampedFields)),
    vramAdjusted,
  };
}

export type EscalationTrigger = 'truncated' | 'context_pressure' | 'retry' | 'progress';

export interface EscalationDecision {
  action: 'escalated' | 'split_or_checkpoint' | 'unchanged' | 'blocked_side_effect';
  params: ResolvedCallParams;
  reason: string;
  event?: ParameterChangeEvent;
}

export function escalateAdaptiveParams(input: {
  current: ResolvedCallParams;
  settings: Settings;
  trigger: EscalationTrigger;
  capabilities?: ModelCapabilities | null;
  resources?: ResourceSnapshot | null;
  canRetrySafely?: boolean;
  stageId?: string;
  iteration?: number;
  isBackground?: boolean;
}): EscalationDecision {
  const { current, settings, trigger, capabilities, resources } = input;
  if (trigger === 'retry' && input.canRetrySafely === false) {
    return {
      action: 'blocked_side_effect',
      params: current,
      reason: 'Автоматичний повтор і ескалація заблоковані через ризик невідомого побічного ефекту',
    };
  }
  if (settings.adaptiveMode === 'manual') {
    return {
      action: trigger === 'context_pressure' ? 'split_or_checkpoint' : 'unchanged',
      params: current,
      reason: 'Ручний режим: автоматична зміна параметрів вимкнена користувачем',
    };
  }

  const bounds = effectiveAdaptiveBounds(settings, input.isBackground);
  const maxCtx = capabilities?.contextLength ? Math.min(bounds.maxContext, capabilities.contextLength) : bounds.maxContext;
  const vramTight =
    resources?.vramUsedMb !== null &&
    resources?.vramUsedMb !== undefined &&
    (resources.vramUsedMb >= settings.vramBudgetMb || (!settings.allowCpuOffload && (resources.cpuOffloadBytes ?? 0) > 128 * 1024 * 1024));

  if (current.escalations >= MAX_ESCALATIONS_PER_STAGE) {
    if (trigger === 'context_pressure' || (trigger === 'truncated' && current.contextWindow >= maxCtx)) {
      return {
        action: 'split_or_checkpoint',
        params: current,
        reason: 'Досягнуто ліміт автоескалацій — потрібен чекпойнт або розбиття підзадачі',
      };
    }
    return {
      action: 'unchanged',
      params: current,
      reason: `Досягнуто максимум автоматичних ескалацій (${MAX_ESCALATIONS_PER_STAGE})`,
    };
  }

  let nextContext = current.contextWindow;
  let nextOutput = current.maxOutputTokens;
  let nextTemp = current.temperature;
  let nextThinking = current.thinking;
  let nextIterations = current.maxIterations;
  const changes: string[] = [];

  if (trigger === 'truncated') {
    if (current.maxOutputTokens < bounds.maxOutput) {
      nextOutput = Math.min(bounds.maxOutput, Math.max(current.maxOutputTokens + 512, Math.round(current.maxOutputTokens * 1.5)));
      changes.push(`num_predict ${current.maxOutputTokens} -> ${nextOutput}`);
    } else if (current.thinking && settings.thinkingMode === 'auto') {
      nextThinking = false;
      changes.push('thinking вимкнено після обрізання на верхній межі генерації');
    }
    if (!vramTight && current.contextWindow < maxCtx && current.maxOutputTokens >= bounds.maxOutput * 0.75) {
      nextContext = stepContextUp(current.contextWindow, maxCtx);
      if (nextContext > current.contextWindow) changes.push(`num_ctx ${current.contextWindow} -> ${nextContext}`);
    }
    if (!changes.length && current.contextWindow >= maxCtx) {
      return {
        action: 'split_or_checkpoint',
        params: current,
        reason: 'Відповідь обрізана на верхній межі генерації та контексту — потрібен чекпойнт або розбиття етапу',
      };
    }
  } else if (trigger === 'context_pressure') {
    if (!vramTight && current.contextWindow < maxCtx) {
      nextContext = stepContextUp(current.contextWindow, maxCtx);
      if (nextContext > current.contextWindow) changes.push(`num_ctx ${current.contextWindow} -> ${nextContext}`);
    }
    if (nextContext === current.contextWindow) {
      return {
        action: 'split_or_checkpoint',
        params: current,
        reason: vramTight
          ? 'Тиск контексту при досягнутому орієнтирі VRAM — зберігається чекпойнт і звужується етап'
          : `Досягнуто максимального контексту (${maxCtx}) — потрібне збереження чекпойнту або розбиття`,
      };
    }
  } else if (trigger === 'retry') {
    if (!vramTight && current.contextWindow < maxCtx) {
      nextContext = stepContextUp(current.contextWindow, maxCtx);
      if (nextContext > current.contextWindow) changes.push(`num_ctx ${current.contextWindow} -> ${nextContext}`);
    }
    if (
      settings.thinkingMode === 'auto' &&
      capabilities?.thinkingSupported &&
      !current.thinking &&
      !vramTight &&
      nextContext >= 6144 &&
      current.maxOutputTokens >= 1024
    ) {
      nextThinking = true;
      changes.push('thinking увімкнено');
    }
    const cooler = Math.max(bounds.minTemperature, Math.round((current.temperature - 0.1) * 100) / 100);
    if (cooler < current.temperature) {
      nextTemp = cooler;
      changes.push(`temperature ${current.temperature} -> ${nextTemp}`);
    }
    if (current.maxOutputTokens < bounds.maxOutput) {
      nextOutput = Math.min(bounds.maxOutput, current.maxOutputTokens + 512);
      if (nextOutput > current.maxOutputTokens) changes.push(`num_predict ${current.maxOutputTokens} -> ${nextOutput}`);
    }
  }

  if (trigger === 'progress' && current.maxIterations < bounds.maxIterations) {
    nextIterations = Math.min(bounds.maxIterations, current.maxIterations + Math.max(2, Math.ceil(current.maxIterations / 3)));
    changes.push('Ітерації ' + current.maxIterations + ' → ' + nextIterations + ' після нових результатів');
  }

  if (changes.length === 0) {
    return {
      action: 'unchanged',
      params: current,
      reason: 'Подальше підняття параметрів обмежене межами користувача або ресурсами',
    };
  }

  const nextParams: ResolvedCallParams = {
    ...current,
    contextWindow: nextContext,
    maxOutputTokens: nextOutput,
    temperature: nextTemp,
    thinking: nextThinking,
    maxIterations: nextIterations,
    escalations: current.escalations + 1,
    reason: `Автоадаптація (${trigger}): ${changes.join(', ')}`,
  };
  const event: ParameterChangeEvent = {
    at: Date.now(),
    stageId: input.stageId,
    profile: current.profile,
    iteration: input.iteration ?? 0,
    reason: nextParams.reason,
    from: {
      contextWindow: current.contextWindow,
      maxOutputTokens: current.maxOutputTokens,
      temperature: current.temperature,
      thinking: current.thinking,
      maxIterations: current.maxIterations,
      toolCallBudget: current.toolCallBudget,
    },
    to: {
      contextWindow: nextParams.contextWindow,
      maxOutputTokens: nextParams.maxOutputTokens,
      temperature: nextParams.temperature,
      thinking: nextParams.thinking,
      maxIterations: nextParams.maxIterations,
      toolCallBudget: nextParams.toolCallBudget,
    },
  };
  return {
    action: 'escalated',
    params: nextParams,
    reason: nextParams.reason,
    event,
  };
}
