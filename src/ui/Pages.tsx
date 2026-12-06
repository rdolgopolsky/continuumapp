import { taskBudgetLimits } from '../contracts';
import { useEffect, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { memoryKinds } from '../contracts';
import type { Chat, CycleReport, Memory, MemoryKind, Metrics, Settings, State, Task, TaskGrant, Workspace } from '../contracts';
import { api, date, IconButton, NumberField, Timeline } from './controls';
import type { Run } from './controls';

const actionNames: Record<CycleReport['action'], string> = {
  WAIT: 'Очікування (WAIT)',
  SEND_MESSAGE: 'Повідомлення користувачу (SEND_MESSAGE)',
  REQUEST_USER_INPUT: 'Запитання до користувача (REQUEST_USER_INPUT)',
  REFLECT: 'Рефлексія (REFLECT)',
  REVIEW_MEMORY: 'Огляд пам’яті (REVIEW_MEMORY)',
  CREATE_PROPOSAL: 'Пропозиція завдання (CREATE_PROPOSAL)',
  RESEARCH: 'Дослідження (RESEARCH)',
  CONTINUE_TASK: 'Продовження завдання (CONTINUE_TASK)',
  DEFERRED: 'Відкладено (DEFERRED)',
};

export function Inbox({chats,open}:{chats:Chat[];open:(chat:Chat)=>void}) {
  const inbox = chats
    .filter(item => item.autonomous || item.autonomousAt)
    .sort((a,b) => (b.autonomousAt ?? b.created) - (a.autonomousAt ?? a.created));
  return <div className="cards">{inbox.map(item => <button key={item.id} className="card card--button" onClick={() => open(item)}><strong>{item.title}{item.unread ? ' · Нове' + (item.unread > 1 ? ' (' + item.unread + ')' : '') : ''}</strong>{item.preview && <p className="inbox__preview">{item.preview}</p>}<span>{date(item.autonomousAt ?? item.created)} · Автономне повідомлення</span></button>)}{!inbox.length && <p className="muted">Автономних повідомлень поки немає.</p>}</div>;
}

export function Tasks({state,run,openChat}:{state:State;run:Run;openChat:(chat:Chat)=>void}) {
  const [draft,setDraft] = useState('');
  return <><form className="toolbar" onSubmit={event => {event.preventDefault();void run(async () => {await api.addTask(draft);setDraft('');});}}><input aria-label="Назва завдання" value={draft} onChange={event => setDraft(event.target.value)} placeholder="Назва завдання"/><button className="button button--primary" disabled={!draft.trim()}><Plus size={16}/>Додати</button></form><div className="cards">{state.tasks.map(item => <TaskCard item={item} chats={state.chats} workspaces={state.workspaces.filter(space => space.background && space.mode !== 'chat')} run={run} openChat={openChat} key={item.id}/>)}</div></>;
}

function TaskCard({item,chats,workspaces,run,openChat}:{item:Task;chats:Chat[];workspaces:Workspace[];run:Run;openChat:(chat:Chat)=>void}) {
  const [workspace,setWorkspace] = useState(item.grant?.workspace ?? '');
  const [action,setAction] = useState<TaskGrant['action']>(item.grant?.action ?? 'RESEARCH');
  const [scope,setScope] = useState<TaskGrant['scope']>(item.grant?.scope ?? 'files');
  const [files,setFiles] = useState(item.grant?.files.join('\n') ?? '');
  const choice = workspaces.find(space => space.id === workspace);
  const canFolder = Boolean(choice?.directory && choice.mode === 'full');
  const effectiveScope: TaskGrant['scope'] = canFolder ? scope : 'files';
  const paths = choice?.directory ? files.split('\n').map(value => value.trim()).filter(Boolean) : [''];
  const linkedChat = item.result?.chat ? chats.find(chat => chat.id === item.result?.chat) : undefined;
  const grantSummary = item.grant ? (item.grant.scope === 'folder' ? 'Погоджено: повний доступ до папки' : 'Фоновий дозвіл погоджено') : 'Дозволити фонову роботу';

  function selectWorkspace(nextId:string) {
    setWorkspace(nextId);
    const next = workspaces.find(space => space.id === nextId);
    setScope(next?.directory && next.mode === 'full' ? 'folder' : 'files');
  }

  return <article className="card">
    <label className="card--row"><input type="checkbox" checked={item.status === 'done'} onChange={event => void run(() => api.taskStatus({id:item.id,status:event.target.checked ? 'done' : 'open'}))}/><span>{item.title}</span></label>
    <details>
      <summary>{grantSummary}</summary>
      <form className="toolbar" onSubmit={event => {
        event.preventDefault();
        if (!choice) return;
        const grant: TaskGrant = effectiveScope === 'folder' ? {workspace,action,scope:'folder',files:[]} : {workspace,action,scope:'files',files:paths};
        void run(() => api.taskGrant({id:item.id,grant}));
      }}>
        <label className="field">Дія<select value={action} onChange={event => setAction(event.target.value as TaskGrant['action'])}><option value="RESEARCH">Дослідити</option><option value="CONTINUE_TASK">Продовжити завдання</option></select></label>
        <label className="field">Простір<select value={workspace} onChange={event => selectWorkspace(event.target.value)}><option value="">Вибрати простір</option>{workspaces.map(space => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>
        {canFolder && <label className="field">Обсяг доступу<select value={effectiveScope} onChange={event => setScope(event.target.value as TaskGrant['scope'])}><option value="folder">Уся папка (повний доступ)</option><option value="files">Лише вибрані файли (читання)</option></select></label>}
        {choice?.directory === 1 && effectiveScope === 'files' && <label className="field">Файли, по одному відносному шляху на рядок<textarea value={files} onChange={event => setFiles(event.target.value)}/></label>}
        <button className="button" disabled={effectiveScope === 'folder' ? !choice : !choice || !paths.length || paths.length > 6}>{effectiveScope === 'folder' ? 'Погодити доступ до папки' : 'Погодити читання'}</button>
        {item.grant && <button className="button" type="button" onClick={() => void run(() => api.taskGrant({id:item.id,grant:null}))}>Відкликати</button>}
      </form>
    </details>
    {item.result && <div className="task__delivery">
      <small>{linkedChat ? 'Результат надіслано у Вхідні · ' : 'Виконано · '}{date(item.result.finished)}</small>
      {linkedChat && <button type="button" className="button" onClick={() => openChat(linkedChat)}>Відкрити у Вхідних</button>}
    </div>}
  </article>;
}

function Exports({type,run}:{type:'memory'|'experiment';run:Run}) {
  return <>{(['json','csv'] as const).map(format => <button type="button" key={format} className="button" onClick={() => void run(() => api.export({type,format}))}>{format.toUpperCase()}</button>)}</>;
}

export function MemoryPage({run,workspace,profile}:{run:Run;workspace:string;profile:string}) {
  const [items,setItems] = useState<Memory[]>([]);
  const [query,setQuery] = useState('');
  const [kind,setKind] = useState<MemoryKind>(memoryKinds[0]);
  const [draft,setDraft] = useState('');
  const [review, setReview] = useState<{ id: string; text: string }>();
  const load = async () => setItems(await api.memory(query));
  useEffect(() => {void run(load);},[profile]);
  return <>
    <form className="toolbar" onSubmit={event => {event.preventDefault();void run(load);}}><input aria-label="Пошук пам’яті" placeholder="Пошук" value={query} onChange={event => setQuery(event.target.value)}/><button className="button"><Search size={16}/>Знайти</button><Exports type="memory" run={run}/></form>
    <form className="card" onSubmit={event => {event.preventDefault();void run(async () => {await api.addMemory({kind,text:draft,workspace});setDraft('');await load();});}}><select aria-label="Тип пам’яті" value={kind} onChange={event => setKind(event.target.value as MemoryKind)}>{memoryKinds.map(item => <option key={item}>{item}</option>)}</select><textarea aria-label="Запис пам’яті" placeholder="Що зберегти" value={draft} onChange={event => setDraft(event.target.value)}/><button className="button button--primary" disabled={!draft.trim()}>Зберегти в пам’яті</button></form>
    <div className="cards">{items.map(item => <article className="card" key={item.id}><div className="card__heading"><strong>{item.kind}</strong><IconButton label="Видалити запис" onClick={() => void run(async () => {await api.deleteMemory(item.id);await load();})}><X size={16}/></IconButton></div><p>{item.text}</p><small>{item.source} · {date(item.created)}{item.provenance === 'legacy' && ' · Походження не встановлено'}{item.status === 'review' && ' · Виключено з автоматичного використання'}</small>
      {(item.status === 'review' || item.provenance === 'legacy') && (review?.id === item.id ? <form className="field" onSubmit={event => {
        event.preventDefault();
        void run(async () => { await api.resolveMemory(review); setReview(undefined); await load(); });
      }}><label className="field">Факт із джерел, які можна використовувати<textarea value={review.text} onChange={event => setReview({ id: item.id, text: event.target.value })} required maxLength={6000} /></label>
        <button className="button" disabled={!review.text.trim()}>Підтвердити новий текст пам’яті</button><button type="button" className="button" onClick={() => setReview(undefined)}>Скасувати</button>
      </form> : <button type="button" className="button" onClick={() => setReview({ id: item.id, text: '' })}>Переглянути запис</button>)}
    </article>)}</div>
  </>;
}

type Modify = (value:Partial<Settings>)=>void;

function SettingToggle({title,value,change}:{title:string;value:boolean;change:(checked:boolean)=>void}) {
  return <label className="card--row"><input type="checkbox" checked={value} onChange={event => change(event.target.checked)}/>{title}</label>;
}

export function Preferences({settings,health,modify}:{settings:Settings;health?:Metrics;modify:Modify}) {
  return <div className="card card--grid preferences">
    <label className="field">Локальна модель<select value={settings.model} onChange={event => modify({model:event.target.value})}>{[...new Set([settings.model,...(health?.models.map(item => item.name) ?? [])])].map(item => <option key={item}>{item}</option>)}</select></label>
    <label className="field">Модель embeddings<select value={settings.embeddingModel} onChange={event => modify({embeddingModel:event.target.value})}>{[...new Set([settings.embeddingModel,...(health?.models.filter(item => item.capabilities?.includes('embedding')).map(item => item.name) ?? [])])].map(item => <option key={item}>{item}</option>)}</select></label>
    <label className="field">Тема<select value={settings.theme} onChange={event => modify({theme:event.target.value as Settings['theme']})}><option value="dark">Темна</option><option value="light">Світла</option></select></label>
    <label className="field">Режим управління ресурсами<select value={settings.adaptiveMode} onChange={event => modify({adaptiveMode:event.target.value as Settings['adaptiveMode']})}><option value="economy">Економний</option><option value="auto">Автоматичний</option><option value="performance">Продуктивний</option><option value="manual">Ручний</option></select></label>
    <label className="field">Режим бюджету завдання<select value={settings.taskBudgetMode} onChange={event => modify({taskBudgetMode:event.target.value as Settings['taskBudgetMode']})}><option value="fixed">Фіксований</option><option value="adaptive">Адаптивний</option><option value="unlimited">Без загального ліміту токенів</option></select></label>
    {settings.taskBudgetMode !== 'unlimited' && <NumberField title="Жорсткий ліміт токенів завдання" value={settings.maxTaskTokens} min={512} max={taskBudgetLimits.tokens} commit={maxTaskTokens => modify({maxTaskTokens})}/>}
    {settings.taskBudgetMode === 'adaptive' && <NumberField title="Початковий бюджет токенів" value={Math.min(settings.taskInitialTokens, settings.maxTaskTokens)} min={512} max={settings.maxTaskTokens} commit={taskInitialTokens => modify({taskInitialTokens})}/>}
    <NumberField title="Ліміт часу завдання, с" value={settings.maxTaskSeconds} min={30} max={taskBudgetLimits.seconds} commit={maxTaskSeconds => modify({maxTaskSeconds})}/>
    <NumberField title="Програмний орієнтир VRAM, МБ" value={settings.vramBudgetMb} min={1024} max={65536} commit={vramBudgetMb => modify({vramBudgetMb})}/>
    <SettingToggle title="Дозволити CPU offload" value={settings.allowCpuOffload} change={allowCpuOffload => modify({allowCpuOffload})}/>
    <NumberField title="Фонових викликів за цикл" value={settings.backgroundMaxCallsPerCycle} min={1} max={20} commit={backgroundMaxCallsPerCycle => modify({backgroundMaxCallsPerCycle})}/>
    <details className="preferences__advanced">
      <summary>Розширені параметри</summary>
      <div className="card--grid preferences__fields">
        <NumberField title="Контекст одного виклику, токенів" value={settings.context} min={2048} max={65536} commit={context => modify({context})}/>
        <NumberField title="Максимум генерації за виклик" value={settings.tokens} min={16} max={8192} commit={tokens => modify({tokens})}/>
        <NumberField title="Температура" value={settings.temperature} min={0} max={2} decimal commit={temperature => modify({temperature})}/>
        <NumberField title="Утримання в пам’яті, с" value={settings.keepAlive} min={0} max={1800} commit={keepAlive => modify({keepAlive})}/>
        <NumberField title="Максимум ітерацій агента" value={settings.maxIterations} min={1} max={taskBudgetLimits.iterations} commit={maxIterations => modify({maxIterations})}/>
        <NumberField title="Ліміт викликів інструментів" value={settings.maxToolCalls} min={4} max={taskBudgetLimits.tools} commit={maxToolCalls => modify({maxToolCalls})}/>
        <label className="field">Режим Thinking<select value={settings.thinkingMode} onChange={event => modify({thinkingMode:event.target.value as Settings['thinkingMode']})}><option value="auto">Автоматично</option><option value="on">Увімкнено</option><option value="off">Вимкнено</option></select></label>
        <NumberField title="Мінімальний контекст, токенів" value={settings.minContext} min={2048} max={65536} commit={minContext => modify({minContext, maxContext: Math.max(minContext, settings.maxContext)})}/>
        <NumberField title="Максимальний контекст, токенів" value={settings.maxContext} min={2048} max={65536} commit={maxContext => modify({maxContext, minContext: Math.min(settings.minContext, maxContext)})}/>
        <NumberField title="Макс. генерація за виклик, токенів" value={settings.maxOutputPerCall} min={128} max={8192} commit={maxOutputPerCall => modify({maxOutputPerCall})}/>
        <NumberField title="Мінімальна температура" value={settings.minTemperature} min={0} max={2} decimal commit={minTemperature => modify({minTemperature, maxTemperature: Math.max(minTemperature, settings.maxTemperature)})}/>
        <NumberField title="Максимальна температура" value={settings.maxTemperature} min={0} max={2} decimal commit={maxTemperature => modify({maxTemperature, minTemperature: Math.min(settings.minTemperature, maxTemperature)})}/>
        <NumberField title="Фоновий ліміт контексту" value={settings.backgroundMaxContext} min={2048} max={32768} commit={backgroundMaxContext => modify({backgroundMaxContext})}/>
        <NumberField title="Повторні спроби етапу" value={settings.maxStageRetries} min={0} max={taskBudgetLimits.retries} commit={maxStageRetries => modify({maxStageRetries})}/>
        <SettingToggle title="Thinking для сумісних моделей" value={settings.thinking} change={thinking => modify({thinking})}/>
      </div>
    </details>
    <SettingToggle title="Згортати у системний трей" value={settings.tray} change={tray => modify({tray})}/>
    <div className="preferences__notice" role="note">
      <strong>Орієнтир VRAM:</strong> зазначений ліміт VRAM є програмним орієнтиром для вибору контексту та зупинки надлишкової ескалації в Continuum, а не апаратним блокуванням пам’яті драйвера GPU.
      {health?.vramAdvisory && <span> {health.vramAdvisory}</span>}
    </div>
    <SettingToggle title="Відкривати панель під час роботи агента в браузері" value={settings.browserAutoOpen} change={browserAutoOpen => modify({browserAutoOpen})}/>
    {Boolean(api.desktop) && <SettingToggle title="Автозапуск при вході у Windows" value={settings.autoStart} change={autoStart => modify({autoStart})}/>}
  </div>;
}

export function AutonomyJournal({items}:{items:CycleReport[]}) {
  if (!items.length) return <p className="muted">Автономних циклів ще не зафіксовано.</p>;
  return <div className="cards">{items.map(item => <article className="card cycle-card" key={item.id}>
    <div className="card__heading"><strong>{actionNames[item.action] ?? item.action}</strong><small>{date(item.created)}</small></div>
    <div className="cycle-card__grid">
      <div className="cycle-card__item"><small>Причина запуску</small><span>{item.trigger}</span></div>
      <div className="cycle-card__item"><small>Обсяг контексту</small><span>{item.contextChars} симв.{item.promptTokens > 0 ? ' · ' + item.promptTokens + ' вх. ток.' : ''}</span></div>
      <div className="cycle-card__item"><small>Завантажено спогадів</small><span>{item.memoriesLoaded}</span></div>
      <div className="cycle-card__item"><small>Витрачені токени</small><span>{item.tokens}</span></div>
      <div className="cycle-card__item"><small>Результат виконання</small><span>{item.outcome}</span></div>
      <div className="cycle-card__item"><small>Наступна активація</small><span>{item.nextActivation ? date(item.nextActivation) : 'Призупинено'}</span></div>
    </div>
    <div className="cycle-card__reason"><small>Причина вибору</small><p>{item.reason}</p></div>
    {item.blockedReason && <div className="cycle-card__blocked"><small>Причина блокування повідомлення</small><p>{item.blockedReason}</p></div>}
  </article>)}</div>;
}

export function Autonomy({state,modify}:{state:State;modify:Modify}) {
  const {settings} = state;
  return <>
    <div className="card card--grid">
      <SettingToggle title="Автономні цикли" value={settings.autonomous} change={autonomous => modify({autonomous})}/>
      <SettingToggle title="Ігровий режим" value={settings.gameMode} change={gameMode => modify({gameMode})}/>
      <SettingToggle title="Системні сповіщення Windows" value={settings.notifications} change={notifications => modify({notifications})}/>
      <NumberField title="Інтервал, хв" value={settings.interval} min={1} max={60} commit={interval => modify({interval})}/>
      <NumberField title="Фоновий ліміт токенів" value={settings.backgroundTokens} min={64} max={2048} commit={backgroundTokens => modify({backgroundTokens})}/>
      <NumberField title="Сповіщень на добу" value={settings.dailyLimit} min={1} max={25} commit={dailyLimit => modify({dailyLimit})}/>
      <NumberField title="Початок тихих годин" value={settings.quietStart} min={0} max={23} commit={quietStart => modify({quietStart})}/>
      <NumberField title="Кінець тихих годин" value={settings.quietEnd} min={0} max={23} commit={quietEnd => modify({quietEnd})}/>
      <div className="field">Наступна активація<strong>{state.next ? date(state.next) : 'Призупинено'}</strong></div>
    </div>
    <h2>Журнал автономності</h2>
    <AutonomyJournal items={state.autonomyLog}/>
  </>;
}

export function Experiment({state,run,changed}:{state:State;run:Run;changed:(state:State)=>void}) {
  const [draft,setDraft] = useState('');
  function profile(input:{id?:string;name?:string}) {void run(async () => {changed(await api.profile(input));setDraft('');});}
  const stats = state.analytics;
  return <>
    <div className="toolbar"><select aria-label="Профіль експерименту" value={state.profile} onChange={event => profile({id:event.target.value})}>{state.profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input aria-label="Назва профілю" placeholder="Новий профіль" value={draft} onChange={event => setDraft(event.target.value)}/><button className="button" disabled={!draft.trim()} onClick={() => profile({name:draft})}>Створити</button><Exports type="experiment" run={run}/></div>
    <div className="cards cards--stats">{[['Автономні цикли',stats.cycles],['Повідомлення',stats.messages],['Пропозиції',stats.proposals],['Записи пам’яті',stats.memories],['Помилки',stats.errors],['Токени',stats.tokens],['Токенів/с',stats.tokensPerSecond?.toFixed(1) ?? '—'],['Початок',date(stats.started)]].map(([label,value]) => <div className="card statistic" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    <h2>Спостереження та рефлексії</h2><Timeline items={state.identity}/>
    <h2>Журнал автономності</h2>{state.autonomyLog.length > 0 ? <AutonomyJournal items={state.autonomyLog}/> : <Timeline items={state.audit.filter(item => item.kind.startsWith('cycle.'))}/>}
  </>;
}

