import { CheckCircle2, Clock, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { ScrollPanel } from '../components/ScrollPanel';
import { StatusIndicator } from '../components/Feedback';
import { usePrototype } from '../state/store';

export function ActivityPanel() {
  const { state } = usePrototype();
  const chatMessages = state.messages.filter(m => m.chatId === state.activeChatId);
  const runs = chatMessages.flatMap(m => (m.run ? [m.run] : []));
  const latestRun = runs.at(-1);
  const activePlan = latestRun?.plan;
  const recentOps = runs.flatMap(r => r.operations).slice(-8).reverse();

  return (
    <ScrollPanel className="c2-panel-list" data-testid="activity-panel">
      <div className="c2-surface">
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Поточне завдання</span>
          <StatusIndicator
            tone={latestRun?.status === 'running' ? 'accent' : latestRun?.status === 'failed' ? 'danger' : latestRun?.status === 'waiting' ? 'warning' : 'success'}
            label={latestRun ? latestRun.summary : 'Очікує запиту'}
          />
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Поточний етап</span>
          <span className="c2-kv-row__val">
            {activePlan?.stages.find(s => s.status === 'running')?.title ??
              activePlan?.stages.find(s => s.status === 'paused')?.title ??
              'Без активного плану'}
          </span>
        </div>
        <div className="c2-kv-row">
          <span className="c2-kv-row__key">Фонова автономність</span>
          <span className="c2-kv-row__val">{state.autonomy.enabled ? 'Увімкнена' : 'Вимкнена'}</span>
        </div>
      </div>

      {activePlan && activePlan.pendingCriteria.length > 0 ? (
        <div className="c2-surface">
          <strong className="c2-surface__title">Невиконані критерії</strong>
          {activePlan.pendingCriteria.map((crit, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--c2-fs-secondary)' }}>
              <Clock size={13} style={{ color: 'var(--c2-warning)' }} aria-hidden="true" />
              <span>{crit}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="c2-surface">
        <strong className="c2-surface__title">Останні операції</strong>
        {recentOps.length === 0 ? (
          <span className="c2-input-hint">Операцій ще не зафіксовано.</span>
        ) : (
          recentOps.map(op => (
            <div key={op.id} className="c2-kv-row">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                {op.status === 'running' ? (
                  <Loader2 size={13} className="c2-spin" style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />
                ) : op.status === 'completed' ? (
                  <CheckCircle2 size={13} style={{ color: 'var(--c2-success)' }} aria-hidden="true" />
                ) : op.status === 'failed' ? (
                  <XCircle size={13} style={{ color: 'var(--c2-danger)' }} aria-hidden="true" />
                ) : op.status === 'waiting' ? (
                  <ShieldAlert size={13} style={{ color: 'var(--c2-warning)' }} aria-hidden="true" />
                ) : (
                  <Clock size={13} style={{ color: 'var(--c2-text-muted)' }} aria-hidden="true" />
                )}
                <span className="c2-list-item__title">{op.label}</span>
              </span>
              <span className="c2-kv-row__key">{op.durationLabel ?? op.status}</span>
            </div>
          ))
        )}
        {latestRun ? (
          <details style={{ fontSize: 'var(--c2-fs-status)', color: 'var(--c2-text-muted)' }}>
            <summary style={{ cursor: 'pointer' }}>Технічні ідентифікатори</summary>
            <div>Run ID: {latestRun.id}</div>
            {activePlan ? <div>Plan ID: {activePlan.id}</div> : null}
          </details>
        ) : null}
      </div>
    </ScrollPanel>
  );
}
