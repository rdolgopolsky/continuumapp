import type {
  CompatibilityStatus,
  ModelCompatibility,
  ModelInventoryItem,
  ModelPerformanceProfile,
} from '../contracts';

export type UnifiedCompatibilityStatus =
  | 'compatible'
  | 'compatible_warning'
  | 'cpu_offload'
  | 'needs_calibration'
  | 'unknown'
  | 'insufficient_resources'
  | 'incompatible'
  | 'unavailable';

export interface ModelCompatibilityPresentation {
  status: UnifiedCompatibilityStatus;
  severity: 'ok' | 'info' | 'warning' | 'error';
  label: string;
  shortExplanation: string;
  diagnostics: string[];
  selectable: boolean;
  runnable: boolean;
}

const KNOWN_FAMILY_PATTERNS: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [/^qwen([\d.]+)$/iu, m => `Qwen ${m[1]}`],
  [/^llama([\d.]+)$/iu, m => `Llama ${m[1]}`],
  [/^gemma([\d.]+)$/iu, m => `Gemma ${m[1]}`],
  [/^phi([\d.]+)$/iu, m => `Phi ${m[1]}`],
  [/^mistral$/iu, () => 'Mistral'],
  [/^mixtral$/iu, () => 'Mixtral'],
  [/^deepseek-([\w.]+)$/iu, m => `DeepSeek-${m[1].toUpperCase()}`],
  [/^codellama$/iu, () => 'CodeLlama'],
  [/^starcoder([\d.]*)$/iu, m => (m[1] ? `StarCoder ${m[1]}` : 'StarCoder')],
];

function titleCaseHyphenated(raw: string): string {
  return raw
    .split('-')
    .filter(Boolean)
    .map(part => {
      if (/^\d+(?:\.\d+)?$/u.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join('-');
}

function normalizeParamToken(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\.0([bm])/iu, '$1');
  const match = /^(\d+(?:\.\d+)?)([bm])$/iu.exec(cleaned);
  if (!match) return null;
  return `${match[1]}${match[2].toUpperCase()}`;
}

export function formatShortModelName(tag: string, parameterSize?: string | null): string {
  const trimmed = tag.trim();
  if (!trimmed) return 'Модель';
  const colonIdx = trimmed.indexOf(':');
  const baseRaw = colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed;
  const variantRaw = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : '';

  const leafName = baseRaw.split('/').at(-1) ?? baseRaw;
  let displayFamily = titleCaseHyphenated(leafName);
  for (const [pattern, formatter] of KNOWN_FAMILY_PATTERNS) {
    const matched = leafName.match(pattern);
    if (matched) {
      displayFamily = formatter(matched);
      break;
    }
  }

  let paramLabel = normalizeParamToken(parameterSize);
  if (!paramLabel && variantRaw) {
    const tagParam = /^(\d+(?:\.\d+)?[bm])(?:-|$)/iu.exec(variantRaw);
    if (tagParam) {
      paramLabel = normalizeParamToken(tagParam[1]);
    }
  }

  return paramLabel ? `${displayFamily} · ${paramLabel}` : displayFamily;
}

export function disambiguateModelLabels(
  items: Array<{ name: string; parameterSize?: string | null; quantization?: string | null }>,
): Record<string, string> {
  const baseLabels = new Map<string, string>();
  const groups = new Map<string, Array<{ name: string; parameterSize?: string | null; quantization?: string | null }>>();

  for (const item of items) {
    const shortName = formatShortModelName(item.name, item.parameterSize);
    baseLabels.set(item.name, shortName);
    const list = groups.get(shortName) ?? [];
    list.push(item);
    groups.set(shortName, list);
  }

  const resolved: Record<string, string> = {};
  for (const item of items) {
    const base = baseLabels.get(item.name) ?? item.name;
    const peers = groups.get(base) ?? [];
    if (peers.length <= 1) {
      resolved[item.name] = base;
      continue;
    }
    const quantSuffix = item.quantization?.trim() ?? '';
    const colonIdx = item.name.indexOf(':');
    const tagSuffix = colonIdx >= 0 ? item.name.slice(colonIdx + 1) : item.name;
    const quantUnique = Boolean(
      quantSuffix &&
      peers.filter(p => (p.quantization?.trim() ?? '') === quantSuffix).length === 1,
    );
    resolved[item.name] = quantUnique
      ? `${base} (${quantSuffix})`
      : `${base} (${tagSuffix})`;
  }
  return resolved;
}

const RAW_COMPAT_TO_EXPLANATION: Record<CompatibilityStatus, string> = {
  recommended: 'Модель і контекст повністю вміщуються у відеопам’ять із запасом.',
  compatible: 'Модель стабільно працює у відеопам’яті для стандартного контексту.',
  tight: 'У відеопам’яті поміщається лише базовий контекст; можливе обмеження обсягу.',
  cpu_offload: 'Частина шарів перенесена в оперативну пам’ять (CPU offload).',
  not_recommended: 'Недостатньо ресурсів для стабільної роботи без серйозних обмежень.',
  incompatible: 'Оцінений розмір моделі перевищує доступні ресурси системи.',
  unknown: 'Недостатньо метаданих або даних про відеопам’ять для точної оцінки.',
};

export function resolveModelCompatibilityPresentation(input: {
  modelName: string;
  online: boolean;
  installed?: boolean;
  inventoryItem?: ModelInventoryItem;
  compatibility?: ModelCompatibility;
  profile?: ModelPerformanceProfile;
}): ModelCompatibilityPresentation {
  const { online, installed = true, compatibility, profile, inventoryItem } = input;
  const diagnostics: string[] = [];
  if (compatibility) {
    diagnostics.push(...compatibility.reasons, ...compatibility.warnings);
  }
  if (profile?.error) {
    diagnostics.push(profile.error);
  }

  if (!online || !installed) {
    return {
      status: 'unavailable',
      severity: 'error',
      label: 'Недоступна',
      shortExplanation: !online
        ? 'Сервер Ollama зараз не запущений або недоступний.'
        : 'Вибрана модель відсутня серед встановлених у Ollama.',
      diagnostics: diagnostics.length ? diagnostics : ['Автоматична підміна моделі не виконується — виберіть іншу модель або відновіть поточну.'],
      selectable: false,
      runnable: false,
    };
  }

  if (compatibility?.status === 'incompatible' || profile?.state === 'incompatible') {
    return {
      status: 'incompatible',
      severity: 'error',
      label: 'Несумісна',
      shortExplanation: RAW_COMPAT_TO_EXPLANATION.incompatible,
      diagnostics: diagnostics.length ? diagnostics : ['Недоступна для запуску на поточному обладнанні.'],
      selectable: false,
      runnable: false,
    };
  }

  if (compatibility?.status === 'not_recommended') {
    const noResources = compatibility.fitsInVram === false && !compatibility.offloadAllowed;
    return {
      status: 'insufficient_resources',
      severity: noResources ? 'error' : 'warning',
      label: 'Недостатньо ресурсів',
      shortExplanation: RAW_COMPAT_TO_EXPLANATION.not_recommended,
      diagnostics,
      selectable: !noResources,
      runnable: !noResources,
    };
  }

  if (compatibility?.status === 'cpu_offload') {
    return {
      status: 'cpu_offload',
      severity: 'warning',
      label: 'CPU offload',
      shortExplanation: RAW_COMPAT_TO_EXPLANATION.cpu_offload,
      diagnostics,
      selectable: true,
      runnable: true,
    };
  }

  if (compatibility?.status === 'tight') {
    return {
      status: 'compatible_warning',
      severity: 'warning',
      label: 'Сумісна з попередженням',
      shortExplanation: RAW_COMPAT_TO_EXPLANATION.tight,
      diagnostics,
      selectable: true,
      runnable: true,
    };
  }

  if (compatibility?.status === 'recommended' || compatibility?.status === 'compatible') {
    if (profile?.state === 'stale' || profile?.state === 'failed') {
      return {
        status: 'needs_calibration',
        severity: 'info',
        label: 'Потребує калібрування',
        shortExplanation: 'Модель сумісна, але профіль швидкості застарів або потребує повторного калібрування.',
        diagnostics,
        selectable: true,
        runnable: true,
      };
    }
    return {
      status: 'compatible',
      severity: 'ok',
      label: 'Сумісна',
      shortExplanation: RAW_COMPAT_TO_EXPLANATION[compatibility.status],
      diagnostics,
      selectable: true,
      runnable: true,
    };
  }

  if (profile && (profile.state === 'uncalibrated' || profile.state === 'stale') && inventoryItem) {
    return {
      status: 'needs_calibration',
      severity: 'info',
      label: 'Потребує калібрування',
      shortExplanation: 'Базові параметри оцінено автоматично; для точних обмежень виконайте калібрування.',
      diagnostics,
      selectable: true,
      runnable: true,
    };
  }

  return {
    status: 'unknown',
    severity: 'info',
    label: 'Сумісність невідома',
    shortExplanation: RAW_COMPAT_TO_EXPLANATION.unknown,
    diagnostics,
    selectable: true,
    runnable: true,
  };
}
