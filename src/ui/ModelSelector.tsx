import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Lock, Search, Settings2 } from 'lucide-react';
import type { Model, ModelCompatibility, ModelInventoryItem, ModelPerformanceProfile } from '../contracts';
import { OverlayMenu } from './OverlayMenu';
import { disambiguateModelLabels, resolveModelCompatibilityPresentation } from './model-presentation';

const CALIBRATION_LABELS: Record<ModelPerformanceProfile['state'], string> = {
  uncalibrated: 'Не відкалібровано',
  estimated: 'Оцінка',
  calibrating: 'Калібрування…',
  calibrated: 'Відкалібровано',
  stale: 'Застаріло',
  failed: 'Помилка калібрування',
  cancelled: 'Скасовано',
  incompatible: 'Несумісна',
};

export interface ModelSelectorProps {
  model: string;
  models?: Model[];
  inventory?: ModelInventoryItem[];
  compatibilities?: Record<string, ModelCompatibility>;
  profiles?: Record<string, ModelPerformanceProfile>;
  online?: boolean;
  locked?: boolean;
  chatId?: string;
  onSelectModel: (modelName: string) => void;
  onOpenModelSettings: () => void;
}

export function ModelSelector({
  model,
  models = [],
  inventory = [],
  compatibilities = {},
  profiles = {},
  online = true,
  locked = false,
  chatId,
  onSelectModel,
  onOpenModelSettings,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);

  const inventoryMap = useMemo(() => {
    const map = new Map<string, ModelInventoryItem>();
    for (const item of inventory) map.set(item.name, item);
    return map;
  }, [inventory]);

  const installedList = useMemo(() => {
    if (inventory.length > 0) {
      return inventory.filter(item => item.chatEligible);
    }
    return models
      .filter(item => item.chatEligible !== false && !item.embeddingSupported)
      .map(item => ({
        name: item.name,
        digest: item.digest,
        sizeBytes: item.sizeBytes ?? null,
        parameterSize: item.parameterSize ?? null,
        quantization: item.quantization ?? null,
        family: item.family ?? null,
        architecture: null,
        isMoE: false,
        maxContextLength: item.contextLength ?? null,
        capabilities: {
          chat: true,
          tools: Boolean(item.toolsSupported),
          vision: Boolean(item.visionSupported),
          thinking: Boolean(item.thinkingSupported),
          embedding: false,
          raw: item.capabilities ?? [],
          source: 'unknown' as const,
        },
        chatEligible: item.chatEligible !== false,
        loaded: false,
        loadedVramBytes: null,
        loadedContextLength: null,
        inspectedAt: 0,
      }));
  }, [inventory, models]);

  const hasCurrentInList = installedList.some(item => item.name === model || item.name === model + ':latest');
  const displayEntries = useMemo(() => {
    const entries = [...installedList];
    if (model && model !== 'Ollama' && !hasCurrentInList) {
      entries.unshift({
        name: model,
        digest: '',
        sizeBytes: null,
        parameterSize: null,
        quantization: null,
        family: null,
        architecture: null,
        isMoE: false,
        maxContextLength: null,
        capabilities: {
          chat: true,
          tools: false,
          vision: false,
          thinking: false,
          embedding: false,
          raw: [],
          source: 'unknown',
        },
        chatEligible: true,
        loaded: false,
        loadedVramBytes: null,
        loadedContextLength: null,
        inspectedAt: 0,
      });
    }
    return entries;
  }, [installedList, model, hasCurrentInList]);

  const labelMap = useMemo(() => disambiguateModelLabels(displayEntries), [displayEntries]);

  const findCompat = (name: string) => compatibilities[name] ?? compatibilities[name + ':latest'];
  const findProfile = (name: string) => profiles[name] ?? profiles[name + ':latest'];
  const currentInv = inventoryMap.get(model) ?? inventoryMap.get(model + ':latest');
  const currentInstalled = displayEntries.some(e => e.name === model && (e.digest !== '' || installedList.some(i => i.name === model || i.name === model + ':latest')));
  const currentPresentation = resolveModelCompatibilityPresentation({
    modelName: model,
    online,
    installed: Boolean(currentInstalled || installedList.length === 0),
    inventoryItem: currentInv,
    compatibility: findCompat(model),
    profile: findProfile(model),
  });

  const currentShortLabel = labelMap[model] ?? labelMap[model + ':latest'] ?? model;
  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return displayEntries;
    return displayEntries.filter(item => {
      const shortName = (labelMap[item.name] ?? item.name).toLowerCase();
      return shortName.includes(q) || item.name.toLowerCase().includes(q);
    });
  }, [displayEntries, labelMap, query]);

  const lockHint = locked
    ? 'Модель зафіксована до завершення або скасування активного завдання чи призупиненого плану'
    : 'Обрати мовну модель чату';

  return (
    <div className="model-selector">
      <button
        ref={triggerRef}
        type="button"
        className="button model-selector__trigger"
        data-model-selector-trigger
        data-model-value={model}
        aria-label="Модель чату"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="continuum-model-listbox"
        disabled={locked}
        title={lockHint}
        onClick={() => setOpen(prev => !prev)}
      >
        <span className="model-selector__name">{currentShortLabel}</span>
        {currentPresentation.severity === 'warning' || currentPresentation.severity === 'error' ? (
          <AlertTriangle
            size={14}
            className={'model-selector__warn model-selector__warn--' + currentPresentation.severity}
            aria-label={currentPresentation.label}
          />
        ) : null}
        {locked ? (
          <Lock size={13} className="model-picker__lock" aria-label="Зафіксовано" />
        ) : (
          <ChevronDown size={14} />
        )}
      </button>

      <OverlayMenu
        open={open && !locked}
        onClose={() => { setOpen(false); setQuery(''); }}
        anchorRef={triggerRef}
        role="dialog"
        preferredSide="top"
        align="start"
        minWidth={320}
        maxWidth={420}
        ariaLabel="Вибір мовної моделі"
        anchorIdentity={chatId ?? 'new'}
        className="model-selector__menu"
      >
        <div className="model-selector__header">
          <strong>Локальна модель</strong>
          <small title={currentPresentation.shortExplanation}>{currentPresentation.label}</small>
        </div>

        {displayEntries.length > 5 && (
          <label className="model-selector__search">
            <Search size={14} />
            <input
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Пошук моделі…"
              aria-label="Пошук моделі"
            />
          </label>
        )}

        <div
          id="continuum-model-listbox"
          role="listbox"
          aria-label="Список моделей чату"
          className="model-selector__list"
        >
          {filteredEntries.length === 0 ? (
            <p className="muted model-selector__empty">Підходящих чат-моделей не знайдено.</p>
          ) : (
            filteredEntries.map(item => {
              const selected = item.name === model || (!hasCurrentInList && item.name === model);
              const inv = inventoryMap.get(item.name) ?? item;
              const compat = findCompat(item.name);
              const profile = findProfile(item.name);
              const isActuallyInstalled = installedList.some(entry => entry.name === item.name);
              const pres = resolveModelCompatibilityPresentation({
                modelName: item.name,
                online,
                installed: Boolean(isActuallyInstalled || installedList.length === 0),
                inventoryItem: inv,
                compatibility: compat,
                profile,
              });
              const disabledOption = !pres.selectable && !selected;
              const capabilities = [
                inv.capabilities.tools && 'Tools',
                inv.capabilities.vision && 'Vision',
                inv.capabilities.thinking && 'Thinking',
              ].filter(Boolean) as string[];
              const specParts = [
                inv.parameterSize,
                inv.quantization,
                profile ? CALIBRATION_LABELS[profile.state] : null,
              ].filter(Boolean) as string[];

              return (
                <button
                  key={item.name}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  aria-disabled={disabledOption}
                  disabled={disabledOption}
                  data-model-option={item.name}
                  className={
                    'model-selector__option' +
                    (selected ? ' model-selector__option--active' : '') +
                    (disabledOption ? ' model-selector__option--disabled' : '')
                  }
                  title={pres.diagnostics.join(' ') || pres.shortExplanation}
                  onClick={() => {
                    if (disabledOption || locked) return;
                    onSelectModel(item.name);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <div className="model-selector__option-main">
                    <span className="model-selector__option-title">
                      <strong>{labelMap[item.name] ?? item.name}</strong>
                      <small>{item.name}</small>
                    </span>
                    {selected && <Check size={14} className="model-selector__check" />}
                  </div>
                  <div className="model-selector__option-meta">
                    <span className={'model-selector__status model-selector__status--' + pres.severity}>
                      {pres.label}
                    </span>
                    {specParts.length > 0 && <small>{specParts.join(' · ')}</small>}
                    {capabilities.length > 0 && <small>{capabilities.join(', ')}</small>}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="model-selector__footer">
          <button
            type="button"
            className="overlay-menu__item"
            onClick={() => {
              setOpen(false);
              setQuery('');
              onOpenModelSettings();
            }}
          >
            <Settings2 size={14} />
            <span>Керування локальними моделями</span>
          </button>
        </div>
      </OverlayMenu>
    </div>
  );
}
