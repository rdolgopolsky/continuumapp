import { AlertCircle, Check, CheckCircle2, Info, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { validateSettingNumber } from '../../fixtures/settings-meta';
import type { SettingsSaveState } from '../../state/types';

export function SettingRow({
  settingId,
  label,
  technicalKey,
  description,
  warning,
  highlighted = false,
  disabled = false,
  verticalControl = false,
  control,
  descriptionId,
  controlId,
}: {
  settingId?: string;
  label: string;
  technicalKey?: string;
  description?: string;
  warning?: string;
  highlighted?: boolean;
  disabled?: boolean;
  verticalControl?: boolean;
  control: ReactNode;
  descriptionId?: string;
  controlId?: string;
}) {
  const autoDescId = useId();
  const descId = descriptionId ?? autoDescId;

  return (
    <div
      id={settingId}
      data-setting-id={settingId}
      className={[
        'c2-setting-row',
        highlighted ? 'c2-setting-row--highlighted' : '',
        disabled ? 'c2-setting-row--disabled' : '',
        verticalControl ? 'c2-setting-row--vertical' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="c2-setting-row__info">
        <div className="c2-setting-row__head">
          {controlId ? (
            <label className="c2-setting-row__label" htmlFor={controlId}>
              {label}
            </label>
          ) : (
            <span className="c2-setting-row__label">{label}</span>
          )}
          {technicalKey ? <code className="c2-setting-row__key">{technicalKey}</code> : null}
        </div>
        {description ? (
          <p id={descId} className="c2-setting-row__desc">
            {description}
          </p>
        ) : null}
        {warning ? (
          <p className="c2-setting-row__warn">
            <AlertCircle size={13} aria-hidden="true" />
            <span>{warning}</span>
          </p>
        ) : null}
      </div>
      <div className="c2-setting-row__control">{control}</div>
    </div>
  );
}

export function SettingToggle({
  settingId,
  label,
  technicalKey,
  description,
  warning,
  checked,
  disabled = false,
  highlighted = false,
  onChange,
}: {
  settingId?: string;
  label: string;
  technicalKey?: string;
  description: string;
  warning?: string;
  checked: boolean;
  disabled?: boolean;
  highlighted?: boolean;
  onChange: (next: boolean) => void;
}) {
  const descId = useId();
  const controlId = useId();

  return (
    <SettingRow
      settingId={settingId}
      label={label}
      technicalKey={technicalKey}
      description={description}
      warning={warning}
      disabled={disabled}
      highlighted={highlighted}
      descriptionId={descId}
      controlId={controlId}
      control={
        <button
          id={controlId}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          aria-describedby={descId}
          disabled={disabled}
          className={`c2-toggle__track ${checked ? 'c2-toggle__track--on' : ''}`.trim()}
          onClick={() => onChange(!checked)}
        >
          <span className="c2-toggle__thumb" aria-hidden="true" />
        </button>
      }
    />
  );
}

export function SettingSelect({
  settingId,
  label,
  technicalKey,
  description,
  warning,
  value,
  options,
  disabled = false,
  highlighted = false,
  onChange,
}: {
  settingId?: string;
  label: string;
  technicalKey?: string;
  description: string;
  warning?: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  highlighted?: boolean;
  onChange: (next: string) => void;
}) {
  const descId = useId();
  const controlId = useId();

  return (
    <SettingRow
      settingId={settingId}
      label={label}
      technicalKey={technicalKey}
      description={description}
      warning={warning}
      disabled={disabled}
      highlighted={highlighted}
      descriptionId={descId}
      controlId={controlId}
      control={
        <select
          id={controlId}
          aria-label={label}
          aria-describedby={descId}
          disabled={disabled}
          className="c2-select c2-settings-select"
          value={value}
          onChange={event => onChange(event.target.value)}
        >
          {options.map(opt => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      }
    />
  );
}

export function SettingNumberInput({
  settingId,
  label,
  technicalKey,
  description,
  warning,
  value,
  min,
  max,
  step = 1,
  integer = true,
  unit,
  disabled = false,
  highlighted = false,
  onCommit,
  onValidityChange,
}: {
  settingId?: string;
  label: string;
  technicalKey?: string;
  description: string;
  warning?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  integer?: boolean;
  unit?: string;
  disabled?: boolean;
  highlighted?: boolean;
  onCommit: (next: number) => void;
  onValidityChange?: (valid: boolean) => void;
}) {
  const descId = useId();
  const controlId = useId();
  const errId = useId();
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    setDraft(String(value));
    setError(undefined);
  }, [value]);

  const handleChange = (raw: string) => {
    setDraft(raw);
    const check = validateSettingNumber(raw, min, max, integer);
    setError(check.error);
    onValidityChange?.(check.valid);
    if (check.valid && check.value !== undefined) {
      onCommit(check.value);
    }
  };

  return (
    <SettingRow
      settingId={settingId}
      label={label}
      technicalKey={technicalKey}
      description={`${description} (Діапазон: ${min}–${max}${unit ? ` ${unit}` : ''})`}
      warning={warning}
      disabled={disabled}
      highlighted={highlighted}
      descriptionId={descId}
      controlId={controlId}
      control={
        <div className="c2-settings-number-wrap">
          <div className="c2-settings-number-box">
            <input
              id={controlId}
              type="number"
              min={min}
              max={max}
              step={step}
              disabled={disabled}
              aria-label={label}
              aria-describedby={error ? `${descId} ${errId}` : descId}
              aria-invalid={Boolean(error) || undefined}
              className={`c2-input c2-settings-number ${error ? 'c2-input--invalid' : ''}`.trim()}
              value={draft}
              onChange={event => handleChange(event.target.value)}
            />
            {unit ? <span className="c2-settings-number__unit">{unit}</span> : null}
          </div>
          {error ? (
            <span id={errId} className="c2-settings-number__error" role="alert">
              <AlertCircle size={12} aria-hidden="true" />
              <span>{error}</span>
            </span>
          ) : null}
        </div>
      }
    />
  );
}

export interface RadioCardOption<T extends string> {
  value: T;
  label: string;
  description: string;
  preview?: ReactNode;
}

export function SettingRadioCard<T extends string>({
  ariaLabel,
  value,
  options,
  columns = 3,
  onChange,
}: {
  ariaLabel: string;
  value: T;
  options: RadioCardOption<T>[];
  columns?: 2 | 3;
  onChange: (next: T) => void;
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const cards = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    if (!cards.length) return;
    const idx = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIdx = (idx + 1) % cards.length;
      cards[nextIdx].focus();
      onChange(options[nextIdx].value);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const prevIdx = (idx - 1 + cards.length) % cards.length;
      cards[prevIdx].focus();
      onChange(options[prevIdx].value);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`c2-settings-cards c2-settings-cards--${columns}`}
      onKeyDown={handleKeyDown}
    >
      {options.map(opt => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-radio-value={opt.value}
            className={`c2-settings-card ${selected ? 'c2-settings-card--selected' : ''}`.trim()}
            onClick={() => onChange(opt.value)}
          >
            {opt.preview ? <div className="c2-settings-card__preview">{opt.preview}</div> : null}
            <div className="c2-settings-card__head">
              <span className="c2-settings-card__title">{opt.label}</span>
              <span className={`c2-settings-card__badge ${selected ? 'c2-settings-card__badge--on' : ''}`.trim()}>
                {selected ? (
                  <>
                    <Check size={12} aria-hidden="true" />
                    <span>Обрано</span>
                  </>
                ) : (
                  <span>Доступно</span>
                )}
              </span>
            </div>
            <span className="c2-settings-card__desc">{opt.description}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SettingsSaveStatus({ status }: { status: SettingsSaveState }) {
  if (status === 'idle') {
    return (
      <span className="c2-settings-status" data-testid="settings-save-status">
        <Info size={13} aria-hidden="true" />
        <span>Автоматичне збереження (демо)</span>
      </span>
    );
  }
  if (status === 'saving') {
    return (
      <span className="c2-settings-status" data-testid="settings-save-status" role="status">
        <Loader2 size={13} className="c2-spin" aria-hidden="true" />
        <span>Збереження…</span>
      </span>
    );
  }
  if (status === 'saved') {
    return (
      <span className="c2-settings-status c2-settings-status--success" data-testid="settings-save-status" role="status">
        <CheckCircle2 size={13} aria-hidden="true" />
        <span>Збережено</span>
      </span>
    );
  }
  if (status === 'restart_required') {
    return (
      <span className="c2-settings-status c2-settings-status--warning" data-testid="settings-save-status" role="status">
        <RefreshCw size={13} aria-hidden="true" />
        <span>Збережено · Потребує перезапуску</span>
      </span>
    );
  }
  return (
    <span className="c2-settings-status c2-settings-status--error" data-testid="settings-save-status" role="alert">
      <AlertCircle size={13} aria-hidden="true" />
      <span>{status === 'invalid' ? 'Некоректне значення' : 'Помилка збереження'}</span>
    </span>
  );
}
