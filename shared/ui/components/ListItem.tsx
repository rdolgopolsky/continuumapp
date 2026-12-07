import type { MouseEvent, ReactNode } from 'react';

export function ListItem({
  title,
  subtitle,
  icon,
  trailing,
  actions,
  selected = false,
  onClick,
  onContextMenu,
  ariaLabel,
  titleAttr,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  onClick?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void;
  ariaLabel?: string;
  titleAttr?: string;
}) {
  return (
    <div
      className={`c2-list-item ${selected ? 'c2-list-item--selected' : ''}`.trim()}
      onContextMenu={onContextMenu}
      title={titleAttr ?? title}
    >
      <button
        type="button"
        aria-label={ariaLabel ?? title}
        onClick={onClick}
        style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0, textAlign: 'left' }}
      >
        {icon ? <span aria-hidden="true">{icon}</span> : null}
        <span className="c2-list-item__body">
          <span className="c2-list-item__title">{title}</span>
          {subtitle ? <span className="c2-list-item__sub">{subtitle}</span> : null}
        </span>
      </button>
      {trailing}
      {actions ? <span className="c2-list-item__actions">{actions}</span> : null}
    </div>
  );
}
