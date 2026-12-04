import { useEffect, useState } from 'react';
import { Globe2 } from 'lucide-react';
import type { BrowserReport } from '../contracts';
import { api } from './controls';
import type { Run } from './controls';
import type { Capture } from './Conversation';

export function BrowserView({chat,run,capture,expanded,onExpand,activity}:{chat:string;run:Run;capture:(mode:Capture)=>void;expanded:boolean;onExpand:()=>void;activity?:{run:string;operation:string}}) {
  const [report,setReport] = useState<BrowserReport>();
  const [url,setUrl] = useState('http://127.0.0.1:3000');
  const [selector,setSelector] = useState('');
  const [text,setText] = useState('');
  const [viewport,setViewport] = useState('1280');
  const [taskPreview,setTaskPreview] = useState<BrowserReport>();
  const [showTask,setShowTask] = useState(Boolean(activity));

  useEffect(() => {
    void run(async () => {
      const next = await api.browser({chat,action:'screenshot'});
      setReport(next);
      if (next.url) setUrl(next.url);
    });
  },[chat]);

  useEffect(() => {
    if (!activity) return;
    let current = true;
    void api.browser({chat,action:'task-preview',value:activity.run}).then(next => {
      if (current) setTaskPreview(next);
    },() => {
      if (current) setTaskPreview(undefined);
    });
    return () => { current = false; };
  },[chat,activity]);

  async function act(action:string,value?:string,second?:string) {
    await run(async () => {
      const next = await api.browser({chat,action,value,second});
      if (action === 'allow-origin' || action === 'revoke-origin') {
        setReport(previous => ({...(previous ?? next),allowedOrigins:next.allowedOrigins}));
        return;
      }
      const preview = next.url && action !== 'inspect' && action !== 'screenshot' ? await api.browser({chat,action:'screenshot'}) : next;
      setReport(previous => action === 'inspect' ? {...preview,screenshot:previous?.screenshot} : preview);
      if (next.url && ['back','forward','switch','close-tab'].includes(action)) setUrl(next.url);
    });
  }

  let origin = '';
  try { origin = new URL(url).origin; } catch {}

  return <section className="browser-panel" aria-label="Браузер чату">
    <div className="inspector__header"><Globe2 size={18}/><strong>Браузер чату</strong><button type="button" className="button" onClick={onExpand}>{expanded ? 'Зменшити' : 'Розгорнути'}</button></div>
    {activity && <button type="button" className="button" onClick={() => setShowTask(!showTask)}>{showTask ? 'Мої вкладки' : 'Переглянути вкладку агента'}</button>}
    {showTask ? <div className="card">
      <strong>{taskPreview?.title || 'Вкладка агента недоступна'}</strong>
      {taskPreview?.url && <small>{taskPreview.url}</small>}
      {taskPreview?.screenshot && <img className="browser__screenshot" alt="Скриншот вкладки агента" src={'data:image/jpeg;base64,'+taskPreview.screenshot}/>}
    </div> : <>
    {Boolean(report?.tabs.length) && <div className="browser-panel__tabs">{report?.tabs.map(tab => <div className="browser-panel__tab" key={tab.id}>
      <button type="button" className="button" aria-pressed={tab.active} title={tab.url} onClick={() => void act('switch',tab.id)}>{tab.title || tab.url || 'Нова вкладка'}</button>
      <button type="button" className="button" aria-label={'Закрити вкладку ' + (tab.title || tab.url)} onClick={() => void act('close-tab',tab.id)}>×</button>
    </div>)}</div>}
    <form className="toolbar" onSubmit={event => {event.preventDefault();void act('go',url);}}>
      <input aria-label="Адреса браузера" value={url} onChange={event => setUrl(event.target.value)} type="url" required/>
      <button className="button button--primary">Відкрити</button>
      <button type="button" className="button" onClick={() => void act('new-tab',url)}>Відкрити в новій вкладці</button>
    </form>
    <div className="toolbar">
      <button type="button" className="button" disabled={!origin || report?.allowedOrigins?.includes(origin)} onClick={() => void act('allow-origin',url)}>Дозволити цей сайт агенту</button>
      {report?.allowedOrigins?.map(allowed => <button type="button" key={allowed} className="button" onClick={() => void act('revoke-origin',allowed)}>Відкликати {allowed}</button>)}
    </div>
    {report?.url && <div className="card">
      <div className="card__heading"><strong>{report.title}</strong><small>{report.url}</small></div>
      <div className="toolbar">
        <button className="button" onClick={() => void act('back')}>Назад</button>
        <button className="button" onClick={() => void act('forward')}>Вперед</button>
        <button className="button" onClick={() => void act('reload')}>Оновити</button>
        <button className="button" onClick={() => void act('close')}>Закрити браузер</button>
      </div>
      {report.screenshot && <button type="button" className="browser-panel__preview" aria-label="Натиснути на сторінці" onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const x = event.detail ? (event.clientX - bounds.left) / bounds.width : 0.5;
        const y = event.detail ? (event.clientY - bounds.top) / bounds.height : 0.5;
        void act('click-point',String(x),String(y));
      }}><img className="browser__screenshot" alt="Скриншот браузера" src={'data:image/jpeg;base64,'+report.screenshot}/></button>}
      <div className="toolbar">
        <button className="button" onClick={() => capture('page')}>Дані в чат</button>
        <button className="button" onClick={() => capture('image')}>Скриншот у чат</button>
        <button className="button" onClick={() => void act('scroll','550')}>Прокрутити вниз</button>
        <button className="button" onClick={() => void act('scroll','-550')}>Прокрутити вгору</button>
      </div>
      <div className="toolbar">
        <input aria-label="CSS-селектор" value={selector} placeholder="CSS-селектор" onChange={event => setSelector(event.target.value)}/>
        <button className="button" disabled={!selector} onClick={() => void act('inspect',selector)}>Перевірити стилі</button>
        <button className="button" disabled={!selector} onClick={() => void act('click',selector)}>Натиснути елемент</button>
      </div>
      <div className="toolbar">
        <input aria-label="Текст для введення" value={text} onChange={event => setText(event.target.value)}/>
        <button className="button" disabled={!selector} onClick={() => void act('type',selector,text)}>Ввести текст</button>
      </div>
      <div className="toolbar">
        <input type="number" min={320} max={2400} aria-label="Ширина області перегляду" value={viewport} onChange={event => setViewport(event.target.value)}/>
        <button className="button" onClick={() => void act('viewport',viewport,'800')}>Змінити ширину</button>
      </div>
      {[['Текст і результати перевірки',report.text],['DOM',report.dom],['Доступність',report.accessibility],['Помилки JavaScript',report.console.join('\n')],['Помилки мережі',report.network.join('\n')]].map(([label,value]) => <details key={label}><summary>{label}</summary><pre>{value || 'Немає записів'}</pre></details>)}
    </div>}
    </>}
  </section>;
}

