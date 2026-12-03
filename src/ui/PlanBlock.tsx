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
import type { ExecutionPlan, PlanStage, PlanStageStatus, PlanStatus } from '../contracts';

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
  onCancel,
  onOpenFile,
}: {
  plan: ExecutionPlan;
  onPause?: (planId: string) => void;
  onResume?: (planId: string) => void;
  onCancel?: (planId: string) => void;
  onOpenFile?: (workspaceId: string, path: string) => void;
}) {
  const isActive = plan.status === 'planning' || plan.status === 'running' || plan.status === 'verifying';
  const [manualOpen, setManualOpen] = useState<boolean>();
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
  const totalStages = plan.stages.length;
  const completedStages = plan.stages.filter(s => s.status === 'completed').length;
  const activeStage = plan.stages.find(s => s.id === plan.currentStageId) ?? plan.stages.find(s => s.status === 'running' || s.status === 'verifying');
  const progressPercent = totalStages ? Math.round((completedStages / totalStages) * 100) : 0;
  const elapsedMs = isActive ? Math.max(0, now - plan.metrics.startedAt) : plan.metrics.elapsedMs;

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
              <small>Токени завдання</small>
              <strong>{plan.metrics.totalTokens} / {plan.budgets.maxTaskTokens}</strong>
            </div>
            <div className="plan__metric">
              <small>Останній контекст</small>
              <strong>{plan.metrics.lastPromptTokens} / {plan.metrics.lastContextWindow}</strong>
            </div>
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
