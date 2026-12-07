import { Button } from '../components/Button';
import { ProgressBar, StatusIndicator } from '../components/Feedback';
import { ScrollPanel } from '../components/ScrollPanel';
import { usePrototype } from '../state/store';
import type { ResourceTelemetryState } from '../state/types';

const METRICS_BY_STATE: Record<
  ResourceTelemetryState,
  {
    cpuPct: number;
    ramLabel: string;
    ramPct: number;
    gpuName: string;
    vramDedicatedLabel: string;
    vramPct: number;
    sharedVramLabel: string;
    queueLabel: string;
    tone: 'accent' | 'warning' | 'danger';
  }
> = {
  normal: {
    cpuPct: 24,
    ramLabel: '14.2 / 32.0 ГБ',
    ramPct: 44,
    gpuName: 'Demo RTX 4070 (fixture)',
    vramDedicatedLabel: '5.4 / 12.0 ГБ',
    vramPct: 45,
    sharedVramLabel: '0.4 ГБ',
    queueLabel: 'Порожня',
    tone: 'accent',
  },
  elevated: {
    cpuPct: 68,
    ramLabel: '22.8 / 32.0 ГБ',
    ramPct: 71,
    gpuName: 'Demo RTX 4070 (fixture)',
    vramDedicatedLabel: '9.1 / 12.0 ГБ',
    vramPct: 76,
    sharedVramLabel: '1.2 ГБ',
    queueLabel: '1 фонове завдання очікує',
    tone: 'warning',
  },
  warning: {
    cpuPct: 86,
    ramLabel: '28.5 / 32.0 ГБ',
    ramPct: 89,
    gpuName: 'Demo RTX 4070 (fixture)',
    vramDedicatedLabel: '11.4 / 12.0 ГБ',
    vramPct: 95,
    sharedVramLabel: '3.1 ГБ (CPU offload)',
    queueLabel: 'Автономність відкладено через VRAM',
    tone: 'danger',
  },
  unavailable: {
    cpuPct: 0,
    ramLabel: 'Недоступно',
    ramPct: 0,
    gpuName: 'Телеметрія недоступна',
    vramDedicatedLabel: 'Недоступно',
    vramPct: 0,
    sharedVramLabel: 'Недоступно',
    queueLabel: 'Ollama офлайн',
    tone: 'warning',
  },
};

export function ResourcesPanel() {
  const { state, dispatch } = usePrototype();
  const activeChat = state.chats.find(c => c.id === state.activeChatId);
  const activeModel = state.models.find(m => m.id === activeChat?.modelId) ?? state.models[0];
  const m = METRICS_BY_STATE[state.resourceTelemetryState];
  const unavailable = state.resourceTelemetryState === 'unavailable';

  return (
    <ScrollPanel className="c2-panel-list" data-testid="resources-panel">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="c2-badge c2-badge--accent">Демонстраційна телеметрія (fixture)</span>
        <div style={{ display: 'flex', gap: '4px' }}>
          {(['normal', 'elevated', 'warning', 'unavailable'] as ResourceTelemetryState[]).map(mode => (
            <Button
              key={mode}
              variant="ghost"
              size="sm"
              active={state.resourceTelemetryState === mode}
              onClick={() => dispatch({ type: 'SET_RESOURCE_TELEMETRY_STATE', state: mode })}
            >
              {mode === 'normal' ? 'Норма' : mode === 'elevated' ? 'Підвищ.' : mode === 'warning' ? 'Увага' : 'Офлайн'}
            </Button>
          ))}
        </div>
      </div>

      <div className="c2-surface">
        <div className="c2-metric-row">
          <div className="c2-metric-row__head">
            <span>CPU</span>
            <span>{unavailable ? 'Недоступно' : `${m.cpuPct}%`}</span>
          </div>
          <ProgressBar value={m.cpuPct} tone={m.tone} ariaLabel="Навантаження CPU" />
        </div>

        <div className="c2-metric-row">
          <div className="c2-metric-row__head">
            <span>RAM</span>
            <span>{m.ramLabel}</span>
          </div>
          <ProgressBar value={m.ramPct} tone={m.tone} ariaLabel="Використання RAM" />
        </div>

        <div className="c2-metric-row">
          <div className="c2-metric-row__head">
            <span>VRAM (Dedicated)</span>
            <span>{m.vramDedicatedLabel}</span>
          </div>
          <ProgressBar value={m.vramPct} tone={m.tone} ariaLabel="Використання Dedicated VRAM" />
        </div>

        <div className="c2-kv-row">
          <span className="c2-kv-row__key">GPU</span>
          <span className="c2-kv-row__val">{m.gpuName}</span>
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Shared GPU пам’ять</span>
          <span className="c2-kv-row__val">{m.sharedVramLabel}</span>
        </div>
      </div>

      <div className="c2-surface">
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Стан Ollama</span>
          <StatusIndicator tone={state.ollamaOnline ? 'success' : 'danger'} label={state.ollamaOnline ? 'Онлайн (fixture)' : 'Офлайн (fixture)'} />
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Активна модель</span>
          <span className="c2-kv-row__val">{activeModel.shortName}</span>
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Resource Mode</span>
          <span className="c2-kv-row__val">{state.settings.resourceMode}</span>
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Калібрування</span>
          <span className="c2-kv-row__val">{activeModel.calibration}</span>
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Черга ресурсів</span>
          <span className="c2-kv-row__val">{m.queueLabel}</span>
        </div>
      </div>
    </ScrollPanel>
  );
}
