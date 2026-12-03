import { useState } from 'react';
import { Globe2 } from 'lucide-react';
import type { BrowserReport } from '../contracts';
import { api } from './controls';
import type { Run } from './controls';
import type { Capture } from './Conversation';

export function BrowserView({run,capture}:{run:Run;capture:(mode:Capture)=>void}) {
  const [report,setReport] = useState<BrowserReport>();
  const [url,setUrl] = useState('http://127.0.0.1:3000');
  const [selector,setSelector] = useState('');
  const [text,setText] = useState('');
  async function act(action:string,value?:string,second?:string) {
    await run(async () => setReport(await api.browser({action,value,second})));
  }
  return <>
    <form className="toolbar" onSubmit={event => {event.preventDefault();void act('go',url);}}><input aria-label="Адреса браузера" value={url} onChange={event => setUrl(event.target.value)} type="url" required/><button className="button button--primary"><Globe2 size={16}/>Відкрити</button><button type="button" className="button" onClick={() => void act('close')}>Закрити браузер</button></form>
    {report?.url && <div className="card"><div className="card__heading"><strong>{report.title}</strong><small>{report.url}</small></div>
      <div className="toolbar"><button className="button" onClick={() => void act('back')}>Назад</button><button className="button" onClick={() => void act('screenshot')}>Скриншот</button><button className="button" onClick={() => capture('page')}>Дані в чат</button><button className="button" onClick={() => capture('image')}>Скриншот у чат</button><button className="button" onClick={() => void act('tabs')}>Вкладки</button><button className="button" onClick={() => void act('close-tab')}>Закрити вкладку</button></div>
      <div className="toolbar"><input aria-label="CSS-селектор" value={selector} placeholder="CSS-селектор" onChange={event => setSelector(event.target.value)}/><button className="button" onClick={() => void act('inspect',selector)}>Стилі й розміри</button><button className="button" onClick={() => void act('click',selector)}>Клік</button><button className="button" onClick={() => void act('scroll','550')}>Прокрутити</button></div>
      <div className="toolbar"><input aria-label="Ввід, номер вкладки або ширина" value={text} placeholder="Текст, номер вкладки або ширина" onChange={event => setText(event.target.value)}/><button className="button" onClick={() => void act('type',selector,text)}>Ввести</button><button className="button" onClick={() => void act('switch',text)}>Перемкнути</button><button className="button" onClick={() => void act('viewport',text,'800')}>Змінити viewport</button></div>
      {report.screenshot && <img className="browser__screenshot" alt="Скриншот браузера" src={'data:image/jpeg;base64,'+report.screenshot}/>}
      {[['Текст',report.text],['DOM',report.dom],['Доступність',report.accessibility],['Помилки JavaScript',report.console.join('\n')],['Помилки мережі',report.network.join('\n')]].map(([label,value]) => <details key={label}><summary>{label}</summary><pre>{value || 'Немає даних'}</pre></details>)}
    </div>}
  </>;
}

