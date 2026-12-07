import { Globe2, Maximize2, Minimize2, RotateCw, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BrowserReport } from '../contracts';
import { api } from './controls';
import type { Run } from './controls';
import type { Capture } from './Conversation';

export function BrowserView({ chat, run, capture, expanded, onExpand, activity }: {
  chat: string;
  run: Run;
  capture: (mode: Capture) => void;
  expanded: boolean;
  onExpand: () => void;
  activity?: { run: string; operation: string };
}) {
  const [report, setReport] = useState<BrowserReport>();
  const [url, setUrl] = useState('http://127.0.0.1:3000');
  const [selector, setSelector] = useState('');
  const [text, setText] = useState('');
  const [viewport, setViewport] = useState('1280');
  const [taskPreview, setTaskPreview] = useState<BrowserReport>();
  const [showTask, setShowTask] = useState(Boolean(activity));

  useEffect(() => {
    void run(async () => {
      const next = await api.browser({ chat, action: 'screenshot' });
      setReport(next);
      if (next.url) setUrl(next.url);
    });
  }, [chat]);

  useEffect(() => {
    if (!activity) return;
    let current = true;
    void api.browser({ chat, action: 'task-preview', value: activity.run }).then(next => {
      if (current) setTaskPreview(next);
    }, () => {
      if (current) setTaskPreview(undefined);
    });
    return () => { current = false; };
  }, [chat, activity]);

  async function act(action: string, value?: string, second?: string) {
    await run(async () => {
      const next = await api.browser({ chat, action, value, second });
      if (action === 'allow-origin' || action === 'revoke-origin') {
        setReport(previous => ({ ...(previous ?? next), allowedOrigins: next.allowedOrigins }));
        return;
      }
      const preview = next.url && action !== 'inspect' && action !== 'screenshot' ? await api.browser({ chat, action: 'screenshot' }) : next;
      setReport(previous => action === 'inspect' ? { ...preview, screenshot: previous?.screenshot } : preview);
      if (next.url && ['back', 'forward', 'switch', 'close-tab'].includes(action)) setUrl(next.url);
    });
  }

  let origin = '';
  try { origin = new URL(url).origin; } catch {}

  return <section className="c2-browser browser-panel" aria-label="Браузер чату">
    <div className="c2-pane-toolbar">
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        <Globe2 size={14} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />
        <span className="c2-pane-toolbar__title">Браузер чату</span>
      </div>
      <div className="c2-pane-toolbar__actions">
        {activity && (
          <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => setShowTask(!showTask)}>
            {showTask ? 'Мої вкладки' : 'Переглянути вкладку агента'}
          </button>
        )}
        <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" onClick={onExpand}>
          {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          <span>{expanded ? 'Зменшити' : 'Розгорнути'}</span>
        </button>
      </div>
    </div>

    {showTask ? (
      <div className="c2-browser__viewport c2-scroll" style={{ flexDirection: 'column', gap: 'var(--c2-space-2)' }}>
        <div className="card">
          <strong>{taskPreview?.title || 'Вкладка агента недоступна'}</strong>
          {taskPreview?.url && <small className="muted">{taskPreview.url}</small>}
          {taskPreview?.screenshot && <img className="browser__screenshot" alt="Скриншот вкладки агента" src={'data:image/jpeg;base64,' + taskPreview.screenshot} />}
        </div>
      </div>
    ) : (
      <>
        {Boolean(report?.tabs.length) && (
          <div className="c2-editor-tabs browser-panel__tabs">
            {report?.tabs.map(tab => (
              <div className={'c2-editor-tab browser-panel__tab' + (tab.active ? ' c2-editor-tab--active' : '')} key={tab.id}>
                <button type="button" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }} aria-pressed={tab.active} title={tab.url} onClick={() => void act('switch', tab.id)}>
                  {tab.title || tab.url || 'Нова вкладка'}
                </button>
                <button type="button" className="c2-btn c2-btn--icon c2-btn--sm" aria-label={'Закрити вкладку ' + (tab.title || tab.url)} onClick={() => void act('close-tab', tab.id)}>
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <form className="c2-browser__nav" onSubmit={event => { event.preventDefault(); void act('go', url); }}>
          <input className="c2-input c2-input--sm" aria-label="Адреса браузера" value={url} onChange={event => setUrl(event.target.value)} type="url" required style={{ flex: 1 }} />
          <button className="c2-btn c2-btn--primary c2-btn--sm">Відкрити</button>
          <button type="button" className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => void act('new-tab', url)}>+ Вкладка</button>
        </form>

        <div className="c2-browser__nav" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" disabled={!origin || report?.allowedOrigins?.includes(origin)} onClick={() => void act('allow-origin', url)}>
            <ShieldCheck size={13} />Дозволити цей сайт агенту
          </button>
          {report?.allowedOrigins?.map(allowed => (
            <button type="button" key={allowed} className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => void act('revoke-origin', allowed)}>
              Відкликати {allowed}
            </button>
          ))}
        </div>

        <div className="c2-browser__viewport c2-scroll" style={{ flexDirection: 'column', justifyContent: 'flex-start', gap: 'var(--c2-space-2)' }}>
          {report?.url && (
            <div className="c2-surface">
              <div className="card__heading">
                <strong>{report.title}</strong>
                <small className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{report.url}</small>
              </div>
              <div className="toolbar">
                <button className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => void act('back')}>Назад</button>
                <button className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => void act('forward')}>Вперед</button>
                <button className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => void act('reload')}><RotateCw size={12} />Оновити</button>
                <button className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => void act('close')}>Закрити браузер</button>
              </div>

              {report.screenshot && (
                <button type="button" className="browser-panel__preview" aria-label="Натиснути на сторінці" onClick={event => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  if (!bounds.width || !bounds.height) return;
                  const x = event.detail ? (event.clientX - bounds.left) / bounds.width : 0.5;
                  const y = event.detail ? (event.clientY - bounds.top) / bounds.height : 0.5;
                  void act('click-point', String(x), String(y));
                }}>
                  <img className="browser__screenshot" alt="Скриншот браузера" src={'data:image/jpeg;base64,' + report.screenshot} />
                </button>
              )}

              <div className="toolbar">
                <button className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => capture('page')}>Дані в чат</button>
                <button className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => capture('image')}>Скриншот у чат</button>
                <button className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => void act('scroll', '550')}>Прокрутити вниз</button>
                <button className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => void act('scroll', '-550')}>Прокрутити вгору</button>
              </div>

              <details>
                <summary className="c2-input-hint" style={{ cursor: 'pointer' }}>Інспектор сторінки (DOM, селектори, viewport)</summary>
                <div style={{ display: 'grid', gap: 'var(--c2-space-2)', marginTop: 'var(--c2-space-2)' }}>
                  <div className="toolbar">
                    <input className="c2-input c2-input--sm" style={{ flex: 1 }} aria-label="CSS-селектор" value={selector} placeholder="CSS-селектор" onChange={event => setSelector(event.target.value)} />
                    <button className="c2-btn c2-btn--secondary c2-btn--sm" disabled={!selector} onClick={() => void act('inspect', selector)}>Перевірити стилі</button>
                    <button className="c2-btn c2-btn--secondary c2-btn--sm" disabled={!selector} onClick={() => void act('click', selector)}>Натиснути елемент</button>
                  </div>
                  <div className="toolbar">
                    <input className="c2-input c2-input--sm" style={{ flex: 1 }} aria-label="Текст для введення" placeholder="Текст для введення" value={text} onChange={event => setText(event.target.value)} />
                    <button className="c2-btn c2-btn--secondary c2-btn--sm" disabled={!selector} onClick={() => void act('type', selector, text)}>Ввести текст</button>
                  </div>
                  <div className="toolbar">
                    <input className="c2-input c2-input--sm" style={{ width: '90px' }} type="number" min={320} max={2400} aria-label="Ширина області перегляду" value={viewport} onChange={event => setViewport(event.target.value)} />
                    <button className="c2-btn c2-btn--secondary c2-btn--sm" onClick={() => void act('viewport', viewport, '800')}>Змінити ширину</button>
                  </div>
                  {[['Текст і результати перевірки', report.text], ['DOM', report.dom], ['Доступність', report.accessibility], ['Помилки JavaScript', report.console.join('\n')], ['Помилки мережі', report.network.join('\n')]].map(([label, value]) => (
                    <details key={label}><summary>{label}</summary><pre className="process-list__logs">{value || 'Немає записів'}</pre></details>
                  ))}
                </div>
              </details>
            </div>
          )}
        </div>
      </>
    )}
  </section>;
}
