import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { AgentRun, ChatFileLocation, EditorFile, Entry, FileReview, GitFileChange } from '../contracts';
import { api } from './controls';
import { Tree } from './WorkspaceView';

const Editor = lazy(() => import('./Editor'));
type Position = {lineNumber:number; column:number; scrollTop:number};
export interface FileBuffer {
  path: string;
  file: EditorFile;
  draft?: string;
  conflict?: boolean;
  changed?: boolean;
  inaccessible?: boolean;
  position?: Position;
}
export interface OpenWorkspaceFiles {tabs: FileBuffer[]; selected?: string}
export type WorkspaceFileMode = 'files' | 'editor' | 'changes' | 'activity' | 'resources';
export interface WorkspaceFileTarget {path: string; run?: string; revision?: string}

export function WorkspaceFiles({location, mode, shown, setMode, buffers, theme, persistent, target, tree, refreshTree, runs, terminal, insert}: {
  location: Omit<ChatFileLocation, 'path'>;
  mode: WorkspaceFileMode;
  shown: boolean;
  setMode: (mode: WorkspaceFileMode) => void;
  buffers: OpenWorkspaceFiles;
  theme: string;
  persistent: boolean;
  target?: WorkspaceFileTarget;
  tree: Entry[];
  refreshTree: () => void;
  runs: AgentRun[];
  terminal: (path: string) => void;
  insert: (text: string) => void;
}) {
  const [, render] = useState(0);
  const [folder, setFolder] = useState('');
  const [entries, setEntries] = useState<Record<string, Entry[]>>({});
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<{query:string; rows:Entry[]}>();
  const [selection, setSelection] = useState<Entry>();
  const [filePrompt, setFilePrompt] = useState<{action:'create' | 'mkdir' | 'move'; text:string}>();
  const [copyPath, setCopyPath] = useState<string>();
  const [review, setReview] = useState<FileReview>();
  const [changes, setChanges] = useState<GitFileChange[] | null>();
  const [changeSource, setChangeSource] = useState<'agent' | 'git'>('agent');
  const [sideBySide, setSideBySide] = useState(false);
  const [error, setError] = useState('');
  const [autoSave, setAutoSave] = useState(true);
  const [follow, setFollow] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const writing = useRef(new Set<FileBuffer>());
  const saveAgain = useRef(new Set<FileBuffer>());
  const inspecting = useRef(new Set<FileBuffer>());
  const request = useRef(0);
  const live = useRef(false);
  const processed = useRef<WorkspaceFileTarget | undefined>(undefined);
  const key = `continuum-files:${location.profile}:${location.chat}:${location.id}`;
  const active = buffers.tabs.find(item => item.path === buffers.selected);
  const dirtied = active?.draft !== undefined;

  function report(failure: unknown) {
    if (live.current) setError(failure instanceof Error ? failure.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '') : String(failure));
  }

  function update() {
    if (live.current) render(value => value + 1);
  }

  function persist() {
    if (persistent) localStorage.setItem(key, JSON.stringify({tabs:buffers.tabs.map(({path, position}) => ({path, position})), selected:buffers.selected, folder, expanded, autoSave}));
  }

  async function open(path: string) {
    if (buffers.tabs.some(item => item.path === path)) {
      buffers.selected = path;
      setMode('editor');
      update();
      persist();
      return;
    }
    if (buffers.tabs.length >= 16) { setError('Закрийте одну з 16 відкритих вкладок.'); return; }
    const index = ++request.current;
    setError('');
    try {
      const file = await api.chatFile({...location, path});
      if (!live.current || request.current !== index) return;
      buffers.tabs.push({path,file});
      buffers.selected = path;
      setMode('editor');
      update();
      persist();
    } catch (failure) { if (request.current === index) report(failure); }
  }

  async function loadReview(work: Promise<FileReview>) {
    const index = ++request.current;
    setError('');
    setReview(undefined);
    setMode('changes');
    try {
      const result = await work;
      if (live.current && request.current === index) setReview(result);
    } catch (failure) { if (request.current === index) report(failure); }
  }

  async function save(buffer: FileBuffer) {
    const {file, draft, path} = buffer;
    if (file.kind !== 'text' || file.readOnly || draft === undefined || buffer.conflict || buffer.inaccessible) return;
    if (writing.current.has(buffer)) { saveAgain.current.add(buffer); return; }
    writing.current.add(buffer);
    update();
    try {
      const result = await api.saveChatFile({...location, path, text:draft, expectedHash:file.hash});
      if (result.status === 'conflict') buffer.conflict = true;
      else {
        buffer.file = {...file, hash:result.hash, text:draft};
        if (buffer.draft === draft) {
          buffer.draft = undefined;
          void api.trackChatFileDraft({...location, path, dirty:false}).catch(report);
        }
        buffer.changed = false;
      }
    } catch (failure) { report(failure); }
    finally {
      writing.current.delete(buffer);
      update();
      if (saveAgain.current.delete(buffer) && buffer.draft !== draft) void save(buffer);
    }
  }

  async function check(buffer: FileBuffer, discard = false) {
    if (writing.current.has(buffer) || inspecting.current.has(buffer)) return;
    inspecting.current.add(buffer);
    const previous = buffer.file;
    try {
      const disk = await api.chatFile({...location, path:buffer.path});
      if (!live.current || writing.current.has(buffer) || buffer.file !== previous) return;
      buffer.inaccessible = false;
      if (previous.kind === 'text' && (disk.kind !== 'text' || disk.hash !== previous.hash)) {
        if (buffer.draft !== undefined && !discard) buffer.conflict = true;
        else { buffer.file = disk; buffer.changed = true; buffer.conflict = false; }
      } else if (disk.kind === 'text' && previous.kind === 'text') {
        if (disk.readOnly !== previous.readOnly || disk.manualEdit !== previous.manualEdit) buffer.file = disk;
      } else if (disk.kind !== 'text' && previous.kind !== 'text' && JSON.stringify(disk) !== JSON.stringify(previous)) buffer.file = disk;
      if (discard) {
        buffer.draft = undefined;
        buffer.conflict = false;
        void api.trackChatFileDraft({...location, path:buffer.path, dirty:false}).catch(report);
      }
    } catch {
      if (live.current && !writing.current.has(buffer) && buffer.file === previous) buffer.inaccessible = true;
    } finally { inspecting.current.delete(buffer); }
    update();
  }

  async function inspectConflict(buffer: FileBuffer, replace: boolean) {
    if (buffer.draft === undefined) return;
    try {
      const disk = await api.chatFile({...location, path:buffer.path});
      if (!live.current || disk.kind !== 'text' || buffer.draft === undefined) return;
      if (replace) {
        if (disk.readOnly || !window.confirm('Записати ваші правки замість поточної версії на диску?')) return;
        buffer.file = disk;
        buffer.conflict = false;
        await save(buffer);
      } else {
        setChangeSource('agent');
        setMode('changes');
        setReview({path:buffer.path,before:disk.text,after:buffer.draft, added:0,removed:0});
      }
    } catch (failure) { report(failure); }
  }

  useEffect(() => {
    live.current = true;
    let cancelled = false;
    if (persistent) {
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as {tabs?: Array<{path:string;position?:Position}>; selected?:string; folder?:string; expanded?:string[]; autoSave?:boolean} | null;
        if (typeof saved?.folder === 'string') setFolder(saved.folder);
        if (Array.isArray(saved?.expanded)) setExpanded(saved.expanded.filter(item => typeof item === 'string').slice(0, 100));
        if (typeof saved?.autoSave === 'boolean') setAutoSave(saved.autoSave);
        if (!buffers.tabs.length && Array.isArray(saved?.tabs)) {
          void Promise.allSettled(saved.tabs.slice(0, 16).filter(item => item && typeof item.path === 'string').map(async ({path,position}) => ({path,position,file:await api.chatFile({...location, path})})))
            .then(results => {
              if (cancelled || buffers.tabs.length) return;
              const rows = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
              buffers.tabs = rows;
              buffers.selected = rows.some(item => item.path === saved.selected) ? saved.selected : rows[0]?.path;
              update();
            }).catch(report);
        }
      } catch { }
    }
    return () => { cancelled = true; live.current = false; request.current += 1; };
  }, [key]);

  useEffect(() => {
    if (!target || processed.current === target) return;
    processed.current = target;
    if (target.revision && target.run) void loadReview(api.agentFileReview({...location, path:target.path, run:target.run, revision:target.revision}));
    else void open(target.path);
  }, [target]);

  useEffect(() => {
    if (!shown || !buffers.tabs.length) return;
    const refresh = () => { if (document.visibilityState === 'visible') for (const tab of buffers.tabs) void check(tab); };
    refresh();
    const timer = setInterval(refresh, 1800);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [key, shown, buffers.tabs.length]);

  useEffect(() => {
    if (!shown || mode !== 'files') return;
    let current = true;
    const watched = expanded.slice(-12);
    void Promise.allSettled(watched.map(path => api.chatTree({...location,path}))).then(results => {
      if (current) setEntries(Object.fromEntries(results.flatMap((result,index) => result.status === 'fulfilled' ? [[watched[index],result.value.slice(0,120)]] : [])));
    });
    return () => { current = false; };
  }, [key, expanded, shown, mode, tree]);

  useEffect(() => {
    if (!shown || mode !== 'files') return;
    let disposed = false;
    let last: number | null | undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const version = await api.chatWatch({...location, path:folder});
        if (disposed) return;
        if (version !== null && last !== undefined && last !== version) refreshTree();
        last = version;
      } catch { }
      if (!disposed) timer = setTimeout(() => void poll(), 1300);
    }
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [key, folder, shown, mode]);

  useEffect(() => {
    if (!shown || mode !== 'files') return;
    let disposed = false;
    void api.gitChanges({...location, path:''}).then(result => { if (!disposed) setChanges(result); }).catch(() => undefined);
    return () => { disposed = true; };
  }, [key, shown, mode, tree]);

  useEffect(() => {
    if (!shown || mode !== 'files' || query.trim().length < 2) return;
    let current = true;
    const timer = setTimeout(() => void api.chatSearch({...location, path:'', query:query.trim()}).then(rows => {
      if (current) setSearch({query, rows});
    }).catch(failure => { if (current) report(failure); }), 180);
    return () => { current = false; clearTimeout(timer); };
  }, [key, query, shown, mode, tree]);

  useEffect(() => { if (shown) persist(); }, [folder, expanded, autoSave]);

  const fileOperations = runs.flatMap(run => run.workspaceId === location.id ? run.operations.filter(op => op.target && /^(?:workspace_|image_analyze)/u.test(op.tool)).map(op => ({run:run.id, op})) : []);
  const running = fileOperations.filter(item => item.op.status === 'running');
  const following = running.at(-1)?.op;
  useEffect(() => {
    if (follow && mode === 'editor' && !dirtied && following?.target && /^(?:workspace_(?:read|apply_patch|write|create_file)|image_analyze)/u.test(following.tool) && !document.activeElement?.closest('.editor__monaco')) void open(following.target);
  }, [following?.operationId, follow, mode, dirtied]);

  function enter(entry: Entry) {
    setSelection(entry);
    if (entry.directory) {
      const open = !expanded.includes(entry.path);
      setFolder(open ? entry.path : entry.path.split('/').slice(0,-1).join('/'));
      setExpanded(previous => open ? [...previous, entry.path].slice(-12) : previous.filter(path => path !== entry.path && !path.startsWith(entry.path + '/')));
      setQuery('');
    } else void open(entry.path);
  }

  function action(value: 'create' | 'mkdir' | 'move' | 'delete' | 'path' | 'reveal', name?: string) {
    let path = selection?.path ?? folder;
    let to: string | undefined;
    if (name === undefined && (value === 'create' || value === 'mkdir' || value === 'move')) {
      setFilePrompt({action:value,text:value === 'move' ? path : ''});
      return;
    }
    if (value === 'create' || value === 'mkdir') {
      if (!name) return;
      path = folder ? `${folder}/${name}` : name;
    } else if (value === 'move') {
      to = name;
      if (!to) return;
    }
    const requestedTo = to;
    void api.chatFileAction({...location, action:value, path, to}).then(async result => {
      if (value === 'path' && result) await api.copyText(result);
      if (value === 'move' && requestedTo) {
        for (const buffer of buffers.tabs.filter(item => item.path === path || item.path.startsWith(path + '/'))) {
          if (buffer.draft !== undefined) await api.trackChatFileDraft({...location, path:buffer.path, dirty:false});
          if (buffers.selected === buffer.path) buffers.selected = requestedTo + buffer.path.slice(path.length);
          buffer.path = requestedTo + buffer.path.slice(path.length);
          if (buffer.draft !== undefined) await api.trackChatFileDraft({...location, path:buffer.path, dirty:true});
          await check(buffer);
        }
        setSelection(undefined);
        persist();
      }
      if (value === 'create') await open(path);
      refreshTree();
    }).catch(report);
  }

  const expandedSet = new Set(expanded);
  function flatten(branch: Entry[]): Entry[] {
    return branch.flatMap(entry => entry.directory && expandedSet.has(entry.path) ? [entry,...flatten(entries[entry.path] ?? [])] : [entry]);
  }
  const searchActive = query.trim().length >= 2;
  const rows = searchActive ? search?.query === query ? search.rows : [] : flatten(tree);
  const statuses = new Map<string, {activity?:string; git?:string}>();
  for (const {path,status,source} of changes ?? []) statuses.set(path,{git:source === 'untracked' ? 'U' : status});
  for (const {op} of running) if (op.target) statuses.set(op.target,{...statuses.get(op.target),activity:op.label});
  const agentChanges = runs.flatMap(run => run.workspaceId === location.id ? run.operations.flatMap(op => op.status === 'completed' && op.change?.revisionId && op.tool !== 'workspace_restore_revision' ? [{run:run.id, op, change:op.change}] : []) : []);
  return <div className="workspace-files" hidden={!shown}>
    {error && mode !== 'resources' && <p className="alert" role="alert">{error} <button className="button" type="button" onClick={() => setError('')}>Закрити</button></p>}
    {mode === 'files' && <>
      <input type="search" aria-label="Пошук файлів" placeholder="Пошук файлів" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="workspace-files__actions">
        {folder && <button className="button" type="button" onClick={() => {setFolder(folder.split('/').slice(0,-1).join('/')); setSelection(undefined);}}>На рівень вище</button>}
        <button className="button" type="button" onClick={() => action('create')}>Створити файл</button>
        <button className="button" type="button" onClick={() => action('mkdir')}>Створити папку</button>
        <button className="button" type="button" onClick={() => terminal(folder)}>Термінал у папці</button>
      </div>
      {filePrompt && <form className="workspace-files__actions" onSubmit={event => {event.preventDefault(); action(filePrompt.action,filePrompt.text.trim()); setFilePrompt(undefined);}}>
        <input aria-label={filePrompt.action === 'move' ? 'Новий відносний шлях' : filePrompt.action === 'mkdir' ? 'Назва папки' : 'Назва файлу'} value={filePrompt.text} onChange={event => setFilePrompt({...filePrompt,text:event.target.value})} />
        <button className="button" type="submit" disabled={!filePrompt.text.trim()}>Підтвердити</button><button className="button" type="button" onClick={() => setFilePrompt(undefined)}>Скасувати</button>
      </form>}
      {folder && <small>{folder}</small>}
      <Tree items={rows} open={enter} select={setSelection} statuses={statuses} expanded={searchActive ? undefined : expandedSet} />
      {selection && <div className="workspace-files__actions" aria-label={`Дії для ${selection.name}`}>
        <button className="button" type="button" onClick={() => action('move')}>Перейменувати</button>
        <button className="button" type="button" onClick={() => action('delete')}>Видалити</button>
        <button className="button" type="button" onClick={() => void api.copyText(selection.path).catch(report)}>Відносний шлях</button>
        <button className="button" type="button" onClick={() => action('path')}>Абсолютний шлях</button>
        {api.desktop && <button className="button" type="button" onClick={() => action('reveal')}>Показати у Провіднику</button>}
        <button className="button" type="button" onClick={() => insert(selection.path)}>Додати шлях до чату</button>
      </div>}
      {running.map(({op}) => <small key={op.operationId}>{op.label} · {op.target}</small>)}
    </>}
    {mode === 'editor' && <>
      <div className="workspace-files__actions" role="tablist" aria-label="Відкриті файли">
        {buffers.tabs.map(buffer => <button className="button" type="button" key={buffer.path} role="tab" aria-selected={buffer === active} title={buffer.path} onClick={() => {buffers.selected = buffer.path; update(); persist();}}>{buffer.path.split('/').at(-1)}{buffer.draft !== undefined ? ' •' : ''}</button>)}
      </div>
      {active && <>
        <div className="workspace-files__actions">
          {active.file.kind === 'text' && <>
            <button className="button" type="button" disabled={!dirtied || active.file.readOnly || active.conflict || active.inaccessible || writing.current.has(active)} onClick={() => void save(active)}>Зберегти</button>
            <label><input type="checkbox" checked={autoSave} onChange={event => setAutoSave(event.target.checked)} /> Автозбереження при втраті фокуса</label>
            {!active.inaccessible && (active.file.manualEdit || active.file.readOnly) && <button className="button" type="button" onClick={() => {
              const allowEdit = active.file.kind === 'text' && !active.file.manualEdit;
              void api.chatFilePermission({...location, path:active.path, allowEdit}).then(() => check(active)).catch(report);
            }}>{active.file.manualEdit ? 'Відкликати ручний доступ' : 'Дозволити ручне редагування'}</button>}
          </>}
          <label><input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} /> Стежити за агентом</label>
          <button className="button" type="button" disabled={writing.current.has(active)} onClick={() => {
            if (dirtied && !window.confirm('Закрити вкладку без збереження правок?')) return;
            if (dirtied) {
              active.draft = undefined;
              void api.trackChatFileDraft({...location, path:active.path, dirty:false}).catch(report);
            }
            buffers.tabs = buffers.tabs.filter(item => item !== active);
            buffers.selected = buffers.tabs.at(-1)?.path;
            update(); persist();
          }}>Закрити файл</button>
        </div>
        {active.inaccessible && <p className="alert" role="status">Файл видалено, переміщено або доступ відкликано. Незбережені правки можна скопіювати.</p>}
        {active.conflict && <div className="alert" role="status">Файл змінився на диску. Правки залишилися у вкладці.
          <button className="button" type="button" onClick={() => void inspectConflict(active,false)}>Порівняти версії</button>
          <button className="button" type="button" onClick={() => {if (window.confirm('Відкинути правки й перечитати файл?')) void check(active,true);}}>Перечитати з диска</button>
          <button className="button" type="button" onClick={() => void inspectConflict(active,true)}>Замінити дискову версію</button>
        </div>}
        {active.changed && !active.conflict && <p className="muted" role="status">Файл оновлено з диска.</p>}
        {(active.draft !== undefined && (active.conflict || active.inaccessible)) && <>
          <button className="button" type="button" onClick={() => void api.copyText(active.draft ?? '').catch(report)}>Копіювати правки</button>
          <button className="button" type="button" onClick={() => setCopyPath('')}>Зберегти копію</button>
          {copyPath !== undefined && <form className="workspace-files__actions" onSubmit={event => {
            event.preventDefault();
            if (!copyPath.trim()) return;
            void api.chatFileAction({...location, path:copyPath.trim(), action:'create', text:active.draft}).then(() => {setCopyPath(undefined); refreshTree();}).catch(report);
          }}><input aria-label="Відносний шлях копії" value={copyPath} onChange={event => setCopyPath(event.target.value)} /><button className="button">Зберегти</button></form>}
        </>}
        {active.file.kind === 'text' && (!active.inaccessible || dirtied) && <Suspense fallback={<p>Завантаження редактора…</p>}>
          <Editor key={active.path} filename={active.path} text={active.draft ?? active.file.text} readOnly={active.file.readOnly || Boolean(active.inaccessible)} theme={theme} position={active.position}
            onPosition={value => {active.position = value; persist();}}
            onChange={text => {
              if (active.file.kind !== 'text') return;
              const wasDirty = active.draft !== undefined;
              active.draft = active.file.text === text ? undefined : text;
              const dirty = active.draft !== undefined;
              if (dirty !== wasDirty) void api.trackChatFileDraft({...location, path:active.path, dirty}).catch(report);
              update();
            }}
            onSave={() => void save(active)} onBlur={() => {if (autoSave) void save(active);}} onInsert={insert} />
        </Suspense>}
        {!active.inaccessible && active.file.kind === 'image' && <img className="workspace-files__preview" src={active.file.src} alt={active.path} />}
        {!active.inaccessible && active.file.kind === 'unsupported' && <p className="muted">{active.file.reason}</p>}
      </>}
      {!active && <p className="muted">Відкрийте файл з дерева.</p>}
    </>}
    {mode === 'activity' && <>
      <strong>Файлові операції</strong>
      {fileOperations.slice(-12).reverse().map(({op}) => <div className="workspace-files__operation" key={op.operationId}>
        <span>{op.label} · {op.target}</span>
        <small>{({pending:'Очікує',running:'Виконується',completed:'Завершено',failed:'Помилка',cancelled:'Скасовано',awaiting_approval:'Очікує дозволу'})[op.status]}{op.error ? ` · ${op.error}` : ''}</small>
      </div>)}
    </>}
    {mode === 'changes' && <>
      <div className="workspace-files__actions">
        <button className="button" type="button" aria-pressed={changeSource === 'agent'} onClick={() => {setChangeSource('agent'); setReview(undefined); request.current++;}}>Операції агента</button>
        <button className="button" type="button" aria-pressed={changeSource === 'git'} onClick={() => {
          setChangeSource('git'); setReview(undefined); setError(''); const index = ++request.current;
          void api.gitChanges({...location, path:''}).then(result => {if (live.current && index === request.current) setChanges(result);}).catch(report);
        }}>Зміни Git</button>
      </div>
      {changeSource === 'agent' && (agentChanges.length ? agentChanges.slice(-50).reverse().map(({run, op, change}) => <button className="button" type="button" key={op.operationId}
        onClick={() => void loadReview(api.agentFileReview({...location, path:change.path, run, revision:change.revisionId!}))}>{change.path} · +{change.added} −{change.removed}</button>) : <p className="muted">Немає підтверджених ревізій агента.</p>)}
      {changeSource === 'git' && (changes?.length ? changes.map(change => <button className="button" type="button" key={`${change.source}:${change.path}`}
        onClick={() => void loadReview(api.gitFileReview({...location, path:change.path, source:change.source}))}>{({staged:'В індексі',unstaged:'Робоче дерево',untracked:'Новий файл'})[change.source]} · {change.status} · {change.previousPath ? `${change.previousPath} → ` : ''}{change.path}</button>) : <p className="muted">{changes === null ? 'У цій папці немає репозиторію Git.' : changes ? 'Немає змін Git.' : 'Завантаження змін…'}</p>)}
      {review && <>
        <div className="workspace-files__actions"><strong>{review.path} · +{review.added} −{review.removed}</strong>
          <button className="button" type="button" onClick={() => setSideBySide(!sideBySide)}>{sideBySide ? 'Об’єднано' : 'Поруч'}</button>
          {review.after !== null && <button className="button" type="button" onClick={() => void open(review.path)}>Відкрити файл</button>}
        </div>
        <Suspense fallback={<p>Завантаження порівняння…</p>}><Editor filename={review.path} original={review.before ?? ''} text={review.after ?? ''} theme={theme} readOnly sideBySide={sideBySide} onChange={() => undefined} /></Suspense>
      </>}
    </>}
  </div>;
}
