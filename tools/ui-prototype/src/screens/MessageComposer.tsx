import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronDown,
  Lock,
  Paperclip,
  Shield,
  Square,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Controls';
import { OverlayPopover } from '../components/Overlay';
import { PERMISSION_LABELS, PRESET_DESCRIPTIONS, PRESET_LABELS } from '../fixtures/data';
import { usePrototype } from '../state/store';
import type { PermissionPreset } from '../state/types';

export function MessageComposer() {
  const { state, dispatch } = usePrototype();
  const activeChat = state.chats.find(c => c.id === state.activeChatId) ?? state.chats[0];
  const [modelOpen, setModelOpen] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const modelTriggerRef = useRef<HTMLButtonElement>(null);
  const permTriggerRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  if (!activeChat) return null;

  const activeModel = state.models.find(m => m.id === activeChat.modelId) ?? state.models[0];
  const isLocked = activeChat.running;
  const hasModelWarn = !state.ollamaOnline || activeModel.compatibility !== 'Сумісна';

  const handleTextChange = (next: string) => {
    dispatch({ type: 'SET_COMPOSER_TEXT', text: next });
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(180, Math.max(44, el.scrollHeight))}px`;
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!isLocked) dispatch({ type: 'SEND_MESSAGE' });
    }
  };

  const addDemoAttachment = () => {
    const sample = {
      id: `att-${Date.now()}`,
      name: state.composerAttachments.length % 2 === 0 ? 'ui-2-notes.md' : 'mockup-layout.png',
      kind: (state.composerAttachments.length % 2 === 0 ? 'file' : 'image') as 'file' | 'image',
      sizeLabel: '14 КБ',
    };
    dispatch({ type: 'ADD_ATTACHMENT', attachment: sample });
  };

  return (
    <div className="c2-composer-wrap">
      <div className="c2-composer" data-testid="message-composer">
        {isLocked ? (
          <div className="c2-composer__active-bar">
            <span>Виконується активне завдання — модель зафіксована</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => dispatch({ type: 'SET_CHAT_PERMISSIONS', preset: 'none' })}
            >
              Відкликати дозволи
            </Button>
          </div>
        ) : null}

        {state.composerAttachments.length > 0 ? (
          <div className="c2-composer__attachments" aria-label="Прикріплені файли">
            {state.composerAttachments.map(att => (
              <span key={att.id} className="c2-composer__chip">
                <span className="c2-composer__chip-name">{att.name}</span>
                <Button
                  variant="icon"
                  size="sm"
                  label={`Видалити вкладення ${att.name}`}
                  onClick={() => dispatch({ type: 'REMOVE_ATTACHMENT', id: att.id })}
                >
                  <X size={12} />
                </Button>
              </span>
            ))}
          </div>
        ) : null}

        <textarea
          ref={textareaRef}
          className="c2-composer__textarea"
          rows={2}
          value={state.composerText}
          aria-label="Повідомлення агенту"
          placeholder="Опишіть завдання або запитайте Continuum… (Enter — надіслати, Shift+Enter — новий рядок)"
          onChange={event => handleTextChange(event.target.value)}
          onKeyDown={handleKeyDown}
        />

        <div className="c2-composer__bar">
          <Button
            variant="icon"
            size="sm"
            label="Додати демонстраційне вкладення"
            onClick={addDemoAttachment}
          >
            <Paperclip size={16} />
          </Button>

          <button
            ref={modelTriggerRef}
            type="button"
            className="c2-composer__trigger"
            data-testid="model-selector-trigger"
            aria-label="Модель чату"
            aria-haspopup="listbox"
            aria-expanded={modelOpen}
            disabled={isLocked}
            title={
              isLocked
                ? 'Модель заблокована до завершення або зупинки активного завдання'
                : `${activeModel.shortName} (${activeModel.fixtureNote})`
            }
            onClick={() => setModelOpen(prev => !prev)}
          >
            <span className="c2-composer__trigger-label">{activeModel.shortName}</span>
            {hasModelWarn ? (
              <AlertTriangle size={14} style={{ color: 'var(--c2-warning)' }} aria-label="Попередження сумісності" />
            ) : null}
            {isLocked ? <Lock size={14} aria-label="Модель заблокована" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>

          <button
            ref={permTriggerRef}
            type="button"
            className="c2-composer__trigger"
            data-testid="permission-selector-trigger"
            aria-label="Дозволи чату"
            aria-haspopup="listbox"
            aria-expanded={permOpen}
            title={`Режим дозволів: ${PRESET_LABELS[activeChat.permissionPreset]}`}
            onClick={() => setPermOpen(prev => !prev)}
          >
            <Shield size={14} aria-hidden="true" />
            <span className="c2-composer__trigger-label">{PRESET_LABELS[activeChat.permissionPreset]}</span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>

          <div className="c2-composer__spacer" />

          {isLocked ? (
            <button
              type="button"
              className="c2-composer__send c2-composer__send--stop"
              aria-label="Зупинити активне завдання"
              title="Зупинити"
              onClick={() => dispatch({ type: 'STOP_ACTIVE_RUN' })}
            >
              <Square size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="c2-composer__send"
              aria-label="Надіслати повідомлення"
              title="Надіслати"
              disabled={!state.composerText.trim() && state.composerAttachments.length === 0}
              onClick={() => dispatch({ type: 'SEND_MESSAGE' })}
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>

      <OverlayPopover
        open={modelOpen && !isLocked}
        onClose={() => setModelOpen(false)}
        anchorRef={modelTriggerRef}
        preferredSide="top"
        align="start"
        role="listbox"
        minWidth={330}
        maxWidth={400}
        ariaLabel="Вибір демонстраційної моделі"
      >
        <div className="c2-model-menu">
          <div className="c2-model-menu__head">
            <strong style={{ fontSize: 'var(--c2-fs-secondary)' }}>Локальна модель</strong>
            <span className="c2-badge">Демо-дані (fixture)</span>
          </div>
          {!state.ollamaOnline ? (
            <span className="c2-input-hint" style={{ color: 'var(--c2-warning)' }}>
              Ollama офлайн (fixture) — список показано з останнього знімка.
            </span>
          ) : null}
          {state.models.map(item => {
            const selected = item.id === activeChat.modelId;
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={!item.selectable}
                className={`c2-model-option ${selected ? 'c2-model-option--selected' : ''}`.trim()}
                onClick={() => {
                  dispatch({ type: 'SET_CHAT_MODEL', modelId: item.id });
                  setModelOpen(false);
                }}
              >
                <div className="c2-model-option__top">
                  <span>{item.shortName}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span className="c2-badge">{item.compatibility}</span>
                    {selected ? <Check size={14} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" /> : null}
                  </span>
                </div>
                <span className="c2-model-option__meta">
                  {item.fullTag} · {item.quantization} · {item.calibration}
                </span>
                <span className="c2-model-option__meta">
                  Можливості: {item.capabilities.join(', ')}
                </span>
              </button>
            );
          })}
        </div>
      </OverlayPopover>

      <OverlayPopover
        open={permOpen}
        onClose={() => setPermOpen(false)}
        anchorRef={permTriggerRef}
        preferredSide="top"
        align="start"
        role="listbox"
        minWidth={280}
        maxWidth={360}
        ariaLabel="Режим дозволів чату"
      >
        <div className="c2-perm-menu">
          {(Object.keys(PRESET_LABELS) as PermissionPreset[]).map(preset => {
            const selected = activeChat.permissionPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                role="option"
                aria-selected={selected}
                className={`c2-perm-option ${selected ? 'c2-perm-option--selected' : ''}`.trim()}
                onClick={() => {
                  dispatch({ type: 'SET_CHAT_PERMISSIONS', preset });
                  if (preset !== 'custom') setPermOpen(false);
                }}
              >
                <div className="c2-perm-option__title">
                  <span>{PRESET_LABELS[preset]}</span>
                  {selected ? <Check size={14} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" /> : null}
                </div>
                <span className="c2-perm-option__desc">{PRESET_DESCRIPTIONS[preset]}</span>
              </button>
            );
          })}

          {activeChat.permissionPreset === 'custom' ? (
            <div style={{ padding: '6px 8px', borderTop: '1px solid var(--c2-border-subtle)', display: 'grid', gap: '4px' }}>
              {PERMISSION_LABELS.map(([key, label]) => (
                <Checkbox
                  key={key}
                  label={label}
                  checked={activeChat.customPermissions[key]}
                  onChange={checked =>
                    dispatch({
                      type: 'SET_CHAT_PERMISSIONS',
                      preset: 'custom',
                      customPermissions: { ...activeChat.customPermissions, [key]: checked },
                    })
                  }
                />
              ))}
            </div>
          ) : null}
        </div>
      </OverlayPopover>
    </div>
  );
}
