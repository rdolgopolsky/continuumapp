import {
  Brain,
  Code2,
  Clock,
  Cpu,
  FolderKanban,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { SETTINGS_CATEGORIES } from '../../fixtures/settings-meta';
import type { SettingsCategoryId } from '../../state/types';

const CATEGORY_ICONS: Record<SettingsCategoryId, typeof Settings2> = {
  general: Settings2,
  models: Cpu,
  memory: Brain,
  autonomy: Clock,
  workspace: FolderKanban,
  security: ShieldCheck,
  developer: Code2,
};

export function SettingsNavigation({
  activeCategory,
  onSelect,
}: {
  activeCategory: SettingsCategoryId;
  onSelect: (id: SettingsCategoryId) => void;
}) {
  const navRef = useRef<HTMLElement>(null);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const buttons = Array.from(navRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    if (!buttons.length) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = buttons[(idx + 1) % buttons.length];
      next.focus();
      next.click();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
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
    <nav
      ref={navRef}
      role="tablist"
      aria-orientation="vertical"
      aria-label="Категорії налаштувань"
      className="c2-settings-cats"
      onKeyDown={handleKeyDown}
    >
      {SETTINGS_CATEGORIES.map(cat => {
        const Icon = CATEGORY_ICONS[cat.id];
        const active = cat.id === activeCategory;
        return (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-settings-cat={cat.id}
            className={`c2-settings-cats__item ${active ? 'c2-settings-cats__item--active' : ''}`.trim()}
            onClick={() => onSelect(cat.id)}
          >
            <Icon size={16} aria-hidden="true" />
            <span className="c2-settings-cats__label">{cat.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
