import { CloudCost } from './CloudCost';
import { taskBudgetLimits } from '../contracts';
import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCode2,
  Loader2,
  Pause,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { ExecutionPlan, ExecutionStopReason, PlanStage, PlanStageStatus, PlanStatus, TaskProfileKind } from '../contracts';
import { ProgressBar } from '../../shared/ui/components/Feedback';

const stopReasonLabels: Record<ExecutionStopReason, string> = {
  completed: 'Завершено',
  partial: 'Часткове виконання',
  budget_exhausted: 'Бюджет вичерпано',
  time_limit_reached: 'Досягнуто ліміт часу',
  token_budget_exhausted: 'Вичерпано бюджет токенів',
  model_load_error: 'Помилка завантаження моделі',
  iteration_limit: 'Досягнуто ліміт ітерацій',
  tool_limit: 'Досягнуто ліміт інструментів',
  no_progress: 'Без прогресу',
  permission_denied: 'Немає дозволу',
  dependency_unavailable: 'Недоступна залежність',
  execution_error: 'Помилка виконання',
  user_cancelled: 'Зупинено користувачем',
};

const adaptiveProfileNames: Record<TaskProfileKind, string> = {
  chat: 'Звичайний чат',
  file_analysis: 'Аналіз файлів',
  simple_code: 'Простий код',
  complex_diagnostics: 'Діагностика',
  architecture_planning: 'Архітектура',
  refactoring: 'Рефакторинг',
  tool_execution: 'Інструменти',
  final_verification: 'Верифікація',
  autonomous_reflection: 'Рефлексія',
  memory_consolidation: 'Пам’ять',
};

const planStatusLabels: Record<PlanStatus, string> = {
  planning: 'Планування',
  running: 'Виконується',
  paused: 'Призупинено',
  verifying: 'Фінальна перевірка',
  completed: 'Завершено',
  failed: 'Помилка',
  cancelled: 'Скасовано',
};

const stageStatusLabels: Record<PlanStageStatus, string> = {
  pending: 'Очікує',
  running: 'Виконується',
  verifying: 'Перевірка',
  completed: 'Виконано',
  failed: 'Помилка',
  blocked: 'Заблоковано',
  skipped: 'Пропущено',
};

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  if (sec < 60) return sec + ' с';
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return min + ' хв ' + rem + ' с';
}

function StageIcon({ status }: { status: PlanStageStatus }) {
  if (status === 'running' || status === 'verifying') return <Loader2 size={14} className="activity__spin" />;
  if (status === 'completed') return <CheckCircle2 size={14} />;
  if (status === 'failed' || status === 'blocked') return <AlertCircle size={14} />;
  if (status === 'skipped') return <XCircle size={14} />;
  return <Clock size={14} />;
}

export function PlanBlock({
  plan,
  onPause,
  onResume,
  onUpdateBudget,
  onCancel,
  onOpenFile,
}: {
  plan: ExecutionPlan;
  onPause?: (planId: string) => void;
  onUpdateBudget?: (planId: string, maxTaskTokens: number) => void;
  onResume?: (planId: string) => void;
  onCancel?: (planId: string) => void;
  onOpenFile?: (workspaceId: string, path: string) => void;
}) {
  const isActive = plan.status === 'planning' || plan.status === 'running' || plan.status === 'verifying';
  const [manualOpen, setManualOpen] = useState<boolean>();
  const [budgetInput, setBudgetInput] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [isActive]);

  useEffect(() => {
    setManualOpen(undefined);
  }, [plan.id, plan.status]);

  const expanded = manualOpen !== undefined ? manualOpen : isActive || plan.status === 'paused' || plan.status === 'failed';
  const totalStages = plan.stages.filter(stage => stage.status !== 'skipped').length;
  const completedStages = plan.stages.filter(s => s.status === 'completed').length;
  const activeStage = plan.stages.find(s => s.id === plan.currentStageId) ?? plan.stages.find(s => s.status === 'running' || s.status === 'verifying');
  const progressPercent = totalStages ? Math.round((completedStages / totalStages) * 100) : 0;
  const elapsedMs = plan.metrics.elapsedMs + (isActive ? Math.max(0, now - plan.updatedAt) : 0);
  const nextBudget = Number(budgetInput);

  return (
    <section className={'c2-plan plan plan--' + plan.status} aria-label="План виконання завдання">
      <div className="c2-plan__head plan__top">
        <button
          type="button"
          className="c2-activity__summary plan__header"
          style={{ padding: 0, width: 'auto', flex: 1 }}
          aria-expanded={expanded}
          onClick={() => setManualOpen(!expanded)}
        >
          <span className="plan__chevron">{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
          {isActive && <span className="activity__pulse" aria-hidden="true" />}
          <span className="c2-badge plan__status">{planStatusLabels[plan.status]}</span>
          {plan.modelBinding && <span className="c2-badge plan__status">{plan.modelBinding.modelName}</span>}
          {plan.stopReason && plan.stopReason !== 'completed' && (
            <span className="c2-badge c2-badge--warning plan__status">{stopReasonLabels[plan.stopReason]}</span>
          )}
          <span className="c2-activity__label plan__title">
            {totalStages > 0
              ? `Етап ${Math.min(totalStages, completedStages + (activeStage ? 1 : 0))} з ${totalStages} (${progressPercent}%)` +
                (activeStage ? ' · ' + activeStage.title : '')
              : 'Підготовка плану виконання'}
          </span>
          <span className="c2-activity__time plan__elapsed">{formatDuration(elapsedMs)}</span>
        </button>

        <div className="c2-pane-toolbar__actions plan__actions">
          {isActive && onPause && (
            <button type="button" className="c2-btn c2-btn--secondary c2-btn--sm plan__btn" onClick={() => onPause(plan.id)}>
              <Pause size={13} />
              Призупинити
            </button>
          )}
          {plan.status === 'paused' && onResume && (
            <button type="button" className="c2-btn c2-btn--primary c2-btn--sm plan__btn" onClick={() => onResume(plan.id)}>
              <Play size={13} />
              {plan.pendingEffect ? 'Звірити дію й продовжити' : 'Продовжити'}
            </button>
          )}
          {(isActive || plan.status === 'paused') && onCancel && (
            <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm plan__btn" onClick={() => onCancel(plan.id)}>
              <XCircle size={13} />
              Скасувати
            </button>
          )}
        </div>
      </div>

      {totalStages > 0 && (
        <ProgressBar
          value={progressPercent}
          tone={plan.status === 'failed' ? 'danger' : plan.status === 'completed' ? 'success' : 'accent'}
          ariaLabel="Прогрес плану виконання"
        />
      )}

      {expanded && (
        <div className="plan__body" style={{ display: 'grid', gap: 'var(--c2-space-2)' }}>
          {plan.requirements.length > 0 && (
            <div className="plan__requirements">
              <div className="c2-sidebar__heading" style={{ padding: 0 }}>Виділені вимоги ({plan.requirements.length})</div>
              <ul className="plan__req-list" style={{ paddingLeft: '18px', fontSize: 'var(--c2-fs-secondary)' }}>
                {plan.requirements.map((req, index) => (
                  <li key={index}>{req}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="c2-plan__stages plan__stages">
            {plan.stages.map((stage: PlanStage) => (
              <div className={'c2-plan__stage plan__stage plan__stage--' + stage.status} key={stage.id} style={{ flexDirection: 'column', alignItems: 'stretch', gap: '2px', padding: '4px 6px', borderRadius: 'var(--c2-radius-xs)', background: stage.status === 'running' ? 'var(--c2-accent-soft)' : 'transparent' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <StageIcon status={stage.status} />
                  <strong style={{ flex: 1, minWidth: 0 }}>{stage.index + 1}. {stage.title}</strong>
                  <span className="c2-badge">{stageStatusLabels[stage.status]}</span>
                  {stage.verified && (
                    <span className="c2-badge c2-badge--success">
                      <ShieldCheck size={12} />
                      Перевірено
                    </span>
                  )}
                  {stage.attempts > 1 && <span className="c2-badge">Спроба {stage.attempts}</span>}
                </div>
                {stage.objective && <div className="c2-input-hint">{stage.objective}</div>}
                {stage.verificationResult && <div className="c2-input-hint">{stage.verificationResult}</div>}
                {stage.errors.length > 0 && <div className="c2-input-error">{stage.errors.at(-1)}</div>}
                {stage.modifiedFiles.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '2px' }}>
                    {stage.modifiedFiles.map(file => (
                      <span className="activity__file-chip" key={file}>
                        <FileCode2 size={12} />
                        <span>{file}</span>
                        {onOpenFile && plan.workspaceId && (
                          <button type="button" className="activity__chip-link" onClick={() => onOpenFile(plan.workspaceId, file)}>
                            Відкрити
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {plan.finalVerification && (
            <div className={'c2-state-box' + (plan.finalVerification.passed ? '' : ' c2-state-box--error')} style={{ justifyItems: 'start', textAlign: 'left', padding: 'var(--c2-space-2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShieldCheck size={15} />
                <strong>Незалежна фінальна перевірка: {plan.finalVerification.passed ? 'Пройдено' : 'Не пройдено'}</strong>
              </div>
              <p className="c2-input-hint">{plan.finalVerification.summary}</p>
              {plan.finalVerification.missingRequirements.length > 0 && (
                <ul style={{ paddingLeft: '18px' }}>
                  {plan.finalVerification.missingRequirements.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {plan.error && !plan.finalVerification && <div className="c2-input-error">{plan.error}</div>}

          {onUpdateBudget && (isActive || plan.status === 'paused') && plan.budgets.mode !== 'unlimited' &&
            plan.budgets.maxTaskTokens < taskBudgetLimits.tokens && (
              <form className="toolbar" onSubmit={event => {
                event.preventDefault();
                onUpdateBudget(plan.id, nextBudget);
                setBudgetInput('');
              }}>
                <label className="field" style={{ flex: 1 }}>Новий ліміт токенів
                  <input type="number" required min={plan.budgets.maxTaskTokens + 1} max={taskBudgetLimits.tokens}
                    value={budgetInput} onChange={event => setBudgetInput(event.target.value)} />
                </label>
                <button className="c2-btn c2-btn--secondary c2-btn--sm" disabled={!Number.isInteger(nextBudget) || nextBudget <= plan.budgets.maxTaskTokens || nextBudget > taskBudgetLimits.tokens}>Збільшити бюджет</button>
              </form>
            )}

          <details className="c2-activity__details">
            <summary style={{ cursor: 'pointer' }}>Технічні метрики плану ({plan.metrics.totalTokens} / {plan.budgets.mode === 'unlimited' ? 'без ліміту' : plan.budgets.maxTaskTokens} токенів)</summary>
            {plan.cloudProvider && <CloudCost requests={plan.metrics.requests}/>}
            <div className="c2-activity__params">
              {plan.metrics.uncertainReserve ? <span>Непідтверджений резерв після переривання або неповних даних провайдера — {plan.metrics.uncertainReserve}</span> : null}
              <span>Контекст: <b>{plan.metrics.lastPromptTokens} / {plan.metrics.lastContextWindow}</b></span>
              <span>Інструменти: <b>{plan.metrics.toolCalls} / {plan.budgets.maxToolCalls}</b></span>
              <span>Стискань: <b>{plan.metrics.compactions}</b></span>
              <span>Контрольні точки: <b>{plan.checkpoints.length}</b></span>
              {plan.adaptiveSummary && (
                <span>Профіль: <b>{adaptiveProfileNames[plan.adaptiveSummary.currentProfile]} · ctx {plan.adaptiveSummary.currentParams.contextWindow}</b></span>
              )}
            </div>
            {plan.budgets.reason && <div className="muted" style={{ marginTop: '4px' }}>{plan.budgets.reason}</div>}
          </details>
        </div>
      )}
    </section>
  );
}
