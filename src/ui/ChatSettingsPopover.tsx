import { useRef, useState } from 'react';
import { Folder, Lock, SlidersHorizontal } from 'lucide-react';
import { chatMemoryPolicies, chatRetentions } from '../contracts';
import type {
  Chat,
  ChatMemoryPolicy,
  ChatRetention,
  ModelPerformanceProfile,
  Project,
  Settings,
  SkillRecord,
  Workspace,
} from '../contracts';
import { OverlayMenu } from './OverlayMenu';
import { IconButton, projectMemoryScopeLabels } from './controls';

const memoryPolicyLabels: Record<ChatMemoryPolicy, string> = {
  normal: 'Читання й запис',
  'read-only': 'Тільки читання',
  'write-only': 'Тільки запис',
  isolated: 'Ізольована',
};

const retentionLabels: Record<ChatRetention, string> = {
  manual: 'До ручного видалення',
  hour: '1 година',
  day: '24 години',
  week: '7 днів',
  'task-completed': 'Після завершення завдання',
};

const adaptiveLabels: Record<Settings['adaptiveMode'], string> = {
  economy: 'Економний',
  auto: 'Збалансований',
  performance: 'Макс. продуктивність',
  manual: 'Ручний',
};

const calibrationLabels: Record<ModelPerformanceProfile['state'], string> = {
  uncalibrated: 'Не відкалібровано',
  estimated: 'Оцінка',
  calibrating: 'Калібрування…',
  calibrated: 'Відкалібровано',
  stale: 'Потрібне повторне калібрування',
  failed: 'Помилка калібрування',
  cancelled: 'Скасовано',
  incompatible: 'Несумісна',
};

export interface ChatSettingsPopoverProps {
  chat?: Chat;
  project?: Project;
  space?: Workspace;
  workspaces: Workspace[];
  skills: SkillRecord[];
  adaptiveMode?: Settings['adaptiveMode'];
  activeModel: string;
  modelProfile?: ModelPerformanceProfile;
  planWorkspaceLocked: boolean;
  draftText: string;
  onBindWorkspace: (workspaceId: string) => void;
  onPickFolder: () => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onUpdateChatPrivacy: (value: { memoryPolicy?: ChatMemoryPolicy; retention?: ChatRetention }) => Promise<void>;
  onPinSkills: (skillIds: string[]) => void;
  onInsertSkillToken: (token: string) => void;
  onOpenGlobalSettings: () => void;
}

export function ChatSettingsPopover({
  chat,
  project,
  space,
  workspaces,
  skills,
  adaptiveMode = 'auto',
  activeModel,
  modelProfile,
  planWorkspaceLocked,
  draftText,
  onBindWorkspace,
  onPickFolder,
  onOpenWorkspace,
  onUpdateChatPrivacy,
  onPinSkills,
  onInsertSkillToken,
  onOpenGlobalSettings,
}: ChatSettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [privacyPending, setPrivacyPending] = useState(false);
  const [privacyError, setPrivacyError] = useState('');
  const anchorRef = useRef<HTMLButtonElement>(null);

  const validFolders = workspaces.filter(ws => ws.directory === 1 && ws.origin !== 'attachment_legacy');
  const selectableFolders = project
    ? validFolders.filter(ws => project.workspaceIds.includes(ws.id))
    : validFolders;

  const availableSkills = skills.filter(sk => sk.enabled && sk.mode !== 'disabled' && sk.trust !== 'untrusted');
  const pinnedIds = chat?.pinnedSkillIds ?? [];
  const projectSkillIds = project?.skillIds ?? [];
  const effectiveMemoryScope = project?.memoryScope ?? 'global_and_project';
  const effectivePolicy: ChatMemoryPolicy = chat?.memoryPolicy ?? (chat?.temporary ? 'isolated' : project?.defaultMemoryPolicy ?? 'normal');

  async function applyPrivacy(patch: { memoryPolicy?: ChatMemoryPolicy; retention?: ChatRetention }) {
    setPrivacyPending(true);
    setPrivacyError('');
    try {
      await onUpdateChatPrivacy(patch);
    } catch (failure) {
      setPrivacyError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setPrivacyPending(false);
    }
  }

  return (
    <>
      <IconButton
        label="Налаштування чату"
        active={open}
        dataAttr="chat-settings-trigger"
        buttonRef={anchorRef}
        ariaExpanded={open}
        onClick={() => setOpen(prev => !prev)}
      >
        <SlidersHorizontal size={17} />
      </IconButton>

      <OverlayMenu
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        role="dialog"
        preferredSide="bottom"
        align="end"
        minWidth={340}
        maxWidth={420}
        ariaLabel="Налаштування поточного чату"
        anchorIdentity={chat?.id ?? 'new'}
        className="chat-settings"
      >
        <div className="chat-settings__header">
          <strong>Налаштування чату</strong>
          <small>{project ? `Проєкт: ${project.name}` : 'Незалежний чат'}</small>
        </div>

        <section className="chat-settings__section" aria-label="Робоча папка чату">
          <div className="chat-settings__title">
            <Folder size={14} />
            <strong>Робоча папка</strong>
          </div>
          {space ? (
            <div className="chat-settings__path">
              <strong>{space.name}</strong>
              <small>{space.root}</small>
            </div>
          ) : (
            <small className="muted">Папку не прив’язано — активний лише режим розмови.</small>
          )}
          <select
            aria-label="Активний робочий простір чату"
            value={space?.id ?? ''}
            disabled={planWorkspaceLocked}
            onChange={event => onBindWorkspace(event.target.value)}
          >
            <option value="">Без папки (лише чат)</option>
            {selectableFolders.map(item => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
          {planWorkspaceLocked && (
            <small className="chat-settings__note">
              <Lock size={12} /> Зміна робочої папки заблокована, доки триває або призупинений ExecutionPlan.
            </small>
          )}
          <div className="toolbar">
            {!project && !planWorkspaceLocked && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  setOpen(false);
                  onPickFolder();
                }}
              >
                Вибрати нову папку
              </button>
            )}
            {space && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  setOpen(false);
                  onOpenWorkspace(space.id);
                }}
              >
                Відкрити простір
              </button>
            )}
          </div>
        </section>

        <section className="chat-settings__section" aria-label="Довгострокова пам’ять чату">
          <div className="chat-settings__title">
            <strong>Довгострокова пам’ять</strong>
            <small>{projectMemoryScopeLabels[effectiveMemoryScope]}</small>
          </div>
          {chat ? (
            <>
              <label className="field">
                Політика чату
                <select
                  aria-label="Довгострокова пам’ять"
                  value={effectivePolicy}
                  disabled={privacyPending}
                  onChange={event => void applyPrivacy({ memoryPolicy: event.target.value as ChatMemoryPolicy })}
                >
                  {chatMemoryPolicies
                    .filter(mode => !chat.temporary || mode === 'isolated' || mode === 'read-only')
                    .map(mode => (
                      <option key={mode} value={mode}>{memoryPolicyLabels[mode]}</option>
                    ))}
                </select>
              </label>
              {chat.temporary && (
                <label className="field">
                  Зберігання тимчасового чату
                  <select
                    aria-label="Зберігання"
                    value={chat.retention ?? 'manual'}
                    disabled={privacyPending}
                    onChange={event => void applyPrivacy({ retention: event.target.value as ChatRetention })}
                  >
                    {chatRetentions.map(mode => (
                      <option key={mode} value={mode}>{retentionLabels[mode]}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <small className="muted">Політика застосується після створення або надсилання першого повідомлення.</small>
          )}
          {project?.memoryScope === 'none' && (
            <small className="chat-settings__note">Проєкт обмежує довгострокову пам’ять («Без довгострокової пам’яті»).</small>
          )}
          {chat?.temporary && (
            <small className="chat-settings__note">Тимчасовий чат ізольований від запису досвіду в довгострокову пам’ять.</small>
          )}
          {privacyError && <small className="chat-history__danger">{privacyError}</small>}
        </section>

        <section className="chat-settings__section" aria-label="Навички чату">
          <div className="chat-settings__title">
            <strong>Навички (Skills)</strong>
            <small>Закріплено: {pinnedIds.length}</small>
          </div>
          {projectSkillIds.length > 0 && (
            <small className="muted">Навичок проєкту: {projectSkillIds.length}. Доступний також автоматичний підбір.</small>
          )}
          {availableSkills.length === 0 ? (
            <small className="muted">Увімкнені довірені навички відсутні.</small>
          ) : (
            <div className="chat-settings__skills">
              {availableSkills.map(sk => {
                const checked = pinnedIds.includes(sk.id);
                return (
                  <div className="chat-settings__skill-row" key={sk.id}>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={event => {
                          const next = event.target.checked
                            ? [...new Set([...pinnedIds, sk.id])]
                            : pinnedIds.filter(id => id !== sk.id);
                          onPinSkills(next);
                        }}
                      />
                      <span><strong>${sk.slug}</strong> — {sk.name}</span>
                    </label>
                    <button
                      type="button"
                      className="button activity__btn"
                      aria-label={`Вставити $${sk.slug}`}
                      onClick={() => {
                        const token = '$' + sk.slug;
                        if (!draftText.includes(token)) {
                          onInsertSkillToken(token);
                        }
                        setOpen(false);
                      }}
                    >
                      Вставити
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="chat-settings__section" aria-label="Продуктивність і модель">
          <div className="chat-settings__title">
            <strong>Продуктивність (глобально)</strong>
            <small>{adaptiveLabels[adaptiveMode]}</small>
          </div>
          <small className="muted">
            Модель: {activeModel} · Калібрування: {modelProfile ? calibrationLabels[modelProfile.state] : 'Немає профілю'}
          </small>
          <button
            type="button"
            className="button"
            onClick={() => {
              setOpen(false);
              onOpenGlobalSettings();
            }}
          >
            Глобальні налаштування ресурсів
          </button>
        </section>
      </OverlayMenu>
    </>
  );
}
