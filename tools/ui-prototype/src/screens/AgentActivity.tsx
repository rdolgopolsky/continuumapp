import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Pause,
  Play,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/Button';
import { ProgressBar } from '../components/Feedback';
import { usePrototype } from '../state/store';
import type { DemoAgentRun, DemoOperation } from '../state/types';

function OperationIcon({ status }: { status: DemoOperation['status'] }) {
  if (status === 'running') return <Loader2 size={14} className="c2-spin" style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />;
  if (status === 'completed') return <CheckCircle2 size={14} style={{ color: 'var(--c2-success)' }} aria-hidden="true" />;
  if (status === 'failed') return <AlertCircle size={14} style={{ color: 'var(--c2-danger)' }} aria-hidden="true" />;
  if (status === 'waiting') return <ShieldAlert size={14} style={{ color: 'var(--c2-warning)' }} aria-hidden="true" />;
  return <Clock size={14} style={{ color: 'var(--c2-text-muted)' }} aria-hidden="true" />;
}

export function AgentActivity({ run }: { run: DemoAgentRun }) {
  const { dispatch } = usePrototype();
  const [expanded, setExpanded] = useState(
    run.status === 'running' || run.status === 'failed' || run.status === 'waiting' || run.status === 'paused',
  );

  return (
    <div className="c2-activity" data-testid="agent-activity">
      <button
        type="button"
        className="c2-activity__summary"
        aria-expanded={expanded}
        onClick={() => setExpanded(prev => !prev)}
      >
        {expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
        <OperationIcon
          status={
            run.status === 'running'
              ? 'running'
              : run.status === 'failed'
                ? 'failed'
                : run.status === 'waiting'
                  ? 'waiting'
                  : run.status === 'paused'
                    ? 'pending'
                    : 'completed'
          }
        />
        <span className="c2-activity__label">{run.summary}</span>
        {run.stopReason ? <span className="c2-badge">{run.stopReason}</span> : null}
        <span className="c2-activity__time">{run.elapsedLabel}</span>
      </button>

      {expanded ? (
        <div className="c2-activity__body">
          <div className="c2-activity__ops">
            {run.operations.map(op => (
              <div
                key={op.id}
                className={`c2-activity__op ${op.status === 'running' ? 'c2-activity__op--running' : op.status === 'failed' ? 'c2-activity__op--failed' : ''}`.trim()}
              >
                <OperationIcon status={op.status} />
                <span className="c2-activity__op-title">
                  {op.label}
                  {op.error ? ` — ${op.error}` : ''}
                </span>
                {op.target ? (
                  <button
                    type="button"
                    className="c2-breadcrumbs__btn"
                    style={{ fontSize: 'var(--c2-fs-status)', color: 'var(--c2-accent-text)' }}
                    onClick={() => dispatch({ type: 'OPEN_EDITOR_FILE', path: op.target! })}
                  >
                    {op.target}
                  </button>
                ) : null}
                {op.durationLabel ? <span className="c2-activity__time">{op.durationLabel}</span> : null}
              </div>
            ))}
          </div>

          {run.approval && run.approval.status === 'pending' ? (
            <div className="c2-approval" role="region" aria-label="Запит додаткового дозволу">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
                <ShieldAlert size={16} aria-hidden="true" />
                <span>Потрібен дозвіл: {run.approval.tool}</span>
              </div>
              <span className="c2-input-hint" style={{ color: 'var(--c2-text-primary)' }}>
                {run.approval.summary}
              </span>
              <code style={{ padding: '4px 8px', borderRadius: '4px', background: 'var(--c2-bg-elevated)' }}>
                {run.approval.commandOrPath}
              </code>
              <div className="c2-approval__actions">
                <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'RESPOND_APPROVAL', approved: true })}>
                  Дозволити один раз
                </Button>
                <Button variant="danger" size="sm" onClick={() => dispatch({ type: 'RESPOND_APPROVAL', approved: false })}>
                  Відхилити
                </Button>
              </div>
            </div>
          ) : null}

          {run.plan ? (
            <div className="c2-plan" aria-label="План виконання">
              <div className="c2-plan__head">
                <div style={{ display: 'grid', gap: '2px' }}>
                  <strong>{run.plan.title}</strong>
                  <span className="c2-input-hint">
                    Токени: {run.plan.tokensUsed} / {run.plan.tokensBudget} · {run.plan.elapsedLabel}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  {run.plan.status === 'running' ? (
                    <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'PLAN_ACTION', action: 'pause' })}>
                      <Pause size={14} /> Призупинити
                    </Button>
                  ) : run.plan.status === 'paused' ? (
                    <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'PLAN_ACTION', action: 'resume' })}>
                      <Play size={14} /> Продовжити
                    </Button>
                  ) : null}
                  {run.plan.status === 'running' || run.plan.status === 'paused' ? (
                    <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'PLAN_ACTION', action: 'cancel' })}>
                      <Square size={14} /> Скасувати
                    </Button>
                  ) : null}
                </div>
              </div>
              <ProgressBar
                value={run.plan.progressPercent}
                tone={run.plan.status === 'failed' ? 'danger' : 'accent'}
                ariaLabel="Прогрес плану виконання"
              />
              <div className="c2-plan__stages">
                {run.plan.stages.map(stage => (
                  <div key={stage.id} className="c2-plan__stage">
                    <OperationIcon
                      status={
                        stage.status === 'completed'
                          ? 'completed'
                          : stage.status === 'running'
                            ? 'running'
                            : stage.status === 'failed'
                              ? 'failed'
                              : 'pending'
                      }
                    />
                    <span>{stage.title}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <details className="c2-activity__details">
            <summary style={{ cursor: 'pointer' }}>Технічні параметри inference (fixture)</summary>
            <div className="c2-activity__params">
              <span>Профіль: {run.inferenceParams.profile}</span>
              <span>num_ctx: {run.inferenceParams.numCtx}</span>
              <span>num_predict: {run.inferenceParams.numPredict}</span>
              <span>temperature: {run.inferenceParams.temperature}</span>
              <span>thinking: {run.inferenceParams.thinking}</span>
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}
