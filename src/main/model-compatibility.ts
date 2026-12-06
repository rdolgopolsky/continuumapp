import type {
  CompatibilityStatus,
  HardwareProfile,
  ModelCompatibility,
  ModelInventoryItem,
} from '../contracts';

const CONTEXT_TIERS = [4096, 8192, 16384, 32768, 65536] as const;

const COMPATIBILITY_LABELS: Record<CompatibilityStatus, string> = {
  recommended: 'Рекомендовано для цього ПК',
  compatible: 'Сумісна',
  tight: 'Працює з обмеженим контекстом',
  cpu_offload: 'Потребує CPU offload',
  not_recommended: 'Не рекомендовано (замало пам’яті)',
  incompatible: 'Несумісна з поточним обладнанням',
  unknown: 'Недостатньо даних про ресурси',
};

export function parseParameterCount(paramSize: string | null): number | null {
  if (!paramSize) return null;
  const match = /^\s*(\d+(?:\.\d+)?)\s*([BMK])\b/iu.exec(paramSize);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = match[2].toUpperCase();
  if (unit === 'B') return num * 1e9;
  if (unit === 'M') return num * 1e6;
  return num * 1e3;
}

function bytesPerParameter(quantization: string | null): number {
  const q = (quantization ?? '').toUpperCase();
  if (q.includes('F16') || q.includes('BF16')) return 2.05;
  if (q.includes('F32')) return 4.05;
  if (q.includes('Q8')) return 1.08;
  if (q.includes('Q6')) return 0.85;
  if (q.includes('Q5')) return 0.72;
  if (q.includes('Q4') || q.includes('IQ4')) return 0.62;
  if (q.includes('Q3') || q.includes('IQ3')) return 0.48;
  if (q.includes('Q2') || q.includes('IQ2')) return 0.36;
  return 0.65;
}

export function estimateModelWeightBytes(model: ModelInventoryItem): number | null {
  if (model.sizeBytes !== null && model.sizeBytes > 0) {
    return Math.round(model.sizeBytes * 1.06);
  }
  const params = parseParameterCount(model.parameterSize);
  if (params === null) return null;
  return Math.round(params * bytesPerParameter(model.quantization) * 1.08);
}

export function estimateKvAndRuntimeBytes(model: ModelInventoryItem, contextTokens: number): number {
  const weight = estimateModelWeightBytes(model) ?? 4 * 1024 * 1024 * 1024;
  const params = parseParameterCount(model.parameterSize);
  const scaleBillions = params ? params / 1e9 : weight / (0.65 * 1e9);
  const moeFactor = model.isMoE ? 0.55 : 1;
  const kvPerTokenBytes = Math.max(16 * 1024, Math.min(256 * 1024, scaleBillions * 24 * 1024 * moeFactor));
  const runtimeBuffer = 420 * 1024 * 1024;
  return Math.round(contextTokens * kvPerTokenBytes + runtimeBuffer);
}

export function assessModelCompatibility(
  model: ModelInventoryItem,
  hardware: HardwareProfile,
  policy: { allowCpuOffload: boolean; vramBudgetMb?: number | null },
): ModelCompatibility {
  const weightBytes = estimateModelWeightBytes(model);
  const estimatedKvBytesByContext: Record<number, number> = {};
  for (const tier of CONTEXT_TIERS) {
    if (model.maxContextLength && tier > model.maxContextLength) continue;
    estimatedKvBytesByContext[tier] = estimateKvAndRuntimeBytes(model, tier);
  }
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (model.capabilities.source === 'unknown') {
    warnings.push('Метадані можливостей моделі не підтверджені через /api/show; tools, vision і thinking вимкнені до підтвердження.');
  }
  if (model.isMoE) {
    reasons.push('Архітектура Mixture-of-Experts: повні ваги займають значну пам’ять, активне навантаження на крок нижче.');
  }

  const physicalVram = hardware.totalDedicatedVramBytes;
  const policyVram = policy.vramBudgetMb ? policy.vramBudgetMb * 1024 * 1024 : null;
  const effectiveVram = physicalVram !== null && policyVram !== null
    ? Math.min(physicalVram, policyVram)
    : physicalVram ?? policyVram;

  const usableRamForModel = Math.round(hardware.totalRamBytes * 0.72);
  const maxAllowedCtx = model.maxContextLength ?? 65536;

  if (weightBytes === null) {
    reasons.push('Немає точного розміру файлу моделі або кількості параметрів.');
    return {
      modelName: model.name,
      modelDigest: model.digest,
      hardwareFingerprint: hardware.fingerprint,
      status: 'unknown',
      statusLabel: COMPATIBILITY_LABELS.unknown,
      estimatedWeightBytes: null,
      estimatedKvBytesByContext,
      recommendedMaxContext: Math.min(8192, maxAllowedCtx),
      fitsInVram: null,
      requiresCpuOffload: null,
      offloadAllowed: policy.allowCpuOffload,
      reasons,
      warnings,
    };
  }

  if (weightBytes > usableRamForModel * 1.15 && (effectiveVram === null || weightBytes > effectiveVram + usableRamForModel)) {
    reasons.push('Оцінений обсяг ваг перевищує доступну оперативну та відеопам’ять.');
    return {
      modelName: model.name,
      modelDigest: model.digest,
      hardwareFingerprint: hardware.fingerprint,
      status: 'incompatible',
      statusLabel: COMPATIBILITY_LABELS.incompatible,
      estimatedWeightBytes: weightBytes,
      estimatedKvBytesByContext,
      recommendedMaxContext: Math.min(4096, maxAllowedCtx),
      fitsInVram: false,
      requiresCpuOffload: true,
      offloadAllowed: policy.allowCpuOffload,
      reasons,
      warnings,
    };
  }

  if (physicalVram === null && hardware.gpuDetectionStatus === 'unknown') {
    reasons.push('Точний обсяг виділеної VRAM не вдалося виміряти; застосовано обережну оцінку за RAM.');
    const ramFitCtx = CONTEXT_TIERS.filter(t => t <= maxAllowedCtx && weightBytes + (estimatedKvBytesByContext[t] ?? 0) <= usableRamForModel);
    return {
      modelName: model.name,
      modelDigest: model.digest,
      hardwareFingerprint: hardware.fingerprint,
      status: 'unknown',
      statusLabel: COMPATIBILITY_LABELS.unknown,
      estimatedWeightBytes: weightBytes,
      estimatedKvBytesByContext,
      recommendedMaxContext: ramFitCtx.at(-1) ? Math.min(8192, ramFitCtx.at(-1)!) : Math.min(4096, maxAllowedCtx),
      fitsInVram: null,
      requiresCpuOffload: null,
      offloadAllowed: policy.allowCpuOffload,
      reasons,
      warnings,
    };
  }

  const targetVram = effectiveVram ?? 0;
  const fittingVramTiers = CONTEXT_TIERS.filter(tier => {
    if (tier > maxAllowedCtx) return false;
    const totalNeeded = weightBytes + (estimatedKvBytesByContext[tier] ?? estimateKvAndRuntimeBytes(model, tier));
    return targetVram > 0 && totalNeeded <= targetVram * 0.94;
  });

  if (fittingVramTiers.length > 0) {
    const highestCtx = fittingVramTiers[fittingVramTiers.length - 1];
    const utilization = (weightBytes + (estimatedKvBytesByContext[8192] ?? estimatedKvBytesByContext[highestCtx] ?? 0)) / Math.max(1, targetVram);
    let status: CompatibilityStatus;
    if (highestCtx >= 16384 && utilization <= 0.85) {
      status = 'recommended';
      reasons.push('Ваги та робочий KV-кеш повністю поміщаються у VRAM із запасом.');
    } else if (highestCtx >= 8192) {
      status = 'compatible';
      reasons.push('Модель стабільно вміщується у VRAM для стандартного контексту.');
    } else {
      status = 'tight';
      reasons.push('У VRAM поміщається лише базовий контекст (4K); більший контекст спричинить перевантаження.');
    }
    return {
      modelName: model.name,
      modelDigest: model.digest,
      hardwareFingerprint: hardware.fingerprint,
      status,
      statusLabel: COMPATIBILITY_LABELS[status],
      estimatedWeightBytes: weightBytes,
      estimatedKvBytesByContext,
      recommendedMaxContext: highestCtx,
      fitsInVram: true,
      requiresCpuOffload: false,
      offloadAllowed: policy.allowCpuOffload,
      reasons,
      warnings,
    };
  }

  const fitsInCombinedRam = weightBytes + (estimatedKvBytesByContext[8192] ?? estimateKvAndRuntimeBytes(model, 8192)) <= usableRamForModel;
  const fitsMinRam = weightBytes + (estimatedKvBytesByContext[4096] ?? estimateKvAndRuntimeBytes(model, 4096)) <= usableRamForModel;

  if (!fitsMinRam) {
    reasons.push('Навіть мінімальний контекст із CPU offload перевищує безпечний ліміт системної RAM.');
    return {
      modelName: model.name,
      modelDigest: model.digest,
      hardwareFingerprint: hardware.fingerprint,
      status: 'not_recommended',
      statusLabel: COMPATIBILITY_LABELS.not_recommended,
      estimatedWeightBytes: weightBytes,
      estimatedKvBytesByContext,
      recommendedMaxContext: Math.min(4096, maxAllowedCtx),
      fitsInVram: false,
      requiresCpuOffload: true,
      offloadAllowed: policy.allowCpuOffload,
      reasons,
      warnings,
    };
  }

  if (!policy.allowCpuOffload) {
    reasons.push('Модель не поміщається у доступну VRAM без CPU offload, а CPU offload вимкнено в налаштуваннях.');
    warnings.push('Увімкніть «Дозволити CPU offload» або оберіть легшу модель/квантування.');
    return {
      modelName: model.name,
      modelDigest: model.digest,
      hardwareFingerprint: hardware.fingerprint,
      status: 'not_recommended',
      statusLabel: COMPATIBILITY_LABELS.not_recommended,
      estimatedWeightBytes: weightBytes,
      estimatedKvBytesByContext,
      recommendedMaxContext: Math.min(4096, maxAllowedCtx),
      fitsInVram: false,
      requiresCpuOffload: true,
      offloadAllowed: false,
      reasons,
      warnings,
    };
  }

  const offloadCtx = fitsInCombinedRam ? Math.min(8192, maxAllowedCtx) : Math.min(4096, maxAllowedCtx);
  reasons.push('Частина шарів вивантажуватиметься у системну RAM (CPU offload); швидкість генерації буде нижчою.');
  return {
    modelName: model.name,
    modelDigest: model.digest,
    hardwareFingerprint: hardware.fingerprint,
    status: 'cpu_offload',
    statusLabel: COMPATIBILITY_LABELS.cpu_offload,
    estimatedWeightBytes: weightBytes,
    estimatedKvBytesByContext,
    recommendedMaxContext: offloadCtx,
    fitsInVram: false,
    requiresCpuOffload: true,
    offloadAllowed: true,
    reasons,
    warnings,
  };
}
