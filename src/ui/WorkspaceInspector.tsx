import { Activity, Cpu, FileCode, Files, Folder, Globe2, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import type {
  AgentRun,
  Audit,
  Chat,
  Entry,
  ExecutionPlan,
  Metrics,
  Project,
  Settings,
  Task,
  Workspace,
} from '../contracts';
import { ProgressBar } from '../../shared/ui/components/Feedback';
import { bytes, chatPresetShortLabels, date, eventName } from './controls';
import { Tree } from './WorkspaceView';

export type InspectorTab = 'files' | 'editor' | 'changes' | 'activity' | 'resources';

const ADAPTIVE_LABELS: Record<Settings['adaptiveMode'], string> = {
  economy: 'Економний',
  auto: 'Збалансований',
  performance: 'Макс. продуктивність',
  manual: 'Ручний',
};

const SCHEDULER_KIND_LABELS: Record<string, string> = {
  interactive_chat: 'Інтерактивний чат',
  plan_resume: 'Виконання плану',
  background_autonomy: 'Фонова автономність',
  memory_consolidation: 'Консолідація пам’яті',
  calibration: 'Калібрування',
};

export interface WorkspaceInspectorProps {
  tab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  space?: Workspace;
  project?: Project;
  workspaces: Workspace[];
  tree: Entry[];
  pending: boolean;
  busy: boolean;
  health?: Metrics;
  settings?: Settings;
  chat?: Chat;
  activeRun?: AgentRun;
  plans: ExecutionPlan[];
  tasks: Task[];
  audit: Audit[];
  nextCycle: number | null;
  activeModel: string;
  tools?: ReactNode;
  hidden?: boolean;
  canSwitchBrowser?: boolean;
  onSwitchToBrowser?: () => void;
  onOpenFolder: (workspaceId: string) => void;
  onSelectProjectFolder: (workspaceId: string) => void;
  onRefreshTree: () => void;
  onOpenEntry: (entry: Entry) => void;
  onPickFolder: () => void;
}

export function WorkspaceInspector({
  tab,
  onChangeTab,
  space,
  project,
  workspaces,
  tree,
  pending,
  busy,
  health,
  settings,
  chat,
  activeRun,
  plans,
  tasks,
  audit,
  nextCycle,
  activeModel,
  tools,
  hidden,
  canSwitchBrowser,
  onSwitchToBrowser,
  onOpenFolder,
  onSelectProjectFolder,
  onRefreshTree,
  onOpenEntry,
  onPickFolder,
}: WorkspaceInspectorProps) {
  const projectFolders = project
    ? workspaces.filter(ws => project.workspaceIds.includes(ws.id) && ws.directory === 1 && ws.origin !== 'attachment_legacy')
    : [];
  const activePlan = plans.find(p => ['planning', 'running', 'paused', 'verifying'].includes(p.status));
  const openTasks = tasks.filter(t => t.status === 'open').slice(0, 6);
  const currentPreset = chat?.permissionPolicy?.preset ?? (space ? 'full' : 'none');

  const cpuPercent = health?.telemetry?.cpuLoadPercent ?? (health?.cpu != null ? Math.round(health.cpu) : null);
  const ramTotal = health?.telemetry?.ramTotalBytes ?? health?.ramTotal ?? null;
  const ramUsed = health?.telemetry?.ramUsedBytes ?? health?.ram ?? null;
  const ramPercent = ramTotal && ramUsed != null && ramTotal > 0 ? Math.min(100, Math.round((ramUsed / ramTotal) * 100)) : null;

  const dedicatedTotal = health?.hardware?.totalDedicatedVramBytes ?? health?.vramTotal ?? health?.telemetry?.vramTotalBytes ?? null;
  const dedicatedUsed = health?.telemetry?.vramUsedBytes ?? health?.vram ?? null;
  const vramPercent = dedicatedTotal && dedicatedUsed != null && dedicatedTotal > 0 ? Math.min(100, Math.round((dedicatedUsed / dedicatedTotal) * 100)) : null;
  const sharedVram = health?.hardware?.totalSharedVramBytes ?? null;
  const cpuOffload = health?.telemetry?.cpuOffloadBytes ?? null;
  const deferredOps = (health?.inferenceTelemetry ?? []).filter(item => item.status === 'deferred').slice(0, 4);

  const showTools = Boolean(tools && (tab === 'files' || tab === 'editor' || tab === 'changes' || tab === 'activity'));

  return (
    <div className="inspector__body" hidden={hidden} style={{ flex: 1, minHeight: 0, display: hidden ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div className="c2-right__header inspector__header">
        <div className="c2-tabs inspector__tabs" role="tablist" aria-label="Вкладки інспектора робочого контексту">
          <button
            type="button"
            role="tab"
            id="inspector-tab-files"
            aria-selected={tab === 'files'}
            aria-controls="inspector-panel-files"
            className={'c2-tab inspector__tab' + (tab === 'files' ? ' c2-tab--active inspector__tab--active' : '')}
            onClick={() => onChangeTab('files')}
          >
            <Folder size={14} aria-hidden="true" />
            <span>Файли</span>
          </button>
          {tools && ([['editor', 'Редактор', FileCode], ['changes', 'Зміни', Files]] as const).map(([mode, label, Icon]) => (
            <button
              type="button"
              role="tab"
              key={mode}
              id={`inspector-tab-${mode}`}
              aria-selected={tab === mode}
              aria-controls="inspector-workspace-tools"
              className={'c2-tab inspector__tab' + (tab === mode ? ' c2-tab--active inspector__tab--active' : '')}
              onClick={() => onChangeTab(mode)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
          <button
            type="button"
            role="tab"
            id="inspector-tab-activity"
            aria-selected={tab === 'activity'}
            aria-controls="inspector-panel-activity"
            className={'c2-tab inspector__tab' + (tab === 'activity' ? ' c2-tab--active inspector__tab--active' : '')}
            onClick={() => onChangeTab('activity')}
          >
            <Activity size={14} aria-hidden="true" />
            <span>Активність</span>
          </button>
          <button
            type="button"
            role="tab"
            id="inspector-tab-resources"
            aria-selected={tab === 'resources'}
            aria-controls="inspector-panel-resources"
            className={'c2-tab inspector__tab' + (tab === 'resources' ? ' c2-tab--active inspector__tab--active' : '')}
            onClick={() => onChangeTab('resources')}
          >
            <Cpu size={14} aria-hidden="true" />
            <span>Ресурси</span>
          </button>
        </div>
        {canSwitchBrowser && onSwitchToBrowser && (
          <div className="c2-right__controls">
            <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm inspector__switch" onClick={onSwitchToBrowser}>
              <Globe2 size={13} aria-hidden="true" />
              <span>Браузер</span>
            </button>
          </div>
        )}
      </div>

      <div className="c2-right__body inspector__content" style={{ flexDirection: 'column', overflow: 'hidden' }}>
        {tab === 'files' && (
          <section
            id="inspector-panel-files"
            role="tabpanel"
            aria-labelledby="inspector-tab-files"
            className="inspector__section"
            style={{ display: tools ? 'grid' : 'flex', flexDirection: 'column', gap: 'var(--c2-space-2)', padding: tools ? '0' : 'var(--c2-space-3)', flex: tools ? '0 0 auto' : 1, minHeight: 0 }}
          >
            {space ? (
              <>
                {!tools && (
                  <div className="c2-pane-toolbar inspector__folder-bar">
                    <button type="button" className="c2-pane-toolbar__title inspector__space" title={space.root} onClick={() => onOpenFolder(space.id)}>
                      {space.name}
                    </button>
                    <button type="button" className="c2-btn c2-btn--icon c2-btn--sm" aria-label="Оновити дерево файлів" title="Оновити дерево файлів" onClick={onRefreshTree}>
                      <RefreshCw size={14} />
                    </button>
                  </div>
                )}
                {projectFolders.length > 1 && (
                  <div style={{ padding: 'var(--c2-space-1) var(--c2-space-2)', borderBottom: '1px solid var(--c2-border-subtle)' }}>
                    <select
                      className="c2-select"
                      aria-label="Перемкнути папку проєкту"
                      value={space.id}
                      onChange={event => onSelectProjectFolder(event.target.value)}
                    >
                      {projectFolders.map(folder => (
                        <option key={folder.id} value={folder.id}>{folder.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                {!tools && (tree.length > 0 ? (
                  <Tree items={tree.slice(0, 60)} open={onOpenEntry} />
                ) : (
                  <p className="muted">Папка порожня або читання файлів вимкнено правами доступу.</p>
                ))}
              </>
            ) : (
              <div className="c2-state-box inspector__empty">
                <p className="muted">Робочу папку до цього чату ще не прив’язано.</p>
                {project && projectFolders.length > 0 ? (
                  <select className="c2-select" aria-label="Перемкнути папку проєкту" value="" onChange={event => onSelectProjectFolder(event.target.value)}>
                    <option value="">Вибрати папку проєкту</option>
                    {projectFolders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                  </select>
                ) : (
                  <button type="button" className="c2-btn c2-btn--secondary c2-btn--sm" onClick={onPickFolder}>
                    <Folder size={14} />Вибрати робочу папку
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        <div
          id="inspector-workspace-tools"
          role={tab === 'editor' || tab === 'changes' ? 'tabpanel' : undefined}
          aria-labelledby={tab === 'editor' || tab === 'changes' ? `inspector-tab-${tab}` : undefined}
          style={{ display: showTools ? 'flex' : 'none', flex: tab === 'activity' ? '0 0 auto' : 1, minHeight: 0, minWidth: 0, flexDirection: 'column', overflow: 'hidden' }}
        >
          {tools}
        </div>

        {tab === 'activity' && (
          <section
            id="inspector-panel-activity"
            role="tabpanel"
            aria-labelledby="inspector-tab-activity"
            className="c2-panel-list c2-scroll inspector__section"
          >
            <div className="c2-surface">
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Стан агента</span>
                <b className="c2-kv-row__val">{pending || busy ? 'Працює' : health?.online ? 'Готовий' : 'Офлайн'}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Ефективний доступ</span>
                <b className="c2-kv-row__val">{space ? chatPresetShortLabels[currentPreset] : 'Лише чат'}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Автономність</span>
                <b className="c2-kv-row__val">{settings?.autonomous && !settings.gameMode ? 'Активна' : 'Вимкнена'}</b>
              </div>
              {nextCycle && (
                <div className="c2-kv-row">
                  <span className="c2-kv-row__key">Наступний цикл</span>
                  <b className="c2-kv-row__val">{date(nextCycle)}</b>
                </div>
              )}
            </div>

            {activeRun && (
              <div className="c2-surface">
                <strong className="c2-surface__title">Поточний запуск</strong>
                <small className="muted">Статус: {activeRun.status} · Ітерацій: {activeRun.iterations}</small>
                {activeRun.operations.slice(-4).map(op => (
                  <div className="c2-kv-row" key={op.operationId}>
                    <span className="c2-kv-row__key">{op.label}</span>
                    <b className="c2-kv-row__val">{op.status}</b>
                  </div>
                ))}
              </div>
            )}

            {activePlan && (
              <div className="c2-surface">
                <strong className="c2-surface__title">План виконання</strong>
                <small className="muted">Статус: {activePlan.status} · Етапів: {activePlan.stages.length}</small>
                {activePlan.status === 'paused' && (
                  <small className="muted">Призупинено — очікує продовження користувачем.</small>
                )}
              </div>
            )}

            <div className="c2-surface">
              <strong className="c2-surface__title">Відкриті завдання</strong>
              {openTasks.length ? (
                openTasks.map(item => <p key={item.id}>{item.title}</p>)
              ) : (
                <span className="muted">Немає відкритих завдань</span>
              )}
            </div>

            <div className="c2-surface">
              <strong className="c2-surface__title">Останні події</strong>
              {audit.length === 0 ? (
                <span className="muted">Журнал подій порожній.</span>
              ) : (
                audit.slice(0, 6).map(item => (
                  <details key={item.id}>
                    <summary style={{ display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }}>
                      <span>{eventName(item.kind)}</span>
                      <small className="muted">{date(item.created)}</small>
                    </summary>
                    <small className="muted">{item.kind}</small>
                  </details>
                ))
              )}
            </div>
          </section>
        )}

        {tab === 'resources' && (
          <section
            id="inspector-panel-resources"
            role="tabpanel"
            aria-labelledby="inspector-tab-resources"
            className="c2-panel-list c2-scroll inspector__section"
          >
            <div className="c2-surface">
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Ollama</span>
                <b className="c2-kv-row__val">{health?.online ? 'Підключено' : 'Недоступна'}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Активна модель</span>
                <b className="c2-kv-row__val">{activeModel}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Режим продуктивності</span>
                <b className="c2-kv-row__val">{settings ? ADAPTIVE_LABELS[settings.adaptiveMode] : 'Недоступно'}</b>
              </div>
            </div>

            <div className="c2-surface">
              <div className="c2-metric-row">
                <div className="c2-metric-row__head">
                  <span className="c2-kv-row__key">CPU</span>
                  <b>{cpuPercent != null ? `${Math.round(cpuPercent)}%` : 'Недоступно'}</b>
                </div>
                {cpuPercent != null && <ProgressBar value={cpuPercent} tone={cpuPercent > 85 ? 'warning' : 'accent'} ariaLabel="Навантаження CPU" />}
              </div>

              <div className="c2-metric-row">
                <div className="c2-metric-row__head">
                  <span className="c2-kv-row__key">RAM</span>
                  <b>{ramUsed != null && ramTotal != null ? `${bytes(ramUsed)} / ${bytes(ramTotal)}` : 'Недоступно'}</b>
                </div>
                {ramPercent != null && <ProgressBar value={ramPercent} tone={ramPercent > 85 ? 'warning' : 'accent'} ariaLabel="Використання RAM" />}
              </div>

              <div className="c2-metric-row">
                <div className="c2-metric-row__head">
                  <span className="c2-kv-row__key">Dedicated VRAM</span>
                  <b>{dedicatedTotal != null ? (dedicatedUsed != null ? `${bytes(dedicatedUsed)} / ${bytes(dedicatedTotal)}` : `${bytes(dedicatedTotal)} доступно`) : 'Недоступно'}</b>
                </div>
                {vramPercent != null && <ProgressBar value={vramPercent} tone={vramPercent > 90 ? 'danger' : 'accent'} ariaLabel="Dedicated VRAM" />}
              </div>
            </div>

            <div className="c2-surface">
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Shared GPU пам’ять</span>
                <b className="c2-kv-row__val">{sharedVram != null ? bytes(sharedVram) : 'Недоступно'}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">VRAM моделі</span>
                <b className="c2-kv-row__val">{health?.vram != null ? bytes(health.vram) : 'Не завантажено'}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">CPU offload</span>
                <b className="c2-kv-row__val">{cpuOffload != null ? bytes(cpuOffload) : 'Немає даних'}</b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Черга інференсу</span>
                <b className="c2-kv-row__val">
                  {health?.scheduler?.activeKind
                    ? `${SCHEDULER_KIND_LABELS[health.scheduler.activeKind] ?? health.scheduler.activeKind} (+${health.scheduler.queuedCount})`
                    : health?.scheduler ? `Вільна (у черзі: ${health.scheduler.queuedCount})` : 'Недоступно'}
                </b>
              </div>
              <div className="c2-kv-row">
                <span className="c2-kv-row__key">Калібрування</span>
                <b className="c2-kv-row__val">{health?.calibrationActive ? `${health.calibrationActive.modelName} (${health.calibrationActive.progress}%)` : 'Не активне'}</b>
              </div>
            </div>

            {deferredOps.length > 0 && (
              <div className="c2-surface">
                <strong className="c2-surface__title">Відкладені фонові операції</strong>
                {deferredOps.map(op => (
                  <div className="c2-kv-row" key={op.id}>
                    <span className="c2-kv-row__key">{SCHEDULER_KIND_LABELS[op.kind] ?? op.kind}</span>
                    <b className="c2-kv-row__val">{op.deferredReason ?? 'відкладено'}</b>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
