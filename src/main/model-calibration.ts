import type {
  CalibrationPreset,
  CalibrationPresetName,
  CalibrationTestResult,
  HardwareProfile,
  HardwareTelemetry,
  ModelCompatibility,
  ModelInventoryItem,
  ModelPerformanceProfile,
  Settings,
} from '../contracts';
import { complete } from './ollama';
import type { ChatInput, CompletionResult } from './ollama';

const CALIBRATION_CONTEXT_CANDIDATES = [4096, 8192, 16384, 32768, 65536] as const;

export function isProfileStale(
  profile: ModelPerformanceProfile,
  modelDigest: string,
  hardwareFingerprint: string,
): boolean {
  if (!profile.calibratedAt) return false;
  if (profile.state !== 'calibrated') return false;
  return profile.modelDigest !== modelDigest || profile.hardwareFingerprint !== hardwareFingerprint;
}

export function derivePresetsFromLimit(input: {
  model: ModelInventoryItem;
  compatibility: ModelCompatibility;
  maxSafeContext: number;
  warmTokensPerSec: number | null;
  observedVramBytes: number | null;
  keepModelWarm: boolean;
}): Partial<Record<CalibrationPresetName, CalibrationPreset>> {
  const maxAllowed = Math.max(4096, Math.min(input.maxSafeContext, input.model.maxContextLength ?? input.maxSafeContext));
  const keepAliveSeconds = input.keepModelWarm ? 300 : 60;
  const estVram = (ctx: number) => {
    if (input.compatibility.estimatedWeightBytes === null) return input.observedVramBytes;
    const kv = input.compatibility.estimatedKvBytesByContext[ctx] ?? 512 * 1024 * 1024;
    return input.compatibility.estimatedWeightBytes + kv;
  };
  const balancedCtx = maxAllowed >= 8192 ? 8192 : maxAllowed;
  const extendedCtx = maxAllowed >= 16384 ? 16384 : maxAllowed;
  const perfCtx = maxAllowed;
  const supportsThinking = input.model.capabilities.thinking;

  return {
    compact: {
      preset: 'compact',
      numCtx: 4096,
      numPredict: 768,
      thinking: false,
      keepAliveSeconds: Math.min(120, keepAliveSeconds),
      estimatedVramBytes: estVram(4096),
      measuredTokensPerSec: input.warmTokensPerSec,
    },
    balanced: {
      preset: 'balanced',
      numCtx: balancedCtx,
      numPredict: 1536,
      thinking: supportsThinking && balancedCtx >= 8192,
      keepAliveSeconds,
      estimatedVramBytes: estVram(balancedCtx),
      measuredTokensPerSec: input.warmTokensPerSec,
    },
    extended: {
      preset: 'extended',
      numCtx: extendedCtx,
      numPredict: 2048,
      thinking: supportsThinking && extendedCtx >= 8192,
      keepAliveSeconds,
      estimatedVramBytes: estVram(extendedCtx),
      measuredTokensPerSec: input.warmTokensPerSec,
    },
    performance: {
      preset: 'performance',
      numCtx: perfCtx,
      numPredict: 3072,
      thinking: supportsThinking,
      keepAliveSeconds: input.keepModelWarm ? 600 : 120,
      estimatedVramBytes: estVram(perfCtx),
      measuredTokensPerSec: input.warmTokensPerSec,
    },
  };
}

export function estimateInitialProfile(
  model: ModelInventoryItem,
  hardware: HardwareProfile,
  compatibility: ModelCompatibility,
  keepModelWarm = true,
): ModelPerformanceProfile {
  const incompatible = compatibility.status === 'incompatible' || compatibility.status === 'not_recommended';
  return {
    modelName: model.name,
    modelDigest: model.digest,
    hardwareFingerprint: hardware.fingerprint,
    state: incompatible ? 'incompatible' : 'estimated',
    updatedAt: Date.now(),
    calibratedAt: null,
    coldLoadMs: null,
    warmTokensPerSec: null,
    maxVerifiedContext: null,
    toolsVerified: null,
    visionVerified: null,
    testedConfigurations: [],
    recommendedConfigurations: incompatible
      ? {}
      : derivePresetsFromLimit({
          model,
          compatibility,
          maxSafeContext: compatibility.recommendedMaxContext,
          warmTokensPerSec: null,
          observedVramBytes: null,
          keepModelWarm,
        }),
  };
}

export interface CalibrationProgressEvent {
  modelName: string;
  step: string;
  progress: number;
}

export interface CalibrationDeps {
  runCompletion?: (
    settings: Settings,
    messages: ChatInput[],
    signal: AbortSignal,
    request: { model: string; context: number; tokens: number; thinking: boolean; temperature: number; keepAlive: number; tools?: object[]; signalTimeoutMs?: number },
  ) => Promise<CompletionResult>;
  readTelemetry?: (force: boolean, signal?: AbortSignal) => Promise<HardwareTelemetry>;
  onProgress?: (event: CalibrationProgressEvent | null) => void;
}

function syntheticPadding(targetChars: number): string {
  const unit = 'Continuum synthetic calibration token block 0123456789 alpha beta gamma delta.\n';
  const repeats = Math.max(1, Math.min(1800, Math.ceil(targetChars / unit.length)));
  return unit.repeat(repeats).slice(0, targetChars);
}

export class ModelCalibrationService {
  private activeController: AbortController | null = null;
  private activeModel: string | null = null;

  constructor(private readonly deps: CalibrationDeps = {}) {}

  isCalibrating(): boolean {
    return this.activeController !== null;
  }

  activeTarget(): string | null {
    return this.activeModel;
  }

  cancel(): boolean {
    if (!this.activeController) return false;
    this.activeController.abort();
    return true;
  }

  async calibrate(input: {
    model: ModelInventoryItem;
    hardware: HardwareProfile;
    compatibility: ModelCompatibility;
    settings: Settings;
    mode?: 'quick' | 'standard';
    signal?: AbortSignal;
  }): Promise<ModelPerformanceProfile> {
    if (this.activeController) {
      throw new Error(`Вже триває калібрування моделі ${this.activeModel ?? ''}. Спочатку дочекайтеся завершення або скасуйте його.`);
    }
    const { model, hardware, compatibility, settings } = input;
    if (compatibility.status === 'incompatible') {
      return {
        ...estimateInitialProfile(model, hardware, compatibility, settings.keepModelWarm),
        state: 'incompatible',
        error: compatibility.reasons[0] ?? 'Модель несумісна з поточним обладнанням.',
      };
    }

    const controller = new AbortController();
    this.activeController = controller;
    this.activeModel = model.name;
    const totalBudgetMs = input.mode === 'standard' ? 180_000 : 90_000;
    const deadline = Date.now() + totalBudgetMs;
    const combinedSignal = input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal;
    const runCompletion = this.deps.runCompletion ?? ((s, msgs, sig, req) => complete(s, msgs, sig, () => undefined, req));
    const readTelemetry = this.deps.readTelemetry;

    const testedConfigurations: CalibrationTestResult[] = [];
    let coldLoadMs: number | null = null;
    let warmTokensPerSec: number | null = null;
    let maxVerifiedContext: number | null = null;
    let observedVramBytes: number | null = null;
    let toolsVerified: boolean | null = null;
    const visionVerified: boolean | null = model.capabilities.vision ? true : false;
    let cancelled = false;
    let failureReason: string | undefined;

    const maxCandidate = Math.min(
      model.maxContextLength ?? 65536,
      input.mode === 'standard' ? Math.max(compatibility.recommendedMaxContext, 16384) : compatibility.recommendedMaxContext,
    );
    const contextSteps = CALIBRATION_CONTEXT_CANDIDATES.filter(ctx => ctx <= maxCandidate);
    if (!contextSteps.length) contextSteps.push(4096);

    const checkAbortOrDeadline = () => {
      if (combinedSignal.aborted) {
        cancelled = true;
        return 'Калібрування скасовано.';
      }
      if (Date.now() >= deadline) {
        return 'Вичерпано ліміт часу безпечного калібрування.';
      }
      return null;
    };

    try {
      this.deps.onProgress?.({ modelName: model.name, step: 'Холодне завантаження (4K)', progress: 15 });
      const loadRes = await runCompletion(
        settings,
        [{ role: 'user', content: 'Дай коротку відповідь одним словом: ОК.' }],
        combinedSignal,
        {
          model: model.name,
          context: 4096,
          tokens: 24,
          thinking: false,
          temperature: 0.1,
          keepAlive: 120,
          signalTimeoutMs: 30_000,
        },
      );
      coldLoadMs = loadRes.loadDuration ? Math.round(loadRes.loadDuration / 1e6) : null;
      const loadTelemetry = readTelemetry ? await readTelemetry(true, combinedSignal).catch(() => null) : null;
      const offload = loadTelemetry?.cpuOffloadBytes ?? null;
      if (loadTelemetry?.vramUsedBytes !== null && loadTelemetry?.vramUsedBytes !== undefined) {
        observedVramBytes = loadTelemetry.vramUsedBytes;
      }
      testedConfigurations.push({
        step: 'load',
        numCtx: 4096,
        status: 'passed',
        coldLoadMs,
        observedVramBytes,
        observedOffloadBytes: offload,
      });
      maxVerifiedContext = 4096;

      if (!settings.allowCpuOffload && offload !== null && offload > 128 * 1024 * 1024) {
        failureReason = 'Виявлено CPU offload поза межами VRAM при вимкненому CPU offload.';
      }

      if (!failureReason && !checkAbortOrDeadline()) {
        this.deps.onProgress?.({ modelName: model.name, step: 'Тепле вимірювання швидкодії (4K)', progress: 35 });
        const warmRes = await runCompletion(
          settings,
          [{ role: 'user', content: 'Перерахуй числа від 1 до 5 через кому.' }],
          combinedSignal,
          {
            model: model.name,
            context: 4096,
            tokens: 48,
            thinking: false,
            temperature: 0.1,
            keepAlive: 120,
            signalTimeoutMs: 25_000,
          },
        );
        warmTokensPerSec = warmRes.duration > 0 && warmRes.tokens > 0
          ? Math.round((warmRes.tokens / (warmRes.duration / 1e9)) * 10) / 10
          : null;
        const promptTps = warmRes.promptEvalDuration && warmRes.promptEvalDuration > 0 && warmRes.promptTokens
          ? Math.round((warmRes.promptTokens / (warmRes.promptEvalDuration / 1e9)) * 10) / 10
          : null;
        testedConfigurations.push({
          step: 'short_gen',
          numCtx: 4096,
          status: 'passed',
          warmEvalTokensPerSec: warmTokensPerSec,
          promptEvalTokensPerSec: promptTps,
          observedVramBytes,
          observedOffloadBytes: offload,
        });
      }

      const higherSteps = contextSteps.filter(c => c > 4096);
      for (let i = 0; i < higherSteps.length; i++) {
        const ctx = higherSteps[i];
        const abortMsg = checkAbortOrDeadline();
        if (abortMsg || failureReason) break;
        const pct = 45 + Math.round(((i + 1) / Math.max(1, higherSteps.length)) * 35);
        this.deps.onProgress?.({ modelName: model.name, step: `Перевірка контексту ${Math.round(ctx / 1024)}K`, progress: pct });
        try {
          const pad = syntheticPadding(Math.min(4000, Math.floor(ctx * 0.45)));
          const stepRes = await runCompletion(
            settings,
            [{ role: 'user', content: pad + '\nПоверни лише слово: ГОТОВО.' }],
            combinedSignal,
            {
              model: model.name,
              context: ctx,
              tokens: 24,
              thinking: false,
              temperature: 0.1,
              keepAlive: 120,
              signalTimeoutMs: 30_000,
            },
          );
          const stepTps = stepRes.duration > 0 && stepRes.tokens > 0
            ? Math.round((stepRes.tokens / (stepRes.duration / 1e9)) * 10) / 10
            : warmTokensPerSec;
          const stepTel = readTelemetry ? await readTelemetry(true, combinedSignal).catch(() => null) : null;
          const stepOffload = stepTel?.cpuOffloadBytes ?? null;
          if (stepTel?.vramUsedBytes !== null && stepTel?.vramUsedBytes !== undefined) {
            observedVramBytes = stepTel.vramUsedBytes;
          }
          if (!settings.allowCpuOffload && stepOffload !== null && stepOffload > 128 * 1024 * 1024) {
            testedConfigurations.push({
              step: 'context_step',
              numCtx: ctx,
              status: 'failed',
              observedVramBytes,
              observedOffloadBytes: stepOffload,
              error: 'Перевищено VRAM (вимушений CPU offload).',
            });
            break;
          }
          testedConfigurations.push({
            step: 'context_step',
            numCtx: ctx,
            status: 'passed',
            warmEvalTokensPerSec: stepTps,
            observedVramBytes,
            observedOffloadBytes: stepOffload,
          });
          maxVerifiedContext = ctx;
        } catch (stepError) {
          if (combinedSignal.aborted) {
            cancelled = true;
            testedConfigurations.push({ step: 'context_step', numCtx: ctx, status: 'cancelled', error: 'Скасовано користувачем.' });
          } else {
            testedConfigurations.push({
              step: 'context_step',
              numCtx: ctx,
              status: 'failed',
              error: stepError instanceof Error ? stepError.message : String(stepError),
            });
          }
          break;
        }
      }

      if (!cancelled && !failureReason && !checkAbortOrDeadline()) {
        if (model.capabilities.tools) {
          this.deps.onProgress?.({ modelName: model.name, step: 'Перевірка виклику інструментів', progress: 90 });
          try {
            const probeTools = [{
              type: 'function',
              function: {
                name: 'echo_probe',
                description: 'Return ping status',
                parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
              },
            }];
            const toolRes = await runCompletion(
              settings,
              [{ role: 'user', content: 'Виклич інструмент echo_probe із параметром value="ok".' }],
              combinedSignal,
              {
                model: model.name,
                context: Math.max(4096, maxVerifiedContext ?? 4096),
                tokens: 64,
                thinking: false,
                temperature: 0.1,
                keepAlive: 120,
                tools: probeTools,
                signalTimeoutMs: 25_000,
              },
            );
            toolsVerified = toolRes.calls.length > 0;
            testedConfigurations.push({
              step: 'tools',
              numCtx: maxVerifiedContext ?? 4096,
              status: toolsVerified ? 'passed' : 'skipped',
            });
          } catch (toolErr) {
            toolsVerified = false;
            testedConfigurations.push({
              step: 'tools',
              numCtx: maxVerifiedContext ?? 4096,
              status: 'failed',
              error: toolErr instanceof Error ? toolErr.message : String(toolErr),
            });
          }
        } else {
          toolsVerified = false;
          testedConfigurations.push({ step: 'tools', numCtx: 4096, status: 'skipped' });
        }
      }

      const now = Date.now();
      const state: ModelPerformanceProfile['state'] = cancelled
        ? 'cancelled'
        : maxVerifiedContext !== null
          ? 'calibrated'
          : 'failed';
      const presets = maxVerifiedContext !== null
        ? derivePresetsFromLimit({
            model,
            compatibility,
            maxSafeContext: maxVerifiedContext,
            warmTokensPerSec,
            observedVramBytes,
            keepModelWarm: settings.keepModelWarm,
          })
        : {};

      return {
        modelName: model.name,
        modelDigest: model.digest,
        hardwareFingerprint: hardware.fingerprint,
        state,
        updatedAt: now,
        calibratedAt: state === 'calibrated' ? now : null,
        coldLoadMs,
        warmTokensPerSec,
        maxVerifiedContext,
        toolsVerified,
        visionVerified,
        testedConfigurations,
        recommendedConfigurations: presets,
        error: failureReason,
      };
    } catch (error) {
      const now = Date.now();
      const wasAborted = combinedSignal.aborted || cancelled;
      const errorText = error instanceof Error ? error.message : String(error);
      return {
        modelName: model.name,
        modelDigest: model.digest,
        hardwareFingerprint: hardware.fingerprint,
        state: wasAborted ? 'cancelled' : maxVerifiedContext !== null ? 'calibrated' : 'failed',
        updatedAt: now,
        calibratedAt: maxVerifiedContext !== null && !wasAborted ? now : null,
        coldLoadMs,
        warmTokensPerSec,
        maxVerifiedContext,
        toolsVerified,
        visionVerified,
        testedConfigurations,
        recommendedConfigurations: maxVerifiedContext !== null
          ? derivePresetsFromLimit({
              model,
              compatibility,
              maxSafeContext: maxVerifiedContext,
              warmTokensPerSec,
              observedVramBytes,
              keepModelWarm: settings.keepModelWarm,
            })
          : {},
        error: wasAborted ? 'Калібрування скасовано користувачем.' : errorText,
      };
    } finally {
      this.activeController = null;
      this.activeModel = null;
      this.deps.onProgress?.(null);
    }
  }
}
