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

const stopReasonLabels: Record<ExecutionStopReason, string> = {
  completed: 'Завершено',
  partial: 'Часткове виконання',
  budget_exhausted: 'Бюджет вичерпано',
  no_progress: 'Без прогресу',
  permission_denied: 'Немає дозволу',
  dependency_unavailable: 'Недоступна залежність',
  execution_error: 'Помилка виконання',
  user_cancelled: 'Скасовано користувачем',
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
    <section className={'plan plan--' + plan.status} aria-label="План виконання завдання">
      <div className="plan__top">
        <button
          type="button"
          className="plan__header"
          aria-expanded={expanded}
          onClick={() => setManualOpen(!expanded)}
        >
          <span className="plan__chevron">{expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
          {isActive && <span className="activity__pulse" aria-hidden="true" />}
          <span className="plan__status">{planStatusLabels[plan.status]}</span>
          {plan.modelBinding && <span className="plan__status">{plan.modelBinding.modelName}</span>}
          {plan.stopReason && plan.stopReason !== 'completed' && (
            <span className="plan__status">{stopReasonLabels[plan.stopReason]}</span>
          )}
          <span className="plan__title">
            {totalStages > 0
              ? `Етап ${Math.min(totalStages, completedStages + (activeStage ? 1 : 0))} з ${totalStages} (${progressPercent}%)` +
                (activeStage ? ' · ' + activeStage.title : '')
              : 'Підготовка плану виконання'}
          </span>
          <span className="plan__elapsed">{formatDuration(elapsedMs)}</span>
        </button>

        <div className="plan__actions">
          {isActive && onPause && (
            <button type="button" className="button plan__btn" onClick={() => onPause(plan.id)}>
              <Pause size={13} />
              Призупинити
            </button>
          )}
          {plan.status === 'paused' && onResume && (
            <button type="button" className="button button--primary plan__btn" onClick={() => onResume(plan.id)}>
              <Play size={13} />
              Продовжити
            </button>
          )}
          {(isActive || plan.status === 'paused') && onCancel && (
            <button type="button" className="button plan__btn" onClick={() => onCancel(plan.id)}>
              <XCircle size={13} />
              Скасувати
            </button>
          )}
        </div>
      </div>

      {totalStages > 0 && (
        <div className="plan__bar" aria-hidden="true">
          <div className="plan__bar-fill" style={{ width: progressPercent + '%' }} />
        </div>
      )}

      {expanded && (
        <div className="plan__body">
          <div className="plan__metrics">
            <div className="plan__metric">
              <small>{plan.metrics.unreportedTokens ? 'Враховані токени' : 'Фактично використані токени'}</small>
              <strong>{plan.metrics.totalTokens} / {plan.budgets.mode === 'unlimited' ? 'без ліміту' : plan.budgets.maxTaskTokens}</strong>
            </div>
            {plan.budgets.mode === 'adaptive' && <div className="plan__metric">
              <small>Адаптивний бюджет / резерв перевірки</small>
              <strong>{plan.budgets.allocatedTokens ?? '…'} / {plan.budgets.finalReserve ?? '…'}</strong>
            </div>}
            <div className="plan__metric">
              <small>Останній контекст</small>
              <strong>{plan.metrics.lastPromptTokens} / {plan.metrics.lastContextWindow}</strong>
            </div>
            {plan.metrics.lastMaxOutputTokens !== undefined && <div className="plan__metric">
              <small>Ліміт генерації останнього виклику</small>
              <strong>{plan.metrics.lastMaxOutputTokens}</strong>
            </div>}
            <div className="plan__metric">
              <small>Інструменти</small>
              <strong>{plan.metrics.toolCalls} / {plan.budgets.maxToolCalls}</strong>
            </div>
            <div className="plan__metric">
              <small>Стискань контексту</small>
              <strong>{plan.metrics.compactions}</strong>
            </div>
            <div className="plan__metric">
              <small>Контрольні точки</small>
              <strong>{plan.checkpoints.length}</strong>
            </div>
          </div>

          {plan.metrics.lastEstimatedPromptTokens !== undefined && <p className="muted">
            Останній промпт — оцінка {plan.metrics.lastEstimatedPromptTokens}, враховано {plan.metrics.lastPromptTokens}.
            {Boolean(plan.metrics.unreportedTokens) && ' Фактично повідомлено Ollama: ' +
              (plan.metrics.totalTokens - (plan.metrics.unreportedTokens ?? 0)) + ', оцінено або зарезервовано: ' + plan.metrics.unreportedTokens + '.'}
          </p>}
          {plan.budgets.reason && <p className="muted">{plan.budgets.reason}</p>}
          {onUpdateBudget && (isActive || plan.status === 'paused') && plan.budgets.mode !== 'unlimited' &&
            plan.budgets.maxTaskTokens < taskBudgetLimits.tokens && (
              <form className="plan__budget" onSubmit={event => {
                event.preventDefault();
                onUpdateBudget(plan.id, nextBudget);
                setBudgetInput('');
              }}>
                <label className="field">Новий жорсткий ліміт токенів
                  <input type="number" required min={plan.budgets.maxTaskTokens + 1} max={taskBudgetLimits.tokens}
                    value={budgetInput} onChange={event => setBudgetInput(event.target.value)} />
                </label>
                <button className="button" disabled={!Number.isInteger(nextBudget) || nextBudget <= plan.budgets.maxTaskTokens || nextBudget > taskBudgetLimits.tokens}>Збільшити бюджет</button>
              </form>
            )}

          {plan.adaptiveSummary && (
            <div className="plan__adaptive">
              <div className="plan__adaptive-head">
                <strong>Адаптивний профіль: {adaptiveProfileNames[plan.adaptiveSummary.currentProfile]}</strong>
                <span>{{ auto: 'Автоматичний', manual: 'Ручний', economy: 'Економний', performance: 'Продуктивний' }[plan.adaptiveSummary.mode]}</span>
                <span>ctx {plan.adaptiveSummary.currentParams.contextWindow}</span>
                <span>gen {plan.adaptiveSummary.currentParams.maxOutputTokens}</span>
                <span>t={plan.adaptiveSummary.currentParams.temperature}</span>
                <span>{plan.adaptiveSummary.currentParams.thinking ? 'Thinking увімк.' : 'Thinking вимк.'}</span>
                {plan.adaptiveSummary.vramUsedMb !== null && <span>VRAM {plan.adaptiveSummary.vramUsedMb} МБ</span>}
              </div>
              <div className="plan__adaptive-reason">{plan.adaptiveSummary.currentParams.reason}</div>
              {Boolean(plan.adaptiveChanges?.length) && (
                <div className="plan__adaptive-reason">Змін параметрів: {plan.adaptiveChanges?.length} ({plan.adaptiveChanges?.at(-1)?.reason})</div>
              )}
            </div>
          )}

          {plan.requirements.length > 0 && (
            <div className="plan__requirements">
              <div className="plan__section-title">Виділені вимоги ({plan.requirements.length})</div>
              <ul className="plan__req-list">
                {plan.requirements.map((req, index) => (
                  <li key={index}>{req}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="plan__stages">
            {plan.stages.map((stage: PlanStage) => (
              <div className={'plan__stage plan__stage--' + stage.status} key={stage.id}>
                <div className="plan__stage-top">
                  <span className="plan__stage-status">
                    <StageIcon status={stage.status} />
                    <span>{stageStatusLabels[stage.status]}</span>
                  </span>
                  <strong className="plan__stage-title">
                    {stage.index + 1}. {stage.title}
                  </strong>
                  {stage.verified && (
                    <span className="plan__verified">
                      <ShieldCheck size={12} />
                      Перевірено
                    </span>
                  )}
                  {stage.attempts > 1 && <span className="plan__attempts">Спроба {stage.attempts}</span>}
                </div>
                <div className="plan__stage-objective">{stage.objective}</div>
                {stage.resolvedParams && (
                  <div className="plan__stage-params">
                    <span>{adaptiveProfileNames[stage.resolvedParams.profile]}</span>
                    <span>ctx {stage.resolvedParams.contextWindow}</span>
                    <span>gen {stage.resolvedParams.maxOutputTokens}</span>
                    <span>t={stage.resolvedParams.temperature}</span>
                    <span>{stage.resolvedParams.thinking ? 'think' : 'fast'}</span>
                    <small>{stage.resolvedParams.reason}</small>
                  </div>
                )}
                {Boolean(stage.activatedSkills?.length) && <div className="activity__skills">
                  <span className="activity__skills-label">Навички етапу:</span>
                  {stage.activatedSkills?.map(sk => <span className="activity__skill-chip" key={sk.skillId}>
                    <b>${sk.slug}</b>
                    <small>{sk.reason}</small>
                  </span>)}
                </div>}
                {stage.verificationResult && <div className="plan__stage-result">{stage.verificationResult}</div>}
                {stage.errors.length > 0 && <div className="plan__stage-error">{stage.errors.at(-1)}</div>}
                {stage.modifiedFiles.length > 0 && (
                  <div className="plan__stage-files">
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
            <div className={'plan__verification ' + (plan.finalVerification.passed ? 'plan__verification--passed' : 'plan__verification--failed')}>
              <div className="plan__verification-title">
                <ShieldCheck size={15} />
                <strong>Незалежна фінальна перевірка: {plan.finalVerification.passed ? 'Пройдено' : 'Не пройдено'}</strong>
              </div>
              <p>{plan.finalVerification.summary}</p>
              {plan.finalVerification.missingRequirements.length > 0 && (
                <ul className="plan__req-list">
                  {plan.finalVerification.missingRequirements.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {plan.error && !plan.finalVerification && <div className="plan__stage-error">{plan.error}</div>}
        </div>
      )}
    </section>
  );
}
