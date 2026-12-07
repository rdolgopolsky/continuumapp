import type { KeyboardEvent, ReactNode } from 'react';
import { useRef } from 'react';

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string;
}

export function Tabs<T extends string>({
  items,
  activeId,
  onSelect,
  ariaLabel,
  iconOnly = false,
}: {
  items: TabOption<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
  iconOnly?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    if (!buttons.length) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = buttons[(idx + 1) % buttons.length];
      next.focus();
      next.click();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = buttons[(idx - 1 + buttons.length) % buttons.length];
      prev.focus();
      prev.click();
    } else if (event.key === 'Home') {
      event.preventDefault();
      buttons[0].focus();
      buttons[0].click();
    } else if (event.key === 'End') {
      event.preventDefault();
      buttons[buttons.length - 1].focus();
      buttons[buttons.length - 1].click();
    }
  };

  return (
    <div ref={listRef} role="tablist" aria-label={ariaLabel} className="c2-tabs" onKeyDown={handleKeyDown}>
      {items.map(item => {
        const selected = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={item.label}
            title={item.label}
            tabIndex={selected ? 0 : -1}
            className={`c2-tab ${selected ? 'c2-tab--active' : ''}`.trim()}
            onClick={() => onSelect(item.id)}
          >
            {item.icon ? <span aria-hidden="true">{item.icon}</span> : null}
            {!iconOnly ? <span>{item.label}</span> : null}
            {!iconOnly && item.badge ? <span className="c2-badge">{item.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
