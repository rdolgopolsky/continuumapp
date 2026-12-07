import { EyeOff, Layers, Moon, RotateCcw, Sliders, Sun } from 'lucide-react';
import { Button } from '../components/Button';
import { SCENARIO_LIST } from '../scenarios/presets';
import { usePrototype } from '../state/store';
import type { ActiveScenarioId, ViewportPresetId } from '../state/types';

const VIEWPORT_OPTIONS: Array<{ id: ViewportPresetId; label: string }> = [
  { id: 'auto', label: 'Вікно: Авто' },
  { id: '2560x1440', label: '2560 × 1440' },
  { id: '1920x1080', label: '1920 × 1080' },
  { id: '1600x900', label: '1600 × 900' },
  { id: '1466x913', label: '1466 × 913' },
  { id: '1366x768', label: '1366 × 768' },
  { id: '1280x720', label: '1280 × 720' },
  { id: '1024x768', label: '1024 × 768' },
];

export function DemoScenarioController() {
  const { state, dispatch } = usePrototype();
  if (!state.demoHudVisible) return null;

  if (!state.demoHudOpen) {
    return (
      <div className="c2-demo-hud c2-demo-hud--collapsed" data-testid="demo-controller">
        <Button
          variant="ghost"
          size="sm"
          label="Розгорнути Demo Scenario Controller"
          onClick={() => dispatch({ type: 'SET_DEMO_HUD_OPEN', open: true })}
        >
          <Sliders size={14} /> <span>Demo</span>
        </Button>
      </div>
    );
  }

  return (
    <aside className="c2-demo-hud" aria-label="Demo Scenario Controller" data-testid="demo-controller">
      <select
        aria-label="Сценарій прототипу"
        className="c2-demo-hud__select"
        value={state.scenarioId}
        onChange={event => dispatch({ type: 'LOAD_SCENARIO', scenarioId: event.target.value as ActiveScenarioId })}
      >
        {SCENARIO_LIST.map(sc => (
          <option key={sc.id} value={sc.id}>
            {sc.label}
          </option>
        ))}
      </select>

      <select
        aria-label="Розмір вікна перегляду"
        className="c2-demo-hud__select"
        value={state.viewportPreset}
        onChange={event => dispatch({ type: 'SET_VIEWPORT_PRESET', preset: event.target.value as ViewportPresetId })}
      >
        {VIEWPORT_OPTIONS.map(vp => (
          <option key={vp.id} value={vp.id}>
            {vp.label}
          </option>
        ))}
      </select>

      <Button
        variant="icon"
        size="sm"
        label={state.theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему'}
        onClick={() => dispatch({ type: 'SET_THEME', theme: state.theme === 'dark' ? 'light' : 'dark' })}
      >
        {state.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
      </Button>

      <Button
        variant="ghost"
        size="sm"
        active={state.screen === 'gallery'}
        label="Відкрити Component Gallery (Ctrl+Shift+G)"
        onClick={() => dispatch({ type: 'SET_SCREEN', screen: state.screen === 'gallery' ? 'chat' : 'gallery' })}
      >
        <Layers size={14} /> <span>Gallery</span>
      </Button>

      <Button
        variant="icon"
        size="sm"
        label="Скинути демонстраційний стан"
        onClick={() => dispatch({ type: 'RESET_ALL' })}
      >
        <RotateCcw size={14} />
      </Button>

      <Button
        variant="icon"
        size="sm"
        label="Згорнути панель сценаріїв"
        onClick={() => dispatch({ type: 'SET_DEMO_HUD_OPEN', open: false })}
      >
        <Sliders size={14} />
      </Button>

      <Button
        variant="icon"
        size="sm"
        label="Повністю приховати контролер (Ctrl+Shift+D щоб повернути)"
        onClick={() => dispatch({ type: 'SET_DEMO_HUD_VISIBLE', visible: false })}
      >
        <EyeOff size={14} />
      </Button>
    </aside>
  );
}
