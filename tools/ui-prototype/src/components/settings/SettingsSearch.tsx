import { ArrowUpRight, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { searchSettingsMetadata } from '../../fixtures/settings-meta';
import type { SettingMetadataEntry } from '../../fixtures/settings-meta';
import { Button } from '../Button';

export function SettingsSearch({
  query,
  onQueryChange,
  onSelectResult,
}: {
  query: string;
  onQueryChange: (next: string) => void;
  onSelectResult: (entry: SettingMetadataEntry) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => searchSettingsMetadata(query), [query]);
  const showPanel = query.trim().length > 0 && focused;

  const commitSelection = (entry: SettingMetadataEntry | undefined) => {
    if (!entry) return;
    setFocused(false);
    onSelectResult(entry);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (query) {
        onQueryChange('');
        setActiveIndex(0);
      } else {
        setFocused(false);
      }
      return;
    }
    if (!results.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(prev => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(prev => (prev - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      commitSelection(results[activeIndex] ?? results[0]);
    }
  };

  return (
    <div
      className="c2-settings-search"
      data-testid="settings-search"
      onKeyDown={handleKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocused(false);
        }
      }}
    >
      <div className="c2-input-box">
        <Search size={14} className="c2-input-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls="c2-settings-search-results"
          aria-label="Пошук налаштувань"
          placeholder="Пошук за назвою, описом або ключем (напр. vramBudgetMb)…"
          className="c2-input c2-input--with-icon c2-settings-search__input"
          value={query}
          onChange={event => {
            onQueryChange(event.target.value);
            setActiveIndex(0);
            setFocused(true);
          }}
        />
        {query ? (
          <Button
            variant="icon"
            size="sm"
            label="Очистити пошук"
            className="c2-settings-search__clear"
            onClick={() => {
              onQueryChange('');
              setActiveIndex(0);
              inputRef.current?.focus();
            }}
          >
            <X size={13} />
          </Button>
        ) : null}
      </div>

      {showPanel ? (
        <div
          id="c2-settings-search-results"
          role="listbox"
          aria-label="Результати пошуку налаштувань"
          className="c2-settings-search__results c2-scroll"
          data-testid="settings-search-results"
        >
          {results.length === 0 ? (
            <div className="c2-settings-search__empty">
              Параметрів за запитом «{query.trim()}» не знайдено.
            </div>
          ) : (
            results.slice(0, 12).map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`c2-settings-search__item ${idx === activeIndex ? 'c2-settings-search__item--active' : ''}`.trim()}
                onMouseDown={event => {
                  event.preventDefault();
                  commitSelection(item);
                }}
                onClick={() => commitSelection(item)}
              >
                <div className="c2-settings-search__item-head">
                  <span className="c2-settings-search__item-title">{item.label}</span>
                  <span className="c2-badge">{item.categoryLabel}</span>
                </div>
                <span className="c2-settings-search__item-meta">
                  <code>{item.key}</code> · {item.description}
                </span>
                <ArrowUpRight size={13} className="c2-settings-search__item-arrow" aria-hidden="true" />
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
