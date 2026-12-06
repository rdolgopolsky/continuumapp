import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Clock, FileCode2, GitCompare, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import type { AgentOperation, AgentRun, ExecutionStopReason, FileChange, OperationStatus, PlanStatus, TaskProfileKind } from '../contracts';
import { api, date, imageSource } from './controls';
import type { ImageAttachment } from '../contracts';

const stopReasonLabels: Record<ExecutionStopReason, string> = {
  completed: 'Завершено',
  partial: 'Часткове виконання',
  budget_exhausted: 'Призупинено через бюджет',
  no_progress: 'Призупинено через відсутність прогресу',
  permission_denied: 'Немає дозволу',
  dependency_unavailable: 'Недоступна залежність',
  execution_error: 'Помилка виконання',
  user_cancelled: 'Скасовано користувачем',
};

const planStatusNames: Record<PlanStatus, string> = {
  planning: 'Планування',
  running: 'Виконується',
  paused: 'Призупинено',
  verifying: 'Перевірка',
  completed: 'Завершено',
  failed: 'Не завершено',
  cancelled: 'Скасовано',
};

const profileLabels: Record<TaskProfileKind, string> = {
  chat: 'Звичайний чат',
  file_analysis: 'Аналіз файлів',
  simple_code: 'Простий код',
  complex_diagnostics: 'Складна діагностика',
  architecture_planning: 'Архітектурний план',
  refactoring: 'Рефакторинг',
  tool_execution: 'Інструменти і команди',
  final_verification: 'Фінальна верифікація',
  autonomous_reflection: 'Автономна рефлексія',
  memory_consolidation: 'Консолідація пам’яті',
};

const statusLabels: Record<OperationStatus, string> = {
  pending: 'Очікує',
  running: 'Виконується',
  completed: 'Завершено',
  failed: 'Помилка',
  cancelled: 'Скасовано',
  awaiting_approval: 'Очікує дозволу',
};

const changeLabels: Record<FileChange['kind'], string> = {
  create: 'Створено',
  edit: 'Редаговано',
  delete: 'Видалено',
  rename: 'Перейменовано',
};

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function formatSeconds(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  return sec + ' ' + plural(sec, 'секунду', 'секунди', 'секунд');
}

function StatusIcon({ status }: { status: OperationStatus }) {
  if (status === 'running') return <Loader2 size={14} className="activity__spin" />;
  if (status === 'completed') return <CheckCircle2 size={14} />;
  if (status === 'failed') return <AlertCircle size={14} />;
  if (status === 'cancelled') return <XCircle size={14} />;
  if (status === 'awaiting_approval') return <ShieldAlert size={14} />;
  return <Clock size={14} />;
}

export function ActivityBlock({
  run,
  onOpenFile,
}: {
  run: AgentRun;
  onOpenFile?: (workspaceId: string, path: string, revisionId?: string, diff?: boolean) => void;
}) {
  const [manualOpen, setManualOpen] = useState<boolean>();
  const [changesOpen, setChangesOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [preview,setPreview] = useState<{attachmentId:string; image?:string}>();

  async function openImage(ref:ImageAttachment) {
    try {
      const report = await api.browser({chat:run.chatId,action:'artifact',value:ref.attachmentId,second:ref.artifactId});
      setPreview({attachmentId:ref.attachmentId,image:report.screenshot});
    } catch {
      setPreview({attachmentId:ref.attachmentId});
    }
  }

  useEffect(() => {
    if (run.status !== 'running') return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [run.status]);

  useEffect(() => {
    setManualOpen(undefined);
  }, [run.id, run.status]);

  const expanded = manualOpen !== undefined ? manualOpen : run.status === 'running';
  const totalOps = run.operations.length;
  const failedOps = run.operations.filter(item => item.status === 'failed').length;
  const elapsedMs = Math.max(0, (run.finishedAt ?? now) - run.startedAt);
  const currentOp = [...run.operations].reverse().find(item => item.status === 'running' || item.status === 'awaiting_approval') ?? run.operations.at(-1);

  let summaryText = '';
  if (run.status === 'running') {
    summaryText = currentOp
      ? currentOp.label + (currentOp.target ? ': ' + currentOp.target : '') + ' · ' + formatSeconds(elapsedMs)
      : 'Виконується завдання · ' + formatSeconds(elapsedMs);
  } else if (run.status === 'cancelled') {
    summaryText = 'Виконання скасовано' + (totalOps ? ' (' + totalOps + ' ' + plural(totalOps, 'операція', 'операції', 'операцій') + ')' : '');
  } else if (run.planStatus && run.planStatus !== 'completed' && run.planStatus !== run.status) {
    summaryText = (run.stopReason ? stopReasonLabels[run.stopReason] : 'Не завершено') + ' · План: ' + planStatusNames[run.planStatus];
  } else if (failedOps > 0 || run.status === 'failed') {
    const errCount = Math.max(1, failedOps);
    summaryText = (run.stopReason && run.stopReason !== 'execution_error' ? stopReasonLabels[run.stopReason] + ' · ' : '') +
      'Виконано ' + totalOps + ' ' + plural(totalOps, 'операцію', 'операції', 'операцій') + ', ' + errCount + ' ' + plural(errCount, 'помилка', 'помилки', 'помилок');
  } else {
    summaryText = 'Виконано ' + totalOps + ' ' + plural(totalOps, 'операцію', 'операції', 'операцій') + ' за ' + formatSeconds(elapsedMs);
  }

  return <section className={'activity activity--' + run.status} aria-label="Активність агента">
    <button
      type="button"
      className="activity__header"
      aria-expanded={expanded}
      onClick={() => setManualOpen(!expanded)}
    >
      <span className="activity__chevron">{expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
      {run.status === 'running' && <span className="activity__pulse" aria-hidden="true" />}
      <span className="activity__summary">{summaryText}</span>
      {run.stopReason && run.stopReason !== 'completed' && (
        <span className="activity__adaptive-badge">{stopReasonLabels[run.stopReason]}</span>
      )}
      <span className="activity__meta">{run.changes.length > 0 ? run.changes.length + ' ' + plural(run.changes.length, 'зміна', 'зміни', 'змін') : ''}</span>
    </button>

      {expanded && <div className="activity__body">
      {run.adaptive && <div className="activity__adaptive" aria-label="Адаптивні параметри генерації">
        <div className="activity__adaptive-top">
          <span className="activity__adaptive-badge">
            {run.adaptive.mode === 'economy' ? 'Економний' : run.adaptive.mode === 'performance' ? 'Макс. продуктивність' : run.adaptive.mode === 'auto' ? 'Збалансований' : 'Ручний'}
          </span>
          {run.modelBinding && <span className="activity__adaptive-badge">{run.modelBinding.modelName}</span>}
          <strong>{profileLabels[run.adaptive.currentProfile]}</strong>
          {run.adaptive.currentStageTitle && <span className="activity__adaptive-stage">· {run.adaptive.currentStageTitle}</span>}
          {run.adaptive.escalations > 0 && <span className="activity__adaptive-badge">Ескалацій: {run.adaptive.escalations}</span>}
        </div>
        <div className="activity__adaptive-grid">
          <span>Контекст: <b>{run.adaptive.currentParams.contextWindow}</b></span>
          <span>Генерація: <b>{run.adaptive.currentParams.maxOutputTokens}</b></span>
          <span>Темп.: <b>{run.adaptive.currentParams.temperature}</b></span>
          <span>Thinking: <b>{run.adaptive.currentParams.thinking ? 'Увімк.' : 'Вимк.'}</b></span>
          <span>Токени (вх/вих): <b>{run.adaptive.actualPromptTokens} / {run.adaptive.actualOutputTokens}</b></span>
          <span>VRAM: <b>{run.adaptive.vramUsedMb !== null ? run.adaptive.vramUsedMb + ' МБ' : 'н/д'}</b></span>
          <span>Час: <b>{run.adaptive.totalDurationMs > 0 ? Math.round(run.adaptive.totalDurationMs / 100) / 10 + ' с' : formatSeconds(elapsedMs)}</b></span>
        </div>
        <div className="activity__adaptive-reason">{run.adaptive.currentParams.reason}</div>
        {run.adaptive.vramAdvisory && <div className="activity__adaptive-advisory">{run.adaptive.vramAdvisory}</div>}
        {run.adaptive.changes.length > 0 && <div className="activity__adaptive-changes">
          <button type="button" className="activity__chip-link" onClick={() => setChangesOpen(!changesOpen)}>
            {changesOpen ? 'Сховати історію змін (' + run.adaptive.changes.length + ')' : 'Зміни параметрів (' + run.adaptive.changes.length + ')'}
          </button>
          {changesOpen && <ul className="activity__adaptive-list">
            {run.adaptive.changes.map((item, idx) => <li key={idx}>
              <span>{profileLabels[item.profile]} · ctx {item.to.contextWindow}, gen {item.to.maxOutputTokens}, t={item.to.temperature}{item.to.thinking ? ', think' : ''}</span>
              <small> — {item.reason}</small>
            </li>)}
          </ul>}
        </div>}
      </div>}
      {Boolean(run.activatedSkills?.length) && <div className="activity__skills">
        <span className="activity__skills-label">Активовані навички:</span>
        {run.activatedSkills?.map(sk => <span className="activity__skill-chip" key={sk.skillId}>
          <b>${sk.slug}</b>
          <small>{sk.reason} · ~{sk.estimatedTokens} ткн</small>
          {sk.resourcesLoaded.length > 0 && <small>· ресурси: {sk.resourcesLoaded.join(', ')}</small>}
        </span>)}
      </div>}
      <div className="activity__list">
        {run.operations.map((op: AgentOperation) => <div className={'activity__item activity__item--' + op.status} key={op.operationId}>
          <div className="activity__item-top">
            <span className="activity__status"><StatusIcon status={op.status} /><span>{statusLabels[op.status]}</span></span>
            <strong className="activity__label">{op.label}</strong>
            {op.target && <code className="activity__target">{op.target}</code>}
            <span className="activity__tool">{op.tool}</span>
            <span className="activity__time">{date(op.startedAt)}{op.durationMs !== undefined ? ' · ' + op.durationMs + ' мс' : ''}</span>
          </div>
          {op.result && <div className="activity__detail">{op.result}</div>}
          {op.error && <div className="activity__error">{op.error}</div>}
          {op.imageAttachment && <button type="button" className="button activity__btn" onClick={() => {
            if (!op.imageAttachment) return;
            if (preview?.attachmentId === op.imageAttachment.attachmentId) setPreview(undefined);
            else void openImage(op.imageAttachment);
          }}>{preview?.attachmentId === op.imageAttachment.attachmentId ? 'Приховати скриншот' : 'Відкрити скриншот'}</button>}
          {preview && preview.attachmentId === op.imageAttachment?.attachmentId && (preview.image
            ? <img className="browser__screenshot" src={imageSource(preview.image)} alt="Зображення операції" />
            : <p role="alert">Скриншот недоступний.</p>)}
        </div>)}
      </div>

      {run.changes.length > 0 && <div className="activity__files">
        <div className="activity__files-title">Змінені файли</div>
        {run.changes.map((change, index) => <div className="activity__file" key={change.path + ':' + index}>
          <span className={'activity__badge activity__badge--' + change.kind}>{changeLabels[change.kind]}</span>
          <code className="activity__file-path">{change.previousPath ? change.previousPath + ' -> ' + change.path : change.path}</code>
          {(change.added > 0 || change.removed > 0) && <span className="activity__diff-stats">+{change.added} / -{change.removed}</span>}
          {onOpenFile && run.workspaceId && change.kind !== 'delete' && <div className="activity__file-actions">
            <button type="button" className="button activity__btn" onClick={() => onOpenFile(run.workspaceId, change.path, undefined, false)}><FileCode2 size={13} />Відкрити</button>
            {change.revisionId && <button type="button" className="button activity__btn" onClick={() => onOpenFile(run.workspaceId, change.path, change.revisionId, true)}><GitCompare size={13} />Diff</button>}
          </div>}
        </div>)}
      </div>}
    </div>}

    {!expanded && run.status !== 'running' && (run.changes.length > 0 || Boolean(run.activatedSkills?.length) || Boolean(run.adaptive)) && <div className="activity__compact-files">
      {run.adaptive && <span className="activity__skill-chip">
        <b>{profileLabels[run.adaptive.currentProfile]}</b>
        <small>ctx {run.adaptive.currentParams.contextWindow} · gen {run.adaptive.currentParams.maxOutputTokens} · t={run.adaptive.currentParams.temperature}{run.adaptive.vramUsedMb !== null ? ' · ' + run.adaptive.vramUsedMb + ' МБ' : ''}</small>
      </span>}
      {run.activatedSkills?.map(sk => <span className="activity__skill-chip" key={'c:' + sk.skillId}>
        <b>${sk.slug}</b>
        <small>{sk.reason}</small>
      </span>)}
      {run.changes.map((change, index) => <span className="activity__file-chip" key={change.path + ':c:' + index}>
        <span>{changeLabels[change.kind]}: {change.path}</span>
        {(change.added > 0 || change.removed > 0) && <b>+{change.added}/-{change.removed}</b>}
        {onOpenFile && run.workspaceId && change.kind !== 'delete' && <button type="button" className="activity__chip-link" onClick={() => onOpenFile(run.workspaceId, change.path, change.revisionId, Boolean(change.revisionId))}>Переглянути</button>}
      </span>)}
    </div>}
  </section>;
}
