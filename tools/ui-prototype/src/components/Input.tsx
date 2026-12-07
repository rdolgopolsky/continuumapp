import { Search } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { InputHTMLAttributes, KeyboardEvent, TextareaHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  compact?: boolean;
}

export function Input({
  label,
  hint,
  error,
  compact = false,
  className = '',
  id,
  ...rest
}: InputProps) {
  const inputClasses = [
    'c2-input',
    compact ? 'c2-input--sm' : '',
    error ? 'c2-input--invalid' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <label className="c2-input-wrap" htmlFor={id}>
      {label ? <span className="c2-input-label">{label}</span> : null}
      <input
        id={id}
        className={inputClasses}
        aria-invalid={Boolean(error) || undefined}
        {...rest}
      />
      {error ? <span className="c2-input-error">{error}</span> : hint ? <span className="c2-input-hint">{hint}</span> : null}
    </label>
  );
}

export interface SearchInputProps extends InputHTMLAttributes<HTMLInputElement> {
  compact?: boolean;
}

export function SearchInput({ compact = false, className = '', ...rest }: SearchInputProps) {
  return (
    <div className="c2-input-box">
      <Search size={14} className="c2-input-icon" aria-hidden="true" />
      <input
        type="search"
        className={`c2-input c2-input--with-icon ${compact ? 'c2-input--sm' : ''} ${className}`.trim()}
        {...rest}
      />
    </div>
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
}

export function Textarea({
  label,
  hint,
  error,
  className = '',
  id,
  ...rest
}: TextareaProps) {
  return (
    <label className="c2-input-wrap" htmlFor={id}>
      {label ? <span className="c2-input-label">{label}</span> : null}
      <textarea
        id={id}
        className={`c2-textarea ${error ? 'c2-textarea--invalid' : ''} ${className}`.trim()}
        aria-invalid={Boolean(error) || undefined}
        {...rest}
      />
      {error ? <span className="c2-input-error">{error}</span> : hint ? <span className="c2-input-hint">{hint}</span> : null}
    </label>
  );
}

export function InlineRenameInput({
  value,
  onChange,
  onCommit,
  onCancel,
  ariaLabel,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  ariaLabel: string;
  placeholder?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onCommit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <input
      ref={ref}
      type="text"
      className="c2-input c2-input--sm"
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={event => onChange(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={onCancel}
    />
  );
}
