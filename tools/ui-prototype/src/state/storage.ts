import type { ActiveScenarioId, LayoutState, PrimaryScreen, PrototypeState, ThemeMode } from './types';

export const PROTOTYPE_STORAGE_KEY = 'continuum-ui2-prototype:v1';

interface PersistedPreferences {
  scenarioId?: ActiveScenarioId;
  theme?: ThemeMode;
  screen?: PrimaryScreen;
  activeChatId?: string;
  layout?: Partial<LayoutState>;
  expandedPaths?: string[];
  activeTerminalId?: string;
  activeBrowserTabId?: string;
}

export function loadPersistedPreferences(): PersistedPreferences {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PROTOTYPE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as PersistedPreferences;
  } catch {
    return {};
  }
}

export function savePersistedPreferences(state: PrototypeState): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PersistedPreferences = {
      scenarioId: state.scenarioId,
      theme: state.theme,
      screen: state.screen,
      activeChatId: state.activeChatId,
      layout: state.layout,
      expandedPaths: state.expandedPaths,
      activeTerminalId: state.activeTerminalId,
      activeBrowserTabId: state.activeBrowserTabId,
    };
    window.localStorage.setItem(PROTOTYPE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
  }
}

export function clearPersistedPreferences(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PROTOTYPE_STORAGE_KEY);
  } catch {
  }
}

export function readBootQueryParams(): {
  scenario?: ActiveScenarioId;
  theme?: ThemeMode;
  screen?: PrimaryScreen;
  demoHidden?: boolean;
  rightMode?: PrototypeState['layout']['rightMode'];
  rightOpen?: boolean;
  terminalOpen?: boolean;
} {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const scenario = params.get('scenario') as ActiveScenarioId | null;
  const theme = params.get('theme') as ThemeMode | null;
  const screen = params.get('screen') as PrimaryScreen | null;
  const rightMode = params.get('right') as PrototypeState['layout']['rightMode'] | null;
  const terminal = params.get('terminal');
  const demo = params.get('demo');

  return {
    scenario: scenario ?? undefined,
    theme: theme === 'light' || theme === 'dark' ? theme : undefined,
    screen: screen ?? undefined,
    demoHidden: demo === 'hidden',
    rightMode: rightMode ?? undefined,
    rightOpen: params.get('rightOpen') === 'false' ? false : params.get('rightOpen') === 'true' ? true : undefined,
    terminalOpen: terminal === 'open' ? true : terminal === 'closed' ? false : undefined,
  };
}
