import { useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  Cpu,
  FileText,
  Folder,
  MessageSquarePlus,
  Pin,
  Plus,
  Save,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  chatMemoryPolicies,
  chatPermissionPresets,
  projectMemoryScopes,
} from '../contracts';
import type {
  ChatMemoryPolicy,
  ChatPermissionPreset,
  Model,
  ModelInventoryItem,
  Project,
  ProjectMemoryScope,
  SkillRecord,
  Workspace,
  WorkspacePermissions,
} from '../contracts';
import {
  api,
  chatMemoryPolicyLabels,
  chatPresetLabels,
  date,
  permissionLabels,
  projectMemoryScopeLabels,
  resolveUiPresetPermissions,
} from './controls';
import type { Run } from './controls';

export function ProjectView({
  project,
  workspaces,
  skills,
  models,
  inventory,
  run,
  onUpdate,
  onNewChat,
  onAttachWorkspace,
  onDetachWorkspace,
  onOpenWorkspace,
  onPickFolder,
  onAddResource,
  onRemoveResource,
  onDeleteProject,
}: {
  project: Project;
  workspaces: Workspace[];
  skills: SkillRecord[];
  models?: Model[];
  inventory?: ModelInventoryItem[];
  run: Run;
  onUpdate: (patch: Parameters<NonNullable<typeof api.updateProject>>[0]) => Promise<void>;
  onNewChat: (projectId: string) => void;
  onAttachWorkspace: (projectId: string, workspaceId: string) => Promise<void>;
  onDetachWorkspace: (projectId: string, workspaceId: string) => Promise<void>;
  onOpenWorkspace: (workspaceId: string) => void;
  onPickFolder: (projectId: string) => Promise<void>;
  onAddResource: (projectId: string, path?: string) => Promise<void>;
  onRemoveResource: (projectId: string, resourceId: string) => Promise<void>;
  onDeleteProject: (project: Project) => void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [instructions, setInstructions] = useState(project.instructions);
  const [defaultModel, setDefaultModel] = useState(project.defaultModel ?? '');
  const [memoryScope, setMemoryScope] = useState<ProjectMemoryScope>(project.memoryScope);
  const [defaultMemoryPolicy, setDefaultMemoryPolicy] = useState<ChatMemoryPolicy>(project.defaultMemoryPolicy);
  const [defaultPermissionPreset, setDefaultPermissionPreset] = useState<ChatPermissionPreset>(project.defaultPermissionPreset);
  const [defaultPermissions, setDefaultPermissions] = useState<WorkspacePermissions>(
    project.defaultPermissions ?? resolveUiPresetPermissions(project.defaultPermissionPreset, true),
  );
  const [skillIds, setSkillIds] = useState<string[]>(project.skillIds);
  const [attachTarget, setAttachTarget] = useState('');
  const [resourcePath, setResourcePath] = useState('');

  useEffect(() => {
    setName(project.name);
    setDescription(project.description);
    setInstructions(project.instructions);
    setDefaultModel(project.defaultModel ?? '');
    setMemoryScope(project.memoryScope);
    setDefaultMemoryPolicy(project.defaultMemoryPolicy);
    setDefaultPermissionPreset(project.defaultPermissionPreset);
    setDefaultPermissions(project.defaultPermissions ?? resolveUiPresetPermissions(project.defaultPermissionPreset, true));
    setSkillIds(project.skillIds);
  }, [project]);

  const attachedWorkspaces = workspaces.filter(ws => project.workspaceIds.includes(ws.id));
  const availableWorkspaces = workspaces.filter(ws => !project.workspaceIds.includes(ws.id) && ws.origin !== 'attachment_legacy');
  const availableSkills = skills.filter(sk => sk.enabled && sk.mode !== 'disabled' && sk.trust !== 'untrusted');
  const eligibleModels = Array.from(new Set([
    ...(defaultModel ? [defaultModel] : []),
    ...((inventory?.length ? inventory.filter(m => m.chatEligible).map(m => m.name) : (models ?? []).filter(m => m.chatEligible !== false).map(m => m.name))),
  ]));

  const dirty =
    name.trim() !== project.name ||
    description.trim() !== project.description ||
    instructions.trim() !== project.instructions ||
    (defaultModel || null) !== (project.defaultModel ?? null) ||
    memoryScope !== project.memoryScope ||
    defaultMemoryPolicy !== project.defaultMemoryPolicy ||
    defaultPermissionPreset !== project.defaultPermissionPreset ||
    JSON.stringify(defaultPermissions) !== JSON.stringify(project.defaultPermissions ?? resolveUiPresetPermissions(project.defaultPermissionPreset, true)) ||
    JSON.stringify(skillIds) !== JSON.stringify(project.skillIds);

  function saveAll() {
    if (!name.trim()) return;
    void run(() => onUpdate({
      id: project.id,
      name: name.trim(),
      description: description.trim(),
      instructions: instructions.trim(),
      defaultModel: defaultModel || null,
      memoryScope,
      defaultMemoryPolicy,
      defaultPermissionPreset,
      defaultPermissions: defaultPermissionPreset === 'custom' ? defaultPermissions : undefined,
      skillIds,
    }));
  }

  return <div className="project-view">
    <div className="card project-view__header">
      <div className="card__heading">
        <div>
          <strong>{project.name}</strong>
          <small>Створено {date(project.createdAt)}{project.archivedAt ? ' · Архівовано' : ''}</small>
        </div>
        <div className="toolbar">
          {!project.archivedAt && (
            <button type="button" className="button button--primary" onClick={() => onNewChat(project.id)}>
              <MessageSquarePlus size={15} />Новий чат у проєкті
            </button>
          )}
          <button
            type="button"
            className="button"
            onClick={() => void run(() => onUpdate({ id: project.id, pinned: !project.pinned }))}
          >
            <Pin size={15} />{project.pinned ? 'Відкріпити' : 'Закріпити'}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => void run(() => onUpdate({ id: project.id, archived: !project.archivedAt }))}
          >
            <Archive size={15} />{project.archivedAt ? 'Відновити з архіву' : 'Архівувати'}
          </button>
          <button
            type="button"
            className="button project-view__danger"
            onClick={() => onDeleteProject(project)}
          >
            <Trash2 size={15} />Видалити проєкт
          </button>
        </div>
      </div>
    </div>

    <section className="card project-view__section" aria-label="Основні налаштування проєкту">
      <div className="card__heading"><strong><FileText size={16} /> Основні</strong></div>
      <div className="project-view__grid">
        <label className="field">
          Назва проєкту
          <input
            type="text"
            maxLength={120}
            value={name}
            onChange={event => setName(event.target.value)}
            aria-label="Назва проєкту"
          />
        </label>
        <label className="field">
          Короткий опис
          <input
            type="text"
            maxLength={1000}
            value={description}
            onChange={event => setDescription(event.target.value)}
            placeholder="Призначення та межі проєкту"
          />
        </label>
      </div>
      <label className="field">
        Інструкції проєкту (передаються як контекст без розширення прав і без обходу правил безпеки)
        <textarea
          rows={5}
          maxLength={12000}
          value={instructions}
          onChange={event => setInstructions(event.target.value)}
          placeholder="Стиль коду, структура репозиторію, мовні вимоги та специфічні орієнтири проєкту…"
        />
      </label>
    </section>

    <section className="card project-view__section" aria-label="Робочі простори проєкту">
      <div className="card__heading"><strong><Folder size={16} /> Робочі простори</strong></div>
      <p className="muted">Робочий простір визначає максимальну межу файлових і командних дозволів. Проєкт може працювати і без прив’язаних папок.</p>
      <div className="project-view__list">
        {attachedWorkspaces.length === 0 && <span className="muted">До проєкту ще не прив’язано робочих просторів.</span>}
        {attachedWorkspaces.map(ws => (
          <div className="project-view__item" key={ws.id}>
            <div>
              <strong>{ws.name}</strong>
              <small>{ws.root}</small>
            </div>
            <div className="toolbar">
              <button type="button" className="button" onClick={() => onOpenWorkspace(ws.id)}>Відкрити</button>
              <button type="button" className="button" onClick={() => void run(() => onDetachWorkspace(project.id, ws.id))}>Відв’язати</button>
            </div>
          </div>
        ))}
      </div>
      <div className="toolbar">
        {availableWorkspaces.length > 0 && <>
          <select aria-label="Додати наявний робочий простір" value={attachTarget} onChange={event => setAttachTarget(event.target.value)}>
            <option value="">Оберіть наявний простір…</option>
            {availableWorkspaces.map(ws => <option key={ws.id} value={ws.id}>{ws.name}</option>)}
          </select>
          <button
            type="button"
            className="button"
            disabled={!attachTarget}
            onClick={() => {
              if (!attachTarget) return;
              const targetId = attachTarget;
              setAttachTarget('');
              void run(() => onAttachWorkspace(project.id, targetId));
            }}
          >
            <Plus size={14} />Прив’язати
          </button>
        </>}
        <button type="button" className="button" onClick={() => void run(() => onPickFolder(project.id))}>
          <Folder size={14} />Додати нову папку
        </button>
      </div>
    </section>

    <section className="card project-view__section" aria-label="Довідкові ресурси проєкту">
      <div className="card__heading"><strong><FileText size={16} /> Ресурси проєкту</strong></div>
      <p className="muted">Довідкові файли та зображення зберігаються всередині проєкту і не створюють записів робочих просторів.</p>
      <div className="project-view__list">
        {(project.resources ?? []).length === 0 && <span className="muted">Довідкових ресурсів поки немає.</span>}
        {(project.resources ?? []).map(res => (
          <div className="project-view__item" key={res.id}>
            <div>
              <strong>{res.name}</strong>
              <small>{res.kind === 'image' ? 'Зображення' : 'Текст'} · {res.path}</small>
            </div>
            <button
              type="button"
              className="button"
              onClick={() => void run(() => onRemoveResource(project.id, res.id))}
            >
              <X size={14} />Прибрати
            </button>
          </div>
        ))}
      </div>
      <div className="toolbar">
        {api.desktop ? (
          <button type="button" className="button" onClick={() => void run(() => onAddResource(project.id))}>
            <Plus size={14} />Додати довідковий файл
          </button>
        ) : <>
          <input
            type="text"
            value={resourcePath}
            onChange={event => setResourcePath(event.target.value)}
            placeholder="Абсолютний шлях до файлу (.md, .txt, .png…)"
            aria-label="Шлях до ресурсу проєкту"
          />
          <button
            type="button"
            className="button"
            disabled={!resourcePath.trim()}
            onClick={() => {
              const value = resourcePath.trim();
              setResourcePath('');
              void run(() => onAddResource(project.id, value));
            }}
          >
            <Plus size={14} />Додати
          </button>
        </>}
      </div>
    </section>

    <div className="project-view__split">
      <section className="card project-view__section" aria-label="Модель за замовчуванням">
        <div className="card__heading"><strong><Cpu size={16} /> Модель</strong></div>
        <label className="field">
          Модель за замовчуванням для нових чатів
          <select aria-label="Модель проєкту за замовчуванням" value={defaultModel} onChange={event => setDefaultModel(event.target.value)}>
            <option value="">Використовувати глобальну модель</option>
            {eligibleModels.map(model => <option key={model} value={model}>{model}</option>)}
          </select>
        </label>
        <p className="muted">Після старту запуску або плану модель конкретного чату фіксується до його завершення.</p>
      </section>

      <section className="card project-view__section" aria-label="Пам’ять проєкту">
        <div className="card__heading"><strong><BookOpen size={16} /> Пам’ять</strong></div>
        <label className="field">
          Область пам’яті проєкту
          <select aria-label="Область пам’яті проєкту" value={memoryScope} onChange={event => setMemoryScope(event.target.value as ProjectMemoryScope)}>
            {projectMemoryScopes.map(scope => <option key={scope} value={scope}>{projectMemoryScopeLabels[scope]}</option>)}
          </select>
        </label>
        <label className="field">
          Політика пам’яті нових чатів
          <select aria-label="Політика пам’яті нових чатів" value={defaultMemoryPolicy} onChange={event => setDefaultMemoryPolicy(event.target.value as ChatMemoryPolicy)}>
            {chatMemoryPolicies.map(policy => <option key={policy} value={policy}>{chatMemoryPolicyLabels[policy]}</option>)}
          </select>
        </label>
      </section>
    </div>

    <section className="card project-view__section" aria-label="Навички проєкту">
      <div className="card__heading"><strong><Sparkles size={16} /> Skills</strong></div>
      <div className="permissions-grid">
        {availableSkills.length === 0 && <span className="muted">Увімкнених навичок не знайдено.</span>}
        {availableSkills.map(sk => (
          <label className="card--row" key={sk.id}>
            <input
              type="checkbox"
              checked={skillIds.includes(sk.id)}
              onChange={event => {
                setSkillIds(prev => event.target.checked ? [...new Set([...prev, sk.id])] : prev.filter(item => item !== sk.id));
              }}
            />
            <span><strong>${sk.slug}</strong> — {sk.name}</span>
          </label>
        ))}
      </div>
    </section>

    <section className="card project-view__section" aria-label="Типові дозволи для чатів проєкту">
      <div className="card__heading"><strong><Shield size={16} /> Доступи нових чатів</strong></div>
      <label className="field">
        Пресет дозволів за замовчуванням
        <select
          aria-label="Пресет дозволів проєкту"
          value={defaultPermissionPreset}
          onChange={event => {
            const nextPreset = event.target.value as ChatPermissionPreset;
            setDefaultPermissionPreset(nextPreset);
            if (nextPreset !== 'custom') {
              setDefaultPermissions(resolveUiPresetPermissions(nextPreset, true));
            }
          }}
        >
          {chatPermissionPresets.map(preset => <option key={preset} value={preset}>{chatPresetLabels[preset]}</option>)}
        </select>
      </label>
      <p className="muted">Права чату завжди обмежуються перетином із дозволами прив’язаного робочого простору. Термінал у Windows виконується без OS-пісочниці з правами поточного користувача.</p>
      {defaultPermissionPreset === 'custom' && (
        <div className="permissions-grid">
          {permissionLabels.map(([key, label]) => (
            <label className="card--row" key={key}>
              <input
                type="checkbox"
                checked={Boolean(defaultPermissions[key])}
                onChange={event => setDefaultPermissions(prev => ({ ...prev, [key]: event.target.checked }))}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}
      <div className="toolbar">
        <button type="button" className="button button--primary" disabled={!dirty || !name.trim()} onClick={saveAll}>
          <Save size={15} />Зберегти налаштування проєкту
        </button>
      </div>
    </section>
  </div>;
}
