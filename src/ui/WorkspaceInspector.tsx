import { Activity, Cpu, FileCode, Files, Folder, RefreshCw } from 'lucide-react';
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

  return (
    <div className="inspector__body" hidden={hidden}>
      <div className="inspector__header">
        <div className="inspector__tabs" role="tablist" aria-label="Вкладки інспектора робочого контексту">
          <button
            type="button"
            role="tab"
            id="inspector-tab-files"
            aria-selected={tab === 'files'}
            aria-controls="inspector-panel-files"
            className={'inspector__tab' + (tab === 'files' ? ' inspector__tab--active' : '')}
            onClick={() => onChangeTab('files')}
          >
            <Folder size={14} />
            <span>Файли</span>
          </button>
          {tools && ([['editor', 'Редактор', FileCode], ['changes', 'Зміни', Files]] as const).map(([mode, label, Icon]) => (
            <button type="button" role="tab" key={mode} id={`inspector-tab-${mode}`} aria-selected={tab === mode} aria-controls="inspector-workspace-tools"
              className={'inspector__tab' + (tab === mode ? ' inspector__tab--active' : '')} onClick={() => onChangeTab(mode)}><Icon size={14} /><span>{label}</span></button>
          ))}
          <button
            type="button"
            role="tab"
            id="inspector-tab-activity"
            aria-selected={tab === 'activity'}
            aria-controls="inspector-panel-activity"
            className={'inspector__tab' + (tab === 'activity' ? ' inspector__tab--active' : '')}
            onClick={() => onChangeTab('activity')}
          >
            <Activity size={14} />
            <span>Активність</span>
          </button>
          <button
            type="button"
            role="tab"
            id="inspector-tab-resources"
            aria-selected={tab === 'resources'}
            aria-controls="inspector-panel-resources"
            className={'inspector__tab' + (tab === 'resources' ? ' inspector__tab--active' : '')}
            onClick={() => onChangeTab('resources')}
          >
            <Cpu size={14} />
            <span>Ресурси</span>
          </button>
        </div>
        {canSwitchBrowser && onSwitchToBrowser && (
          <button type="button" className="button inspector__switch" onClick={onSwitchToBrowser}>
            Браузер
          </button>
        )}
      </div>

      <div className="inspector__content">
        {tab === 'files' && (
          <section
            id="inspector-panel-files"
            role="tabpanel"
            aria-labelledby="inspector-tab-files"
            className="inspector__section"
          >
            {space ? (
              <>
                <div className="inspector__folder-bar">
                  <button type="button" className="button inspector__space" title={space.root} onClick={() => onOpenFolder(space.id)}>
                    {space.name}
                  </button>
                  <button type="button" className="icon-button" aria-label="Оновити дерево файлів" title="Оновити дерево файлів" onClick={onRefreshTree}>
                    <RefreshCw size={14} />
                  </button>
                </div>
                {projectFolders.length > 1 && (
                  <select
                    aria-label="Перемкнути папку проєкту"
                    value={space.id}
                    onChange={event => onSelectProjectFolder(event.target.value)}
                  >
                    {projectFolders.map(folder => (
                      <option key={folder.id} value={folder.id}>{folder.name}</option>
                    ))}
                  </select>
                )}
                {!tools && (tree.length > 0 ? (
                  <Tree items={tree.slice(0, 60)} open={onOpenEntry} />
                ) : (
                  <p className="muted">Папка порожня або читання файлів вимкнено правами доступу.</p>
                ))}
              </>
            ) : (
              <div className="inspector__empty">
                <p className="muted">Робочу папку до цього чату ще не прив’язано.</p>
                {project && projectFolders.length > 0 ? <select aria-label="Перемкнути папку проєкту" value="" onChange={event => onSelectProjectFolder(event.target.value)}>
                  <option value="">Вибрати папку проєкту</option>{projectFolders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                </select> : <button type="button" className="button" onClick={onPickFolder}><Folder size={14} />Вибрати робочу папку</button>}
              </div>
            )}
          </section>
        )}
        <div id="inspector-workspace-tools" role={tab === 'editor' || tab === 'changes' ? 'tabpanel' : undefined} aria-labelledby={tab === 'editor' || tab === 'changes' ? `inspector-tab-${tab}` : undefined}>{tools}</div>

        {tab === 'activity' && (
          <section
            id="inspector-panel-activity"
            role="tabpanel"
            aria-labelledby="inspector-tab-activity"
            className="inspector__section"
          >
            <div className="inspector__row">
              <span>Стан агента</span>
              <b>{pending || busy ? 'Працює' : health?.online ? 'Готовий' : 'Офлайн'}</b>
            </div>
            <div className="inspector__row">
              <span>Ефективний доступ</span>
              <b>{space ? chatPresetShortLabels[currentPreset] : 'Лише чат'}</b>
            </div>
            <div className="inspector__row">
              <span>Автономність</span>
              <b>{settings?.autonomous && !settings.gameMode ? 'Активна' : 'Вимкнена'}</b>
            </div>
            {nextCycle && (
              <div className="inspector__row">
                <span>Наступний цикл</span>
                <b>{date(nextCycle)}</b>
              </div>
            )}

            {activeRun && (
              <div className="inspector__card">
                <strong>Поточний запуск</strong>
                <small>Статус: {activeRun.status} · Ітерацій: {activeRun.iterations}</small>
                {activeRun.operations.slice(-4).map(op => (
                  <div className="inspector__row" key={op.operationId}>
                    <span>{op.label}</span>
                    <b>{op.status}</b>
                  </div>
                ))}
              </div>
            )}

            {activePlan && (
              <div className="inspector__card">
                <strong>План виконання</strong>
                <small>Статус: {activePlan.status} · Етапів: {activePlan.stages.length}</small>
                {activePlan.status === 'paused' && (
                  <small className="muted">Призупинено — очікує продовження користувачем.</small>
                )}
              </div>
            )}

            <div className="inspector__group">
              <strong>Відкриті завдання</strong>
              {openTasks.length ? (
                openTasks.map(item => <p className="inspector__task" key={item.id}>{item.title}</p>)
              ) : (
                <span className="muted">Немає відкритих завдань</span>
              )}
            </div>

            <div className="inspector__group">
              <strong>Останні події</strong>
              {audit.length === 0 ? (
                <span className="muted">Журнал подій порожній.</span>
              ) : (
                audit.slice(0, 6).map(item => (
                  <details className="inspector__audit" key={item.id}>
                    <summary>
                      <span>{eventName(item.kind)}</span>
                      <small>{date(item.created)}</small>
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
            className="inspector__section"
          >
            <div className="inspector__row">
              <span>Ollama</span>
              <b>{health?.online ? 'Підключено' : 'Недоступна'}</b>
            </div>
            <div className="inspector__row">
              <span>Активна модель</span>
              <b>{activeModel}</b>
            </div>
            <div className="inspector__row">
              <span>Режим продуктивності</span>
              <b>{settings ? ADAPTIVE_LABELS[settings.adaptiveMode] : 'Недоступно'}</b>
            </div>

            <div className="inspector__meter">
              <div className="inspector__row">
                <span>CPU</span>
                <b>{cpuPercent != null ? `${Math.round(cpuPercent)}%` : 'Недоступно'}</b>
              </div>
              {cpuPercent != null && (
                <div className="inspector__bar"><div className="inspector__bar-fill" style={{ width: `${Math.min(100, Math.max(0, cpuPercent))}%` }} /></div>
              )}
            </div>

            <div className="inspector__meter">
              <div className="inspector__row">
                <span>RAM</span>
                <b>{ramUsed != null && ramTotal != null ? `${bytes(ramUsed)} / ${bytes(ramTotal)}` : 'Недоступно'}</b>
              </div>
              {ramPercent != null && (
                <div className="inspector__bar"><div className="inspector__bar-fill" style={{ width: `${ramPercent}%` }} /></div>
              )}
            </div>

            <div className="inspector__meter">
              <div className="inspector__row">
                <span>Dedicated VRAM</span>
                <b>{dedicatedTotal != null ? (dedicatedUsed != null ? `${bytes(dedicatedUsed)} / ${bytes(dedicatedTotal)}` : `${bytes(dedicatedTotal)} доступно`) : 'Недоступно'}</b>
              </div>
              {vramPercent != null && (
                <div className="inspector__bar"><div className="inspector__bar-fill" style={{ width: `${vramPercent}%` }} /></div>
              )}
            </div>

            <div className="inspector__row">
              <span>Shared GPU пам’ять</span>
              <b>{sharedVram != null ? bytes(sharedVram) : 'Недоступно'}</b>
            </div>
            <div className="inspector__row">
              <span>VRAM моделі</span>
              <b>{health?.vram != null ? bytes(health.vram) : 'Не завантажено'}</b>
            </div>
            <div className="inspector__row">
              <span>CPU offload</span>
              <b>{cpuOffload != null ? bytes(cpuOffload) : 'Немає даних'}</b>
            </div>
            <div className="inspector__row">
              <span>Черга інференсу</span>
              <b>
                {health?.scheduler?.activeKind
                  ? `${SCHEDULER_KIND_LABELS[health.scheduler.activeKind] ?? health.scheduler.activeKind} (+${health.scheduler.queuedCount})`
                  : health?.scheduler ? `Вільна (у черзі: ${health.scheduler.queuedCount})` : 'Недоступно'}
              </b>
            </div>
            <div className="inspector__row">
              <span>Калібрування</span>
              <b>{health?.calibrationActive ? `${health.calibrationActive.modelName} (${health.calibrationActive.progress}%)` : 'Не активне'}</b>
            </div>

            {deferredOps.length > 0 && (
              <div className="inspector__group">
                <strong>Відкладені фонові операції</strong>
                {deferredOps.map(op => (
                  <div className="inspector__row" key={op.id}>
                    <span>{SCHEDULER_KIND_LABELS[op.kind] ?? op.kind}</span>
                    <b>{op.deferredReason ?? 'відкладено'}</b>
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
