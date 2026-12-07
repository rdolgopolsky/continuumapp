import { Folder, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Controls';
import { OverlayPopover } from '../components/Overlay';
import { usePrototype } from '../state/store';
import type { MemoryPolicy } from '../state/types';

const MEMORY_POLICY_LABELS: Record<MemoryPolicy, string> = {
  normal: 'Читання й запис',
  'read-only': 'Тільки читання',
  'write-only': 'Тільки запис',
  isolated: 'Ізольована',
};

const RESOURCE_MODE_LABELS = {
  economy: 'Економний',
  auto: 'Збалансований',
  performance: 'Максимальна продуктивність',
  manual: 'Ручний',
};

export function ChatSettingsPopover() {
  const { state, dispatch } = usePrototype();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const activeChat = state.chats.find(c => c.id === state.activeChatId);
  const project = activeChat?.projectId ? state.projects.find(p => p.id === activeChat.projectId) : undefined;
  if (!activeChat) return null;

  const isIndependent = !activeChat.projectId;
  const demoFolderOptions = ['D:\\Demo\\continuum-arcade', 'D:\\Demo\\docs-analytics', 'D:\\Demo\\sandbox-notes'];

  return (
    <>
      <Button
        variant="icon"
        label="Налаштування чату"
        active={open}
        buttonRef={triggerRef}
        aria-expanded={open}
        data-testid="chat-settings-trigger"
        onClick={() => setOpen(prev => !prev)}
      >
        <SlidersHorizontal size={18} />
      </Button>

      <OverlayPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        align="end"
        preferredSide="bottom"
        role="dialog"
        minWidth={320}
        maxWidth={380}
        ariaLabel="Налаштування чату"
      >
        <div className="c2-chat-settings" data-testid="chat-settings-popover">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Налаштування чату</strong>
            <span className="c2-badge">{project ? project.name : 'Незалежний чат'}</span>
          </div>

          <section className="c2-chat-settings__section" aria-label="Робоча папка">
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 500 }}>
              <Folder size={14} aria-hidden="true" />
              <span>Робоча папка</span>
            </div>
            <span className="c2-input-hint" data-testid="chat-settings-folder-status">
              {activeChat.folderPath ?? 'Без робочої папки'}
            </span>
            {isIndependent ? (
              <select
                aria-label="Вибрати демонстраційну папку для чату"
                className="c2-select"
                value={activeChat.folderPath ?? ''}
                onChange={event =>
                  dispatch({
                    type: 'SET_CHAT_FOLDER',
                    folderPath: event.target.value || null,
                  })
                }
              >
                <option value="">Без робочої папки</option>
                {demoFolderOptions.map(folder => (
                  <option key={folder} value={folder}>
                    {folder}
                  </option>
                ))}
              </select>
            ) : (
              <span className="c2-input-hint">Папка успадковується від проєкту «{project?.name}».</span>
            )}
          </section>

          <section className="c2-chat-settings__section" aria-label="Пам'ять чату">
            <label className="c2-input-wrap">
              <span className="c2-input-label">Політика пам’яті</span>
              <select
                aria-label="Політика пам’яті чату"
                className="c2-select"
                value={activeChat.memoryPolicy}
                onChange={event =>
                  dispatch({
                    type: 'SET_CHAT_MEMORY_POLICY',
                    policy: event.target.value as MemoryPolicy,
                  })
                }
              >
                {(Object.keys(MEMORY_POLICY_LABELS) as MemoryPolicy[]).map(policy => (
                  <option key={policy} value={policy}>
                    {MEMORY_POLICY_LABELS[policy]}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section className="c2-chat-settings__section" aria-label="Навички чату">
            <span className="c2-input-label">Закріплені Skills</span>
            <div style={{ display: 'grid', gap: '4px' }}>
              {state.skills.map(skill => (
                <Checkbox
                  key={skill.id}
                  label={`${skill.name} ($${skill.slug})`}
                  checked={activeChat.pinnedSkillIds.includes(skill.id)}
                  onChange={() => dispatch({ type: 'TOGGLE_CHAT_SKILL', skillId: skill.id })}
                />
              ))}
            </div>
          </section>

          <section className="c2-chat-settings__section" aria-label="Продуктивність">
            <div className="c2-kv-row">
              <span className="c2-kv-row__key">Режим продуктивності</span>
              <span className="c2-kv-row__val">{RESOURCE_MODE_LABELS[state.settings.resourceMode]}</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false);
                dispatch({ type: 'SET_SCREEN', screen: 'settings' });
              }}
            >
              Відкрити глобальні налаштування
            </Button>
          </section>
        </div>
      </OverlayPopover>
    </>
  );
}
