import { lazy, Suspense, useEffect, useState } from 'react';
import { ChevronRight, File, Folder, Search, ShieldCheck, ShieldOff, Square, TerminalSquare } from 'lucide-react';
import { fullWorkspacePermissions, modes, permissionsForMode } from '../contracts';
import type { Entry, LegacyWorkspaceClassification, ManagedProcess, Revision, TerminalAction, Workspace, WorkspacePermissions } from '../contracts';
import { access, api, date, permissionLabels } from './controls';
import type { Run } from './controls';

const Editor = lazy(() => import('./Editor'));

export type FileTarget = Entry & { revisionId?: string; diff?: boolean };

export function Tree({ items, open, select, statuses, expanded }: {
  items: Entry[]; open: (entry: Entry) => void; select?: (entry: Entry) => void;
  statuses?: Map<string, {activity?:string; git?:string}>; expanded?: ReadonlySet<string>;
}) {
  return <div className="tree">{items.map(entry => {
    const status = statuses?.get(entry.path);
    const isExpanded = expanded && entry.directory ? expanded.has(entry.path) : undefined;
    const indent = expanded ? Math.min(5,entry.path.split('/').length - 1) * 12 : 0;
    const description = [status?.git ? `Статус Git: ${status.git}` : undefined, status?.activity].filter(Boolean).join('. ');
    return <button type="button" key={entry.path} className="tree__row" aria-label={entry.name} aria-description={description || undefined} aria-expanded={isExpanded} style={indent ? {marginInlineStart:indent} : undefined}
      onClick={() => open(entry)} onContextMenu={select ? event => {event.preventDefault(); select(entry);} : undefined}>
      {entry.directory ? <Folder size={15} /> : <File size={15} />}<span>{entry.name}</span>{status?.git && <small aria-hidden="true">{status.git}</small>}
      {status?.activity && <small aria-hidden="true">{status.activity}</small>}{entry.directory && <ChevronRight size={13} className={isExpanded ? 'tree__chevron--expanded' : undefined} />}
    </button>;
  })}</div>;
}

export function WorkspaceView({
  items,
  space,
  processes,
  choose,
  pick,
  run,
  theme,
  chat,
  onMode,
  onPermissions,
  target,
  tree,
  onTree,
}: {
  items: Workspace[];
  space?: Workspace;
  processes: ManagedProcess[];
  choose: (space: Workspace) => void;
  pick: (folder: boolean) => void;
  run: Run;
  theme: string;
  chat: () => void;
  onMode: (mode: Workspace['mode']) => void;
  onPermissions: (mode: Workspace['mode'], permissions: WorkspacePermissions, background: boolean) => void;
  target?: FileTarget;
  tree: Entry[];
  onTree: (tree: Entry[]) => void;
}) {
  const [folder, setFolder] = useState('');
  const [path, setPath] = useState<string>();
  const [file, setFile] = useState('');
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [versions, setVersions] = useState<Revision[]>([]);
  const [deleted, setDeleted] = useState<Revision[]>([]);
  const [revision, setRevision] = useState<Revision>();
  const [command, setCommand] = useState<TerminalAction>('git-status');
  const [output, setOutput] = useState('');
  const [activeLogId, setActiveLogId] = useState<string>();
  const [legacyAudit, setLegacyAudit] = useState<LegacyWorkspaceClassification[]>();
  const [selectedLegacy, setSelectedLegacy] = useState<string[]>([]);
  const [selectedExplicitFiles, setSelectedExplicitFiles] = useState<string[]>([]);

  const effective = space ? (space.permissions ?? permissionsForMode(space.mode, Boolean(space.directory))) : undefined;
  const allowRead = Boolean(effective?.read);
  const allowWrite = Boolean(effective?.edit || effective?.create);
  const availableModes = space?.directory ? modes : modes.filter(mode => mode !== 'full');
  const spaceProcesses = space ? processes.filter(item => item.workspaceId === space.id) : [];

  function load() {
    if (!space || !allowRead) { onTree([]); setDeleted([]); return; }
    void run(async () => {
      onTree(await api.tree({ id: space.id, path: folder }));
      setDeleted(space.directory ? await api.deletedFiles(space.id) : []);
    });
  }
  useEffect(load, [space?.id, space?.mode, allowRead, folder]);

  function open(entry: Entry, preferredRevisionId?: string) {
    if (!space) return;
    if (entry.directory) { setFolder(entry.path); setPath(undefined); return; }
    void run(async () => {
      const input = { id: space.id, path: entry.path };
      const [content, revs] = await Promise.all([api.file(input), api.revisions(input)]);
      setFile(content);
      setPath(entry.path);
      setVersions(revs);
      setRevision(preferredRevisionId ? revs.find(item => item.id === preferredRevisionId) : undefined);
    });
  }
  useEffect(() => { if (target) open(target, target.diff ? target.revisionId : undefined); }, [target]);

  const isTrustedPreset = Boolean(
    space?.directory
    && effective?.read && effective.search && effective.create && effective.edit
    && effective.mkdir && effective.move && effective.delete
    && effective.terminal && effective.git && effective.install && effective.devServer && effective.testBuild,
  );

  return <>
    <div className="toolbar"><button className="button button--primary" onClick={() => pick(true)}><Folder size={16} />Додати папку</button><button className="button" onClick={() => pick(false)}><File size={16} />Додати файли</button>{api.legacyWorkspaceAudit && <button type="button" className="button" onClick={() => void run(async () => { const rows = await api.legacyWorkspaceAudit!(); setLegacyAudit(rows); setSelectedLegacy(rows.filter(r => r.kind === 'attachment_artifact').map(r => r.workspaceId)); setSelectedExplicitFiles([]); })}>Перевірити застарілі вкладення</button>}</div>
    {legacyAudit && (() => {
      const legacyCandidates = legacyAudit.filter(r => r.kind === 'attachment_artifact' || r.kind === 'ambiguous');
      return (
      <div className="card workspace__legacy">
        <div className="card__heading">
          <strong>Аудит застарілих записів просторів</strong>
          <small>Файли на диску не видаляються — приховується лише помилкова категорія «Робочий простір» або підтверджується окремий файловий ресурс.</small>
        </div>
        {legacyCandidates.length === 0 ? (
          <p className="muted">Застарілих вкладень або неоднозначних файлових записів, записаних як робочі простори, не виявлено.</p>
        ) : <>
          <div className="project-view__list">
            {legacyCandidates.map(row => (
              <div className="workspace__legacy-item" key={row.workspaceId}>
                <label className="card--row">
                  <input
                    type="checkbox"
                    checked={selectedLegacy.includes(row.workspaceId)}
                    onChange={event => {
                      const checked = event.target.checked;
                      setSelectedLegacy(prev => checked ? [...prev, row.workspaceId] : prev.filter(id => id !== row.workspaceId));
                      if (checked) setSelectedExplicitFiles(prev => prev.filter(id => id !== row.workspaceId));
                    }}
                  />
                  <span>
                    <strong>{row.name}</strong> ({row.kind === 'ambiguous' ? 'потрібне ручне підтвердження' : 'вкладення'}) · {row.root}
                    {row.reason ? ` — ${row.reason}` : ''}
                    {row.referencedByActivePlan ? ' (активний план — спочатку завершіть або призупиніть)' : ''}
                  </span>
                </label>
                {row.kind === 'ambiguous' && (
                  <label className="card--row">
                    <input
                      type="checkbox"
                      checked={selectedExplicitFiles.includes(row.workspaceId)}
                      onChange={event => {
                        const checked = event.target.checked;
                        setSelectedExplicitFiles(prev => checked ? [...prev, row.workspaceId] : prev.filter(id => id !== row.workspaceId));
                        if (checked) setSelectedLegacy(prev => prev.filter(id => id !== row.workspaceId));
                      }}
                    />
                    <span>Підтвердити як явний файловий ресурс (не пропонувати як папку проєкту)</span>
                  </label>
                )}
              </div>
            ))}
          </div>
          {api.migrateLegacyWorkspaces && (
            <div className="toolbar">
              <button
                type="button"
                className="button button--primary"
                disabled={selectedLegacy.length === 0 && selectedExplicitFiles.length === 0}
                onClick={() => void run(async () => {
                  await api.migrateLegacyWorkspaces!({
                    hideAttachmentWorkspaceIds: selectedLegacy,
                    confirmExplicitFileIds: selectedExplicitFiles,
                  });
                  setLegacyAudit(undefined);
                })}
              >
                Застосувати рішення ({selectedLegacy.length + selectedExplicitFiles.length})
              </button>
              <button type="button" className="button" onClick={() => setLegacyAudit(undefined)}>Закрити</button>
            </div>
          )}
        </>}
      </div>
      );
    })()}
    <div className="toolbar">{items.map(item => <button className={space?.id === item.id ? 'button button--primary' : 'button'} key={item.id} onClick={() => { choose(item); setFolder(''); setPath(undefined); setOutput(''); }}>{item.name}</button>)}</div>
    {space && effective && <div className="card">
      <div className="card__heading"><strong>{space.name}</strong><small>{space.root}</small></div>
      <div className="toolbar">
        <label className="field">Режим доступу<select value={space.mode} onChange={event => onMode(event.target.value as Workspace['mode'])}>{availableModes.map(mode => <option value={mode} key={mode}>{access[mode]}</option>)}</select></label>
        <button className="button" onClick={chat}>Чат у просторі</button>
        {space.directory === 1 && <button
          type="button"
          className={isTrustedPreset ? 'button button--primary' : 'button'}
          onClick={() => onPermissions('full', fullWorkspacePermissions(true), Boolean(space.background))}
        ><ShieldCheck size={16} />Повний доступ до робочого простору</button>}
        <button
          type="button"
          className="button"
          onClick={() => onPermissions('chat', permissionsForMode('chat', Boolean(space.directory)), false)}
        ><ShieldOff size={16} />Відкликати дозволи</button>
      </div>

      {isTrustedPreset && <p className="workspace__notice">Увімкнено «Повний доступ до робочого простору»: агент може читати, створювати, редагувати, переміщувати й видаляти файли, працювати з Git, встановлювати залежності та запускати збірки/тести/dev-сервери в межах папки без повторного підтвердження кожної операції. При виконанні команд і npm-скриптів код запускається як довірене виконання з правами поточного користувача Windows (без апаратної або ОС-ізоляції). Небезпечні дії (git push, масове видалення понад 10 файлів, публікація) усе одно потребують окремого підтвердження.</p>}
      {space.mode === 'full' && !isTrustedPreset && <p className="workspace__notice">Агент може самостійно читати, створювати, редагувати, переміщувати й видаляти файли та папки всередині цього каталогу без окремих підтверджень. Версії текстових файлів зберігаються в історії.</p>}

      <details className="permissions-panel" open={Boolean(space.permissions)}>
        <summary>Детальні дозволи робочого простору</summary>
        <div className="permissions-grid">
          {permissionLabels.map(([key, label, dirOnly]) => {
            if (dirOnly && !space.directory) return null;
            return <label className="card--row" key={key}>
              <input
                type="checkbox"
                checked={Boolean(effective[key])}
                onChange={event => {
                  const nextPerms: WorkspacePermissions = { ...effective, [key]: event.target.checked };
                  const nextMode: Workspace['mode'] = nextPerms.delete || nextPerms.move
                    ? (space.directory ? 'full' : 'write')
                    : (nextPerms.terminal || nextPerms.git || nextPerms.testBuild || nextPerms.install || nextPerms.devServer)
                      ? 'execute'
                      : (nextPerms.create || nextPerms.edit)
                        ? 'write'
                        : nextPerms.read
                          ? 'read'
                          : 'chat';
                  onPermissions(nextMode, nextPerms, Boolean(space.background));
                }}
              />
              <span>{label}</span>
            </label>;
          })}
        </div>
      </details>

      {allowRead && <>
        <label className="card--row"><input type="checkbox" checked={Boolean(space.background)} onChange={event => {
          const background = event.target.checked;
          void run(() => api.workspace({ id: space.id, mode: space.mode, background, permissions: space.permissions }));
        }} />{space.mode === 'full' ? 'Дозволити фонову роботу в усій папці (читання, редагування, створення, видалення)' : 'Дозволити фонове читання погоджених файлів'}</label>
        <form className="toolbar" onSubmit={event => { event.preventDefault(); void run(async () => onTree(await api.search({ id: space.id, query }))); }}><input aria-label="Пошук у просторі" placeholder="Назва або вміст" value={query} onChange={event => setQuery(event.target.value)} /><button className="button"><Search size={16} />Знайти</button><button type="button" className="button" onClick={() => folder ? setFolder(folder.split('/').slice(0, -1).join('/')) : load()}>{folder ? 'На рівень вище' : 'Оновити дерево'}</button></form>
        <Tree items={tree} open={open} />
        {allowWrite && space.directory === 1 && <div className="toolbar"><input aria-label="Шлях нового файлу або папки" placeholder="Шлях від кореня" value={draft} onChange={event => setDraft(event.target.value)} /><button className="button" disabled={!draft.trim()} onClick={() => { setPath(draft); setFile(''); setVersions([]); setRevision(undefined); }}>Новий файл</button><button className="button" disabled={!draft.trim()} onClick={() => void run(async () => { await api.mkdir({ id: space.id, path: draft }); load(); })}>Нова папка</button></div>}
      </>}
    </div>}

    {space && spaceProcesses.length > 0 && <div className="card">
      <div className="card__heading"><strong>Запущені процеси та сервери ({spaceProcesses.length})</strong></div>
      <div className="process-list">
        {spaceProcesses.map(proc => <div className="process-list__item" key={proc.id}>
          <div className="process-list__row">
            <strong>{proc.executable} {proc.args.join(' ')}</strong>
            <span className="muted">{proc.status === 'running' ? 'Працює' : proc.status === 'stopped' ? 'Зупинено' : 'Помилка'}{proc.port ? ' · Порт ' + proc.port : ''}{proc.url ? ' · ' + proc.url : ''}</span>
            <div className="toolbar">
              <button type="button" className="button" onClick={() => setActiveLogId(activeLogId === proc.id ? undefined : proc.id)}>{activeLogId === proc.id ? 'Сховати логи' : 'Логи'}</button>
              {proc.status === 'running' && <button type="button" className="button" onClick={() => void run(() => api.stopProcess(proc.id))}><Square size={14} />Зупинити</button>}
            </div>
          </div>
          {activeLogId === proc.id && <pre className="process-list__logs">{proc.logs || 'Логів поки немає.'}</pre>}
        </div>)}
      </div>
    </div>}

    {space && allowWrite && deleted.length > 0 && <details className="card">
      <summary>Видалені файли, які можна відновити ({deleted.length})</summary>
      {deleted.map(item => <div className="workspace__deleted-item" key={item.id}><span>{item.path.slice(space.id.length + 1)}</span><small>{date(item.created)}</small><button type="button" className="button" onClick={() => void run(async () => { await api.restore({ id: space.id, revision: item.id }); load(); })}>Відновити</button></div>)}
    </details>}

    {space && allowRead && path !== undefined && <div className="editor card" key={path}>
      <div className="card__heading"><strong>{path || space.name}</strong><div className="toolbar">
        {allowWrite && !revision && <button className="button button--primary" onClick={() => void run(async () => { const item = await api.save({ id: space.id, path, text: file }); setVersions(previous => [item, ...previous]); load(); })}>Зберегти</button>}
        <select aria-label="Історія версій" value={revision?.id ?? ''} onChange={event => setRevision(versions.find(item => item.id === event.target.value))}><option value="">Поточний файл</option>{versions.map(item => <option key={item.id} value={item.id}>{date(item.created)}</option>)}</select>
        {allowWrite && revision && <button className="button" onClick={() => void run(async () => { await api.restore({ id: space.id, revision: revision.id }); setPath(undefined); setRevision(undefined); load(); })}>Відновити</button>}
      </div></div>
      <Suspense fallback={<p>Відкриваю редактор…</p>}><Editor text={revision ? revision.after ?? '' : file} original={revision ? revision.before ?? '' : undefined} filename={path || space.name} theme={theme} readOnly={!allowWrite} onChange={setFile} /></Suspense>
    </div>}

    {space && (space.mode === 'execute' || effective?.terminal || effective?.git || effective?.testBuild) && <div className="card"><div className="card__heading"><strong><TerminalSquare size={16} /> Термінал</strong></div><div className="toolbar"><select aria-label="Термінальна команда" value={command} onChange={event => setCommand(event.target.value as TerminalAction)}>{(['git-status', 'git-diff', 'git-log', 'npm-build', 'npm-test', 'npm-dev', 'node-check'] as const).map(item => <option key={item}>{item}</option>)}</select><button className="button" onClick={() => void run(async () => setOutput(await api.terminal({ id: space.id, action: command, path })))}>Виконати</button></div>{output && <pre>{output}</pre>}</div>}
  </>;
}
