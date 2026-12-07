import type { ReactNode } from 'react';

export function SettingsSection({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="c2-settings-section" aria-label={title}>
      <header className="c2-settings-section__header">
        <div className="c2-settings-section__titles">
          <h2 className="c2-settings-section__title">{title}</h2>
          {description ? <p className="c2-settings-section__desc">{description}</p> : null}
        </div>
        {actions ? <div className="c2-settings-section__actions">{actions}</div> : null}
      </header>
      <div className="c2-settings-section__body">{children}</div>
    </section>
  );
}

export function SettingsGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="c2-settings-group">
      <div className="c2-settings-group__head">
        <h3 className="c2-settings-group__title">{title}</h3>
        {description ? <p className="c2-settings-group__desc">{description}</p> : null}
      </div>
      <div className="c2-settings-group__rows">{children}</div>
    </div>
  );
}

export function SettingsAdvancedSection({
  title,
  description,
  disabled,
  children,
}: {
  title: string;
  description?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`c2-settings-advanced ${disabled ? 'c2-settings-advanced--disabled' : ''}`.trim()}
      aria-disabled={disabled || undefined}
    >
      <div className="c2-settings-group__head">
        <h3 className="c2-settings-group__title">{title}</h3>
        {description ? <p className="c2-settings-group__desc">{description}</p> : null}
      </div>
      <div className="c2-settings-group__rows">{children}</div>
    </div>
  );
}
