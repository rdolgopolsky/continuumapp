import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  active?: boolean;
  label?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  active = false,
  label,
  buttonRef,
  className = '',
  disabled,
  children,
  title,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [
    'c2-btn',
    `c2-btn--${variant}`,
    size === 'sm' ? 'c2-btn--sm' : '',
    active ? 'c2-btn--active' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={buttonRef}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-label={rest['aria-label'] ?? label}
      aria-busy={loading || undefined}
      title={title ?? label}
      {...rest}
    >
      {loading ? <Loader2 size={14} className="c2-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
