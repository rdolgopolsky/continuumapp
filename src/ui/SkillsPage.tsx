import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileText,
  FolderPlus,
  History,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  DiscoveredLocalSkill,
  SkillActivationMode,
  SkillDetail,
  SkillProposal,
  SkillRecord,
  SkillRevision,
  SkillScope,
  Workspace,
} from '../contracts';
import { api, date } from './controls';

type DetailTab = 'overview' | 'editor' | 'resources' | 'settings' | 'history' | 'analytics';
type DrawerMode = 'none' | 'create' | 'discover' | 'proposals';

const modeLabels: Record<SkillActivationMode, string> = {
  auto: 'Автоматично',
  mandatory: 'Обов’язкова',
  disabled: 'Вимкнена',
};

const trustLabels: Record<SkillRecord['trust'], string> = {
  builtin: 'Вбудована',
  verified: 'Перевірена',
  untrusted: 'Потребує перевірки',
};

const compatLabels: Record<SkillRecord['compatibility']['status'], string> = {
  compatible: 'Сумісна',
  partial: 'Частково сумісна',
  incompatible: 'Несумісна',
};

export function SkillsPage({
  skills,
  proposals,
  workspaces,
  run,
  onStateChange,
}: {
  skills: SkillRecord[];
  proposals: SkillProposal[];
  workspaces: Workspace[];
  run: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  onStateChange: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'untrusted' | 'mandatory'>('all');
  const [selectedId, setSelectedId] = useState<string>('');
  const [detail, setDetail] = useState<SkillDetail>();
  const [revisions, setRevisions] = useState<SkillRevision[]>([]);
  const [editorMarkdown, setEditorMarkdown] = useState('');
  const [resourcePath, setResourcePath] = useState('');
  const [resourceText, setResourceText] = useState('');
  const [tab, setTab] = useState<DetailTab>('overview');
  const [drawer, setDrawer] = useState<DrawerMode>('none');
  const [discovered, setDiscovered] = useState<DiscoveredLocalSkill[]>([]);
  const [customDir, setCustomDir] = useState('');
  const [folderInput, setFolderInput] = useState('');
  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createCategory, setCreateCategory] = useState('Користувацькі');
  const [createBody, setCreateBody] = useState('# Нова навичка\n\n## Правила\n1. Опишіть чіткі правила роботи.\n\n## Перевірка\n1. Вкажіть критерії перевірки.');
  const [notice, setNotice] = useState('');
  const zipInputRef = useRef<HTMLInputElement>(null);

  const pendingProposals = useMemo(
    () => proposals.filter(item => item.status === 'pending'),
    [proposals],
  );

  const categories = useMemo(
    () => [...new Set(skills.map(item => item.category))].sort(),
    [skills],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter(item => {
      if (categoryFilter && item.category !== categoryFilter) return false;
      if (statusFilter === 'enabled' && !item.enabled) return false;
      if (statusFilter === 'untrusted' && item.trust !== 'untrusted') return false;
      if (statusFilter === 'mandatory' && item.mode !== 'mandatory') return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [skills, query, categoryFilter, statusFilter]);

  useEffect(() => {
    if (!selectedId && filtered.length > 0) {
      setSelectedId(filtered[0].id);
    } else if (selectedId && !skills.some(s => s.id === selectedId)) {
      setSelectedId(filtered[0]?.id ?? '');
    }
  }, [filtered, selectedId, skills]);

  async function loadDetail(skillId: string) {
    if (!skillId) {
      setDetail(undefined);
      setRevisions([]);
      return;
    }
    const loaded = await run(async () => Promise.all([api.skillDetail(skillId), api.skillRevisions(skillId)]));
    if (!loaded) return;
    setDetail(loaded[0]);
    setEditorMarkdown(loaded[0].markdown);
    setRevisions(loaded[1]);
    setResourcePath('');
    setResourceText('');
  }

  useEffect(() => {
    void loadDetail(selectedId);
  }, [selectedId]);

  async function handleSaveMarkdown() {
    if (!detail) return;
    const saved = await run(() => api.skillSave({ id: detail.skill.id, markdown: editorMarkdown }));
    if (!saved) return;
    setDetail(saved);
    setEditorMarkdown(saved.markdown);
    const revs = await run(() => api.skillRevisions(detail.skill.id));
    if (revs) setRevisions(revs);
    await onStateChange();
    setNotice('Зміни збережено як нову версію v' + saved.skill.version);
  }

  async function handleSettings(patch: {
    enabled?: boolean;
    mode?: SkillActivationMode;
    scope?: SkillScope;
    workspaceIds?: string[];
    trust?: SkillRecord['trust'];
  }) {
    if (!detail) return;
    const updated = await run(() => api.skillSettings({ id: detail.skill.id, ...patch }));
    if (!updated) return;
    await loadDetail(detail.skill.id);
    await onStateChange();
  }

  async function handleDiscoverLocal(dirs?: string[]) {
    setDrawer('discover');
    const items = await run(() => api.skillDiscoverLocal(dirs));
    if (items) setDiscovered(items);
  }

  async function handleImportFolder(pathValue?: string, origin?: SkillRecord['origin']) {
    const imported = await run(() => api.skillImportFolder({ path: pathValue, origin }));
    if (!imported) return;
    await onStateChange();
    setSelectedId(imported.skill.id);
    setDrawer('none');
    setNotice(`Імпортовано навичку «${imported.skill.name}» зі статусом перевірки.`);
  }

  async function handleZipFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const base64 = btoa(binary);
    const imported = await run(() => api.skillImportZip({ filename: file.name, base64 }));
    if (!imported) return;
    await onStateChange();
    setSelectedId(imported.skill.id);
    setDrawer('none');
    setNotice(`Імпортовано ZIP-пакет «${imported.skill.name}».`);
  }

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    const created = await run(() => api.skillCreate({
      name: createName,
      description: createDesc,
      category: createCategory,
      body: createBody,
      scope: 'global',
    }));
    if (!created) return;
    setCreateName('');
    setCreateDesc('');
    setDrawer('none');
    await onStateChange();
    setSelectedId(created.skill.id);
    setNotice(`Створено навичку «${created.skill.name}».`);
  }

  const activeSkill = detail?.skill;

  return <section className="skills" aria-label="Керування навичками">
    <div className="skills__toolbar">
      <div className="skills__toolbar-actions">
        <button type="button" className="button button--primary" onClick={() => setDrawer(drawer === 'create' ? 'none' : 'create')}>
          <Plus size={15} />Створити навичку
        </button>
        <button type="button" className="button" onClick={() => void handleDiscoverLocal()}>
          <Search size={15} />Локальні скіли Codex
        </button>
        <button type="button" className="button" onClick={() => void handleImportFolder(folderInput.trim() || undefined, 'folder')}>
          <FolderPlus size={15} />Імпорт папки
        </button>
        <button type="button" className="button" onClick={() => zipInputRef.current?.click()}>
          <Upload size={15} />Імпорт ZIP
        </button>
        <input ref={zipInputRef} type="file" accept=".zip" className="skills__file-input" onChange={event => void handleZipFileChange(event)} aria-label="Вибрати ZIP-архів навички" />
        <button type="button" className="button" onClick={() => setDrawer(drawer === 'proposals' ? 'none' : 'proposals')}>
          <Sparkles size={15} />Пропозиції ({pendingProposals.length})
        </button>
      </div>
      {notice && <div className="skills__notice">{notice}</div>}
    </div>

    {drawer === 'create' && <form className="panel skills__drawer" onSubmit={event => void handleCreateSubmit(event)}>
      <h2>Нова навичка Agent Skills</h2>
      <div className="skills__form-grid">
        <input required placeholder="slug-назва (наприклад, api-validation)" value={createName} onChange={e => setCreateName(e.target.value)} />
        <input placeholder="Категорія" value={createCategory} onChange={e => setCreateCategory(e.target.value)} />
      </div>
      <input required placeholder="Короткий опис призначення (до 1024 символів)" value={createDesc} onChange={e => setCreateDesc(e.target.value)} />
      <textarea rows={7} value={createBody} onChange={e => setCreateBody(e.target.value)} />
      <div className="toolbar">
        <button type="submit" className="button button--primary">Зберегти навичку</button>
        <button type="button" className="button" onClick={() => setDrawer('none')}>Скасувати</button>
      </div>
    </form>}

    {drawer === 'discover' && <section className="panel skills__drawer">
      <div className="skills__drawer-head">
        <h2>Виявлені локальні навички (Codex / Agents)</h2>
        <button type="button" className="button" onClick={() => setDrawer('none')}>Закрити</button>
      </div>
      <p className="muted">Оригінальні файли ніколи не змінюються. Кожна імпортована навичка позначається як недовірена до перевірки та не запускає скрипти автоматично.</p>
      <div className="toolbar">
        <input placeholder="Додатковий абсолютний шлях директорії (необов’язково)" value={customDir} onChange={e => setCustomDir(e.target.value)} />
        <button type="button" className="button" onClick={() => void handleDiscoverLocal(customDir.trim() ? [customDir.trim()] : [])}>Сканувати</button>
      </div>
      <div className="toolbar">
        <input placeholder="Або вставте шлях конкретної папки з SKILL.md" value={folderInput} onChange={e => setFolderInput(e.target.value)} />
        <button type="button" className="button" disabled={!folderInput.trim()} onClick={() => void handleImportFolder(folderInput.trim(), 'folder')}>Імпортувати за шляхом</button>
      </div>
      <div className="skills__discover-list">
        {discovered.map(item => <article className="skills__discover-item" key={item.directory}>
          <div className="skills__discover-top">
            <strong>{item.name}</strong>
            <span className="skills__badge">{item.source}</span>
            <span className={'skills__badge skills__badge--' + item.compatibility.status}>{compatLabels[item.compatibility.status]}</span>
            {item.alreadyImported && <span className="skills__badge">Уже імпортовано</span>}
          </div>
          <p>{item.description}</p>
          <code className="skills__path">{item.directory}</code>
          {item.compatibility.agentQuirks.length > 0 && <div className="skills__warnings">{item.compatibility.agentQuirks.join(' ')}</div>}
          <div className="toolbar">
            <button type="button" className="button button--primary" onClick={() => void handleImportFolder(item.directory, item.source === 'custom' ? 'folder' : 'codex')}>
              Імпортувати копію
            </button>
          </div>
        </article>)}
        {!discovered.length && <p className="muted">Локальні директорії скілів порожні або не знайдені.</p>}
      </div>
    </section>}

    {drawer === 'proposals' && <section className="panel skills__drawer">
      <div className="skills__drawer-head">
        <h2>Пропозиції навичок на основі перевіреного досвіду</h2>
        <button type="button" className="button" onClick={() => setDrawer('none')}>Закрити</button>
      </div>
      <div className="skills__discover-list">
        {proposals.map(item => <article className="skills__discover-item" key={item.id}>
          <div className="skills__discover-top">
            <strong>{item.name}</strong>
            <span className="skills__badge">{item.kind === 'improve' ? 'Покращення' : 'Нова навичка'}</span>
            <span className="skills__badge">{item.status}</span>
          </div>
          <p>{item.rationale}</p>
          <div className="skills__meta-box">
            <strong>Джерела досвіду:</strong>
            <ul>{item.experienceSources.map(src => <li key={src.id}>{src.summary}</li>)}</ul>
            <strong>Критерії перевірки:</strong>
            <ul>{item.verificationCriteria.map((c, idx) => <li key={idx}>{c}</li>)}</ul>
          </div>
          <pre className="skills__preview">{item.markdown.slice(0, 1200)}</pre>
          {item.status === 'pending' && <div className="toolbar">
            <button type="button" className="button button--primary" onClick={() => void run(async () => { await api.skillProposalDecide({ id: item.id, approve: true }); await onStateChange(); })}>
              Схвалити та застосувати
            </button>
            <button type="button" className="button" onClick={() => void run(async () => { await api.skillProposalDecide({ id: item.id, approve: false }); await onStateChange(); })}>
              Відхилити
            </button>
          </div>}
        </article>)}
        {!proposals.length && <p className="muted">Поки що немає пропозицій навичок із виконаних завдань.</p>}
      </div>
    </section>}

    <div className="skills__layout">
      <div className="skills__sidebar">
        <div className="skills__filters">
          <input
            type="search"
            aria-label="Пошук навичок"
            placeholder="Пошук за назвою, описом або тегом…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <select aria-label="Категорія навичок" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
            <option value="">Усі категорії ({skills.length})</option>
            {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          <select aria-label="Фільтр статусу" value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}>
            <option value="all">Усі статуси</option>
            <option value="enabled">Лише активні</option>
            <option value="mandatory">Обов’язкові</option>
            <option value="untrusted">Потребують перевірки</option>
          </select>
        </div>

        <div className="skills__list">
          {filtered.map(item => <button
            type="button"
            key={item.id}
            className={item.id === selectedId ? 'skills__card skills__card--active' : 'skills__card'}
            onClick={() => setSelectedId(item.id)}
          >
            <div className="skills__card-top">
              <strong>{item.name}</strong>
              <span className={'skills__badge skills__badge--' + (item.enabled ? item.mode : 'disabled')}>
                {item.enabled ? modeLabels[item.mode] : 'Вимкнено'}
              </span>
            </div>
            <p className="skills__card-desc">{item.description}</p>
            <div className="skills__card-meta">
              <span className="skills__badge">{item.category}</span>
              <span className={'skills__badge skills__badge--' + item.trust}>{trustLabels[item.trust]}</span>
              <span className={'skills__badge skills__badge--' + item.compatibility.status}>{compatLabels[item.compatibility.status]}</span>
            </div>
          </button>)}
          {!filtered.length && <p className="muted">Навички за фільтром не знайдені.</p>}
        </div>
      </div>

      <div className="skills__detail">
        {activeSkill && detail ? <>
          <div className="panel skills__detail-header">
            <div>
              <h2>{activeSkill.name} <code>${activeSkill.slug}</code></h2>
              <p>{activeSkill.description}</p>
            </div>
            <div className="toolbar">
              <button
                type="button"
                className={activeSkill.enabled ? 'button' : 'button button--primary'}
                onClick={() => void handleSettings({ enabled: !activeSkill.enabled })}
              >
                {activeSkill.enabled ? 'Вимкнути' : 'Увімкнути'}
              </button>
              {activeSkill.trust === 'untrusted' && <button
                type="button"
                className="button button--primary"
                onClick={() => void handleSettings({ trust: 'verified' })}
              >
                <ShieldCheck size={14} />Підтвердити довіру
              </button>}
              <button type="button" className="button" onClick={() => void run(() => api.skillExportZip(activeSkill.id))}>
                <Download size={14} />Експорт ZIP
              </button>
              <button
                type="button"
                className="button"
                onClick={() => void run(async () => { await api.skillDelete(activeSkill.id); await onStateChange(); })}
              >
                <Trash2 size={14} />Видалити
              </button>
            </div>
          </div>

          <div className="skills__tabs" role="tablist">
            <button type="button" className={tab === 'overview' ? 'skills__tab skills__tab--active' : 'skills__tab'} onClick={() => setTab('overview')}>Огляд</button>
            <button type="button" className={tab === 'editor' ? 'skills__tab skills__tab--active' : 'skills__tab'} onClick={() => setTab('editor')}>Редактор SKILL.md</button>
            <button type="button" className={tab === 'resources' ? 'skills__tab skills__tab--active' : 'skills__tab'} onClick={() => setTab('resources')}>Ресурси ({activeSkill.resources.length})</button>
            <button type="button" className={tab === 'settings' ? 'skills__tab skills__tab--active' : 'skills__tab'} onClick={() => setTab('settings')}>Область і простори</button>
            <button type="button" className={tab === 'history' ? 'skills__tab skills__tab--active' : 'skills__tab'} onClick={() => setTab('history')}>Версії ({revisions.length})</button>
            <button type="button" className={tab === 'analytics' ? 'skills__tab skills__tab--active' : 'skills__tab'} onClick={() => setTab('analytics')}>Аналітика</button>
          </div>

          {tab === 'overview' && <div className="panel skills__panel">
            <div className="skills__compat">
              <div className="skills__compat-title">
                {activeSkill.compatibility.status === 'compatible' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                <strong>Перевірка сумісності та безпеки: {compatLabels[activeSkill.compatibility.status]}</strong>
              </div>
              <div className="skills__meta-row"><span>Походження:</span><b>{activeSkill.origin}</b><span>Довіра:</span><b>{trustLabels[activeSkill.trust]}</b><span>Версія:</span><b>v{activeSkill.version}</b></div>
              {activeSkill.compatibility.requiredTools.length > 0 && <p><b>Виявлені інструменти:</b> {activeSkill.compatibility.requiredTools.join(', ')}</p>}
              {activeSkill.compatibility.unsupportedTools.length > 0 && <p className="skills__warnings"><b>Недоступні / обмежені інструменти:</b> {activeSkill.compatibility.unsupportedTools.join(', ')}</p>}
              {activeSkill.compatibility.agentQuirks.length > 0 && <ul>{activeSkill.compatibility.agentQuirks.map((q, i) => <li key={i}>{q}</li>)}</ul>}
              {activeSkill.compatibility.securityFlags.length > 0 && <div className="skills__danger"><b>Попередження безпеки:</b><ul>{activeSkill.compatibility.securityFlags.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
            </div>
            <h3>Інструкція (SKILL.md)</h3>
            <pre className="skills__preview">{detail.body}</pre>
          </div>}

          {tab === 'editor' && <div className="panel skills__panel">
            <textarea aria-label="Вміст SKILL.md" rows={18} className="skills__textarea" value={editorMarkdown} onChange={e => setEditorMarkdown(e.target.value)} />
            <div className="toolbar">
              <button type="button" className="button button--primary" onClick={() => void handleSaveMarkdown()}>Зберегти SKILL.md</button>
              <button type="button" className="button" onClick={() => setEditorMarkdown(detail.markdown)}>Скинути зміни</button>
            </div>
          </div>}

          {tab === 'resources' && <div className="panel skills__panel">
            {activeSkill.resources.length === 0 ? <p className="muted">У цій навичці немає додаткових файлів (references / scripts / assets).</p> : <>
              <div className="skills__resources">
                {activeSkill.resources.map(res => <button
                  type="button"
                  key={res.path}
                  className={res.path === resourcePath ? 'skills__res-btn skills__res-btn--active' : 'skills__res-btn'}
                  onClick={() => void run(async () => {
                    const txt = await api.skillResource({ skillId: activeSkill.id, path: res.path });
                    setResourcePath(res.path);
                    setResourceText(txt);
                  })}
                >
                  <FileText size={14} />{res.path} <small>({res.kind}, {res.size} Б)</small>
                </button>)}
              </div>
              {resourcePath && <pre className="skills__preview">{resourceText}</pre>}
            </>}
          </div>}

          {tab === 'settings' && <div className="panel skills__panel">
            <label className="field">Режим активації
              <select value={activeSkill.mode} onChange={e => void handleSettings({ mode: e.target.value as SkillActivationMode })}>
                <option value="auto">Автоматичний підбір за релевантністю</option>
                <option value="mandatory">Обов’язкова (завжди активна у своїй області)</option>
                <option value="disabled">Вимкнена</option>
              </select>
            </label>
            <label className="field">Область застосування
              <select value={activeSkill.scope} onChange={e => void handleSettings({ scope: e.target.value as SkillScope })}>
                <option value="global">Глобальна (усі простори й чати)</option>
                <option value="workspace">Лише вибрані робочі простори</option>
                <option value="chat">Прив’язка в чатах ($skill або закріплення)</option>
                <option value="task">Лише для релевантних етапів завдань</option>
              </select>
            </label>
            {activeSkill.scope === 'workspace' && <div className="skills__workspaces">
              <strong>Прив’язані робочі простори:</strong>
              {workspaces.map(ws => <label key={ws.id} className="switch">
                <input
                  type="checkbox"
                  checked={activeSkill.workspaceIds.includes(ws.id)}
                  onChange={e => {
                    const nextIds = e.target.checked
                      ? [...new Set([...activeSkill.workspaceIds, ws.id])]
                      : activeSkill.workspaceIds.filter(id => id !== ws.id);
                    void handleSettings({ workspaceIds: nextIds });
                  }}
                />
                <span>{ws.name}</span>
              </label>)}
              {!workspaces.length && <span className="muted">Спочатку додайте хоча б один робочий простір.</span>}
            </div>}
          </div>}

          {tab === 'history' && <div className="panel skills__panel">
            {revisions.map(rev => <div className="skills__revision" key={rev.id}>
              <div><strong>v{rev.version}</strong> — {rev.reason} <small className="muted">{date(Date.parse(rev.createdAt))}</small></div>
              <button type="button" className="button" onClick={() => void run(async () => {
                const restored = await api.skillRestore({ skillId: activeSkill.id, revisionId: rev.id });
                setDetail(restored);
                setEditorMarkdown(restored.markdown);
                setRevisions(await api.skillRevisions(activeSkill.id));
                await onStateChange();
              })}>
                <History size={14} />Відновити
              </button>
            </div>)}
          </div>}

          {tab === 'analytics' && <div className="panel skills__panel">
            <div className="plan__metrics">
              <div className="plan__metric"><small>Усього активацій</small><strong>{activeSkill.usage.activations}</strong></div>
              <div className="plan__metric"><small>Вручну ($skill / чат)</small><strong>{activeSkill.usage.manualActivations}</strong></div>
              <div className="plan__metric"><small>Автоматично</small><strong>{activeSkill.usage.autoActivations}</strong></div>
              <div className="plan__metric"><small>Успішних запусків</small><strong>{activeSkill.usage.completedRuns}</strong></div>
              <div className="plan__metric"><small>Помилкових запусків</small><strong>{activeSkill.usage.failedRuns}</strong></div>
              <div className="plan__metric"><small>Завантажено токенів</small><strong>{activeSkill.usage.totalTokensLoaded}</strong></div>
            </div>
            <p className="muted">Останнє використання: {activeSkill.usage.lastUsedAt ? date(Date.parse(activeSkill.usage.lastUsedAt)) : 'ще не використовувалась'}</p>
          </div>}
        </> : <div className="panel"><Archive size={20} /><p>Оберіть навичку ліворуч для перегляду, редагування та налаштування.</p></div>}
      </div>
    </div>
  </section>;
}
