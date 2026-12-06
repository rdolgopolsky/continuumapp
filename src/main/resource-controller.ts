import type {
  CalibrationPresetName,
  HardwareProfile,
  HardwareTelemetry,
  ModelCapabilities,
  ModelCompatibility,
  ModelInventoryItem,
  ModelPerformanceProfile,
  ResolvedCallParams,
  ResourceDecision,
  Settings,
  SubtaskAdaptiveProposal,
  TaskProfileKind,
} from '../contracts';
import { resolveAdaptiveParams, snapContextToSteps, stepContextDown } from './adaptive-params';
import { telemetryToResourceSnapshot } from './resources';
import type { ResourceSnapshot } from './resources';

export interface ResourceControllerInput {
  settings: Settings;
  modelName: string;
  taskProfile?: TaskProfileKind;
  proposal?: SubtaskAdaptiveProposal | null;
  inventoryItem?: ModelInventoryItem | null;
  capabilities?: ModelCapabilities | null;
  compatibility?: ModelCompatibility | null;
  performanceProfile?: ModelPerformanceProfile | null;
  hardware?: HardwareProfile | null;
  telemetry?: HardwareTelemetry | null;
  resources?: ResourceSnapshot | null;
  estimatedPromptTokens?: number;
  previousParams?: ResolvedCallParams | null;
  isBackground?: boolean;
  skillsHint?: string[];
  filesHint?: string[];
  reason?: string;
}

export interface ResourceControllerOutput {
  params: ResolvedCallParams;
  decision: ResourceDecision;
  keepAliveSeconds: number;
}

function selectPresetForMode(
  mode: Settings['adaptiveMode'],
  taskProfile: TaskProfileKind,
  estimatedPromptTokens: number | undefined,
): CalibrationPresetName | 'manual' {
  if (mode === 'manual') return 'manual';
  if (mode === 'economy') return 'compact';
  if (mode === 'performance') {
    if (taskProfile === 'chat' && (estimatedPromptTokens ?? 0) < 2500) return 'extended';
    return 'performance';
  }
  if (
    taskProfile === 'architecture_planning' ||
    taskProfile === 'complex_diagnostics' ||
    taskProfile === 'refactoring' ||
    (estimatedPromptTokens ?? 0) > 6500
  ) {
    return 'extended';
  }
  if (taskProfile === 'autonomous_reflection' || taskProfile === 'memory_consolidation') {
    return 'compact';
  }
  return 'balanced';
}

export class IntelligentResourceController {
  decide(input: ResourceControllerInput): ResourceControllerOutput {
    const {
      settings,
      modelName,
      inventoryItem,
      compatibility,
      performanceProfile,
      telemetry,
      isBackground,
    } = input;

    const taskProfile = input.taskProfile ?? input.proposal?.profile ?? 'chat';
    const effectiveCapabilities: ModelCapabilities | null = input.capabilities ?? (inventoryItem ? {
      name: inventoryItem.name,
      capabilities: inventoryItem.capabilities.raw,
      thinkingSupported: inventoryItem.capabilities.thinking,
      toolsSupported: inventoryItem.capabilities.source === 'unknown' ? false : inventoryItem.capabilities.tools,
      contextLength: inventoryItem.maxContextLength,
      parameterSize: inventoryItem.parameterSize,
      quantization: inventoryItem.quantization,
      family: inventoryItem.family,
    } : null);

    const resourcesSnapshot: ResourceSnapshot | null = input.resources ?? (telemetry ? telemetryToResourceSnapshot(telemetry) : null);
    const chosenPresetName = selectPresetForMode(settings.adaptiveMode, taskProfile, input.estimatedPromptTokens);
    const presetConfig = chosenPresetName !== 'manual'
      ? performanceProfile?.recommendedConfigurations?.[chosenPresetName]
      : undefined;

    const reasons: string[] = [];
    let effectiveProposal = input.proposal ? { ...input.proposal } : undefined;

    if (presetConfig && settings.adaptiveMode !== 'manual' && !effectiveProposal?.contextWindow) {
      effectiveProposal = {
        ...effectiveProposal,
        profile: taskProfile,
        contextWindow: presetConfig.numCtx,
        maxOutputTokens: Math.max(effectiveProposal?.maxOutputTokens ?? 0, presetConfig.numPredict),
        thinking: effectiveProposal?.thinking ?? presetConfig.thinking,
        reason: `Пресет ${chosenPresetName}${performanceProfile?.state === 'calibrated' ? ' (відкалібровано)' : ' (оцінка)'}`,
      };
      reasons.push(effectiveProposal.reason!);
    }

    const baseParams = resolveAdaptiveParams({
      settings,
      profile: taskProfile,
      proposal: effectiveProposal,
      capabilities: effectiveCapabilities,
      resources: resourcesSnapshot,
      estimatedPromptTokens: input.estimatedPromptTokens,
      previousParams: input.previousParams,
      isBackground,
      skillsHint: input.skillsHint,
      filesHint: input.filesHint,
      reason: input.reason,
    });

    let numCtx = baseParams.contextWindow;
    let numPredict = baseParams.maxOutputTokens;
    let thinking = baseParams.thinking;
    const clampedFields = [...baseParams.clampedFields];
    let hardwareLimited = baseParams.vramAdjusted;

    if (settings.adaptiveMode !== 'manual') {
      const hardwareCap = performanceProfile?.state === 'calibrated' && performanceProfile.maxVerifiedContext
        ? performanceProfile.maxVerifiedContext
        : compatibility?.recommendedMaxContext;

      if (hardwareCap && numCtx > hardwareCap) {
        numCtx = snapContextToSteps(hardwareCap, 2048, hardwareCap);
        clampedFields.push('contextWindow');
        hardwareLimited = true;
        reasons.push(`Контекст обмежено до ${numCtx} через оцінку/калібрування апаратних ресурсів`);
      }

      if (telemetry) {
        const freeRamMb = Math.round(telemetry.ramFreeBytes / (1024 * 1024));
        if (freeRamMb < 2048 && numCtx > 4096) {
          numCtx = Math.min(8192, stepContextDown(numCtx, 4096));
          thinking = false;
          hardwareLimited = true;
          clampedFields.push('contextWindow', 'thinking');
          reasons.push(`Низький залишок RAM (${freeRamMb} МБ): контекст знижено до ${numCtx}`);
        }
        if (telemetry.vramTotalBytes && telemetry.vramUsedBytes) {
          const freeVramRatio = (telemetry.vramTotalBytes - telemetry.vramUsedBytes) / telemetry.vramTotalBytes;
          if (freeVramRatio < 0.08 && numCtx > 8192) {
            numCtx = stepContextDown(numCtx, 4096);
            hardwareLimited = true;
            clampedFields.push('contextWindow');
            reasons.push('Високе завантаження VRAM: знижено крок контексту для стабільності');
          }
        }
      }

      if (effectiveCapabilities && !effectiveCapabilities.thinkingSupported && thinking) {
        thinking = false;
        clampedFields.push('thinking');
        reasons.push('Thinking вимкнено: модель не декларує підтримку');
      }
    }

    const keepAliveSeconds = settings.adaptiveMode === 'manual'
      ? settings.keepAlive
      : presetConfig?.keepAliveSeconds ?? (settings.keepModelWarm ? 300 : 60);

    const uniqueClamped = Array.from(new Set(clampedFields));
    const finalReasons = reasons.length ? reasons : [baseParams.reason];

    const params: ResolvedCallParams = {
      ...baseParams,
      contextWindow: numCtx,
      maxOutputTokens: numPredict,
      thinking,
      clampedFields: uniqueClamped,
      vramAdjusted: hardwareLimited,
      reason: finalReasons.join('; '),
    };

    const decision: ResourceDecision = {
      modelName,
      mode: settings.adaptiveMode,
      profile: taskProfile,
      numCtx,
      numPredict,
      temperature: params.temperature,
      thinking,
      keepAliveSeconds,
      presetUsed: chosenPresetName === 'manual'
        ? 'manual'
        : performanceProfile?.state === 'calibrated' && presetConfig
          ? chosenPresetName
          : 'estimated',
      reasons: finalReasons,
      clampedFields: uniqueClamped,
      hardwareLimited,
      timestamp: Date.now(),
    };

    return { params, decision, keepAliveSeconds };
  }
}
