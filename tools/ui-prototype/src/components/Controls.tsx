export function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="c2-toggle">
      <span className="c2-toggle__label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`c2-toggle__track ${checked ? 'c2-toggle__track--on' : ''}`.trim()}
        onClick={() => onChange(!checked)}
      >
        <span className="c2-toggle__thumb" aria-hidden="true" />
      </button>
    </label>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="c2-checkbox">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={event => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function RadioGroup<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: Array<{ value: T; label: string; description?: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="c2-radio-group" role="radiogroup" aria-label={name}>
      {options.map(opt => {
        const selected = opt.value === value;
        return (
          <label key={opt.value} className={`c2-radio ${selected ? 'c2-radio--selected' : ''}`.trim()}>
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={selected}
              onChange={() => onChange(opt.value)}
            />
            <span style={{ display: 'grid', gap: '2px' }}>
              <span style={{ fontWeight: 500 }}>{opt.label}</span>
              {opt.description ? <span className="c2-input-hint">{opt.description}</span> : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}
