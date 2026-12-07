import { AlertCircle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  message: string;
}

export function Separator({ vertical = false }: { vertical?: boolean }) {
  return <div role="separator" aria-orientation={vertical ? 'vertical' : 'horizontal'} className={`c2-sep ${vertical ? 'c2-sep--vertical' : ''}`.trim()} />;
}

export function StatusIndicator({
  tone = 'muted',
  label,
}: {
  tone?: 'muted' | 'success' | 'warning' | 'danger' | 'accent';
  label: string;
}) {
  return (
    <span className={`c2-status-dot c2-status-dot--${tone}`}>
      <span className="c2-status-dot__circle" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function ProgressBar({
  value,
  tone = 'accent',
  ariaLabel,
}: {
  value: number;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
  ariaLabel: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className="c2-progress"
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
    >
      <div
        className={`c2-progress__fill c2-progress__fill--${tone}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="c2-state-box">
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <strong>{title}</strong>
      {description ? <span className="c2-input-hint">{description}</span> : null}
      {action}
    </div>
  );
}

export function LoadingState({ label = 'Завантаження…' }: { label?: string }) {
  return (
    <div className="c2-state-box" role="status">
      <Loader2 size={18} className="c2-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({
  message,
  action,
}: {
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="c2-state-box c2-state-box--error" role="alert">
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <AlertCircle size={16} aria-hidden="true" />
        <span>{message}</span>
      </div>
      {action}
    </div>
  );
}

export function ToastStack({
  items,
  onDismiss,
}: {
  items: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="c2-toasts" aria-live="polite" aria-label="Сповіщення інтерфейсу">
      {items.map(item => (
        <div key={item.id} className="c2-toast" role="status">
          {item.tone === 'success' ? (
            <CheckCircle2 size={15} style={{ color: 'var(--c2-success)' }} aria-hidden="true" />
          ) : item.tone === 'warning' || item.tone === 'danger' ? (
            <AlertCircle size={15} style={{ color: item.tone === 'danger' ? 'var(--c2-danger)' : 'var(--c2-warning)' }} aria-hidden="true" />
          ) : (
            <Info size={15} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />
          )}
          <span style={{ flex: 1 }}>{item.message}</span>
          <Button variant="icon" size="sm" label="Закрити сповіщення" onClick={() => onDismiss(item.id)}>
            <X size={13} />
          </Button>
        </div>
      ))}
    </div>
  );
}
