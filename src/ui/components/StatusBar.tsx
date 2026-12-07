import { Cpu, GitBranch, Loader2 } from 'lucide-react';
import { StatusIndicator } from '../../../shared/ui/components/Feedback';
import type { Metrics, Settings } from '../../contracts';

const ADAPTIVE_LABELS: Record<Settings['adaptiveMode'], string> = {
  economy: 'Економний',
  auto: 'Збалансований',
  performance: 'Макс. продуктивність',
  manual: 'Ручний',
};

export interface StatusBarProps {
  online?: boolean;
  workspaceName?: string | null;
  running?: boolean;
  adaptiveMode?: Settings['adaptiveMode'];
  activeModel: string;
  gitRepo?: boolean;
  gitDirtyCount?: number;
  editorVisible?: boolean;
  editorCursor?: { lineNumber: number; column: number } | null;
  health?: Metrics;
}

export function StatusBar({
  online = false,
  workspaceName,
  running = false,
  adaptiveMode = 'auto',
  activeModel,
  gitRepo = false,
  gitDirtyCount = 0,
  editorVisible = false,
  editorCursor = null,
  health,
}: StatusBarProps) {
  const ramTotal = health?.telemetry?.ramTotalBytes ?? health?.ramTotal ?? null;
  const ramUsed = health?.telemetry?.ramUsedBytes ?? health?.ram ?? null;
  const ramLabel =
    ramTotal && ramUsed != null && ramTotal > 0
      ? `RAM ${(ramUsed / 1024 ** 3).toFixed(1)}/${(ramTotal / 1024 ** 3).toFixed(0)} ГіБ`
      : null;

  return (
    <footer className="c2-statusbar" data-testid="status-bar" aria-label="Рядок стану">
      <div className="c2-statusbar__group">
        {gitRepo ? (
          <span className="c2-statusbar__item" title="Git репозиторій робочої папки">
            <GitBranch size={12} aria-hidden="true" />
            <span>Git{gitDirtyCount > 0 ? ` · ${gitDirtyCount}` : ''}</span>
          </span>
        ) : null}
        <span className="c2-statusbar__item">
          {workspaceName ? workspaceName : 'Незалежний режим'}
        </span>
        {running ? (
          <span className="c2-statusbar__item" style={{ color: 'var(--c2-accent-text)' }}>
            <Loader2 size={12} className="c2-spin" aria-hidden="true" />
            <span>Виконується завдання агента…</span>
          </span>
        ) : null}
      </div>

      <div className="c2-statusbar__group">
        {editorVisible ? (
          <>
            <span className="c2-statusbar__item">UTF-8</span>
            {editorCursor ? (
              <span className="c2-statusbar__item">
                Ряд {editorCursor.lineNumber}, Кол {editorCursor.column}
              </span>
            ) : null}
          </>
        ) : null}
        {ramLabel ? (
          <span className="c2-statusbar__item" title="Використання оперативної пам’яті">
            <Cpu size={12} aria-hidden="true" />
            <span>{ramLabel}</span>
          </span>
        ) : null}
        <span className="c2-statusbar__item">{activeModel}</span>
        <span className="c2-statusbar__item">{ADAPTIVE_LABELS[adaptiveMode]}</span>
        <StatusIndicator
          tone={online ? 'success' : 'danger'}
          label={online ? 'Ollama підключено' : 'Ollama недоступна'}
        />
      </div>
    </footer>
  );
}
