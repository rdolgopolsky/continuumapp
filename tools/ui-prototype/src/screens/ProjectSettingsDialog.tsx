import { Archive, Folder, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Controls';
import { Input, Textarea } from '../components/Input';
import { Dialog } from '../components/Overlay';
import { PRESET_LABELS } from '../fixtures/data';
import { usePrototype } from '../state/store';
import type { DemoProject, MemoryPolicy, MemoryScope, PermissionPreset } from '../state/types';

const DEMO_FOLDERS = [
  'D:\\Demo\\continuum-arcade',
  'D:\\Demo\\docs-analytics',
  'D:\\Demo\\sandbox-web',
];

export function ProjectSettingsDialog() {
  const { state, dispatch } = usePrototype();
  const { open, projectId } = state.projectDialogMode;
  const existing = projectId ? state.projects.find(p => p.id === projectId) : undefined;

  const [name, setName] = useState('');
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [instructions, setInstructions] = useState('');
  const [defaultModel, setDefaultModel] = useState('qwen3.5:9b');
  const [description, setDescription] = useState('');
  const [memoryScope, setMemoryScope] = useState<MemoryScope>('global_and_project');
  const [defaultMemoryPolicy, setDefaultMemoryPolicy] = useState<MemoryPolicy>('normal');
  const [defaultPermissionPreset, setDefaultPermissionPreset] = useState<PermissionPreset>('ask');
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [extraFolder, setExtraFolder] = useState('');
  const [referenceText, setReferenceText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (existing) {
      setName(existing.name);
      setFolderPath(existing.folderPath);
      setInstructions(existing.instructions);
      setDefaultModel(existing.defaultModel);
      setDescription(existing.description);
      setMemoryScope(existing.memoryScope);
      setDefaultMemoryPolicy(existing.defaultMemoryPolicy);
      setDefaultPermissionPreset(existing.defaultPermissionPreset);
      setSkillIds(existing.skillIds);
      setExtraFolder(existing.extraFolders.join(', '));
      setReferenceText(existing.references.join(', '));
    } else {
      setName('');
      setFolderPath('D:\\Demo\\continuum-arcade');
      setInstructions('');
      setDefaultModel(state.settings.defaultModel);
      setDescription('');
      setMemoryScope('global_and_project');
      setDefaultMemoryPolicy('normal');
      setDefaultPermissionPreset('read_only');
      setSkillIds([]);
      setExtraFolder('');
      setReferenceText('');
    }
  }, [open, existing, state.settings.defaultModel]);

  const handleSave = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const project: DemoProject = {
      id: existing?.id ?? `proj-${Date.now()}`,
      name: cleanName,
      folderPath,
      instructions: instructions.trim(),
      defaultModel,
      description: description.trim(),
      memoryScope,
      defaultMemoryPolicy,
      defaultPermissionPreset,
      skillIds,
      extraFolders: extraFolder
        .split(',')
        .map(s => s.trim())
        .filter(Boolean),
      references: referenceText
        .split(',')
        .map(s => s.trim())
        .filter(Boolean),
      pinned: existing?.pinned ?? false,
      collapsed: existing?.collapsed ?? false,
      archived: existing?.archived ?? false,
    };
    dispatch({ type: 'SAVE_PROJECT', project });
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={() => dispatch({ type: 'CLOSE_PROJECT_DIALOG' })}
        title={existing ? `Налаштування проєкту: ${existing.name}` : 'Новий демонстраційний проєкт'}
        wide
        footer={
          <>
            <div className="c2-dialog__footer-group">
              {existing ? (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      dispatch({
                        type: 'SAVE_PROJECT',
                        project: { ...existing, archived: !existing.archived },
                      })
                    }
                  >
                    <Archive size={14} /> {existing.archived ? 'Відновити з архіву' : 'Архівувати'}
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={14} /> Видалити проєкт
                  </Button>
                </>
              ) : null}
            </div>
            <div className="c2-dialog__footer-group">
              <Button variant="ghost" onClick={() => dispatch({ type: 'CLOSE_PROJECT_DIALOG' })}>
                Скасувати
              </Button>
              <Button variant="primary" disabled={!name.trim()} onClick={handleSave}>
                Зберегти
              </Button>
            </div>
          </>
        }
      >
        <Input
          label="Назва проєкту"
          placeholder="Наприклад, Continuum UI"
          value={name}
          onChange={event => setName(event.target.value)}
        />

        <div className="c2-input-wrap">
          <span className="c2-input-label">Робоча папка (демо-адаптер без доступу до реального диска)</span>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <select
              aria-label="Вибір демонстраційної папки проєкту"
              className="c2-select"
              value={folderPath ?? ''}
              onChange={event => setFolderPath(event.target.value || null)}
            >
              <option value="">Без робочої папки</option>
              {DEMO_FOLDERS.map(dir => (
                <option key={dir} value={dir}>
                  {dir}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setFolderPath(prev => (prev ? null : DEMO_FOLDERS[0]))}
            >
              <Folder size={14} /> {folderPath ? 'Очистити' : 'Обрати демо'}
            </Button>
          </div>
        </div>

        <Textarea
          label="Інструкції агента"
          placeholder="Архітектурні вимоги, стиль коду та правила перевірки для чатів проєкту…"
          value={instructions}
          onChange={event => setInstructions(event.target.value)}
        />

        <label className="c2-input-wrap">
          <span className="c2-input-label">Модель для нових чатів</span>
          <select
            aria-label="Модель для нових чатів"
            className="c2-select"
            value={defaultModel}
            onChange={event => setDefaultModel(event.target.value)}
          >
            {state.models
              .filter(m => m.selectable)
              .map(m => (
                <option key={m.id} value={m.id}>
                  {m.shortName} ({m.fullTag})
                </option>
              ))}
          </select>
        </label>

        <details className="c2-surface">
          <summary style={{ cursor: 'pointer', fontWeight: 500 }}>Додаткові налаштування проєкту</summary>
          <div style={{ display: 'grid', gap: '12px', paddingTop: '8px' }}>
            <Input label="Опис" value={description} onChange={event => setDescription(event.target.value)} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <label className="c2-input-wrap">
                <span className="c2-input-label">Memory Scope</span>
                <select
                  className="c2-select"
                  value={memoryScope}
                  onChange={event => setMemoryScope(event.target.value as MemoryScope)}
                >
                  <option value="global_and_project">Глобальна + Проєктна</option>
                  <option value="project_only">Лише проєктна</option>
                  <option value="none">Вимкнено</option>
                </select>
              </label>
              <label className="c2-input-wrap">
                <span className="c2-input-label">Memory Policy</span>
                <select
                  className="c2-select"
                  value={defaultMemoryPolicy}
                  onChange={event => setDefaultMemoryPolicy(event.target.value as MemoryPolicy)}
                >
                  <option value="normal">Читання й запис</option>
                  <option value="read-only">Тільки читання</option>
                  <option value="write-only">Тільки запис</option>
                  <option value="isolated">Ізольована</option>
                </select>
              </label>
            </div>
            <label className="c2-input-wrap">
              <span className="c2-input-label">Типові дозволи</span>
              <select
                className="c2-select"
                value={defaultPermissionPreset}
                onChange={event => setDefaultPermissionPreset(event.target.value as PermissionPreset)}
              >
                {(Object.keys(PRESET_LABELS) as PermissionPreset[]).map(p => (
                  <option key={p} value={p}>
                    {PRESET_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>
            <div className="c2-input-wrap">
              <span className="c2-input-label">Навички проєкту (Skills)</span>
              <div style={{ display: 'grid', gap: '4px' }}>
                {state.skills.map(sk => (
                  <Checkbox
                    key={sk.id}
                    label={sk.name}
                    checked={skillIds.includes(sk.id)}
                    onChange={checked =>
                      setSkillIds(prev => (checked ? [...prev, sk.id] : prev.filter(id => id !== sk.id)))
                    }
                  />
                ))}
              </div>
            </div>
            <Input
              label="Додаткові папки (через кому)"
              value={extraFolder}
              onChange={event => setExtraFolder(event.target.value)}
            />
            <Input
              label="Довідкові матеріали (через кому)"
              value={referenceText}
              onChange={event => setReferenceText(event.target.value)}
            />
          </div>
        </details>
      </Dialog>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Підтвердити видалення проєкту"
        footer={
          <div className="c2-dialog__footer-group" style={{ marginLeft: 'auto' }}>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Скасувати
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (existing) dispatch({ type: 'DELETE_PROJECT', projectId: existing.id });
                setConfirmDelete(false);
              }}
            >
              Видалити проєкт
            </Button>
          </div>
        }
      >
        <p>
          Видалити демонстраційний проєкт «{existing?.name}»? Чати залишаться у списку звичайних чатів без прив’язки до папки.
        </p>
      </Dialog>
    </>
  );
}
