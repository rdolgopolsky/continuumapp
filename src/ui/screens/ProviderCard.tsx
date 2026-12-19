import { useEffect, useRef, useState } from 'react';
import { providerModelKey } from '../../contracts';
import type { CloudProvider, ProviderRequest, ProviderStatus, Settings } from '../../contracts';
import { Button } from '../../../shared/ui/components/Button';
import './provider-card.scss';

export function ProviderCard({profile,provider,settings,choose}:{
  profile:string;
  provider:CloudProvider;
  settings:Settings;
  choose:(model:string)=>void;
}) {
  const title = provider === 'openai' ? 'OpenAI' : 'Gemini';
  const key = useRef<HTMLInputElement>(null);
  const [status,setStatus] = useState<ProviderStatus>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [typed,setTyped] = useState(false);
  const local = settings.modelMode === 'local';
  const saved = status && status.source !== 'empty';
  const active = settings[providerModelKey(provider)];
  const invoke = async (input:ProviderRequest) => {
    setBusy(true);
    setError('');
    setConfirm(false);
    try {
      const next = await window.continuum.provider!(input);
      if (next.error) {
        setError(next.error);
        setStatus(prev => prev && {...prev,models:undefined});
      } else setStatus(next);
    } catch { setError('Не вдалося виконати дію. Відкрийте налаштування повторно.'); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    void invoke({action:'status',profile,provider});
  },[profile,provider]);
  const save = () => {
    if (!key.current) return;
    const value = key.current.value.trim();
    key.current.value = '';
    setTyped(false);
    void invoke({profile,provider,action:'save',key:value});
  };
  const label = !status ? 'Сховище' : !saved ? 'Ключ не задано' : !status.enabled ? 'Вимкнено'
    : local ? 'Лише локально' : status.models ? 'Підключено' : 'Не перевірено';
  return <section id={"setting-provider-"+provider} className="provider-card" aria-label={title}>
    <div className="provider-card__line">
      <strong>{title}</strong>
      <span role="status">{busy ? 'Зачекайте…' : label}</span>
      {saved && <Button size="sm" disabled={busy} aria-pressed={status.enabled}
        onClick={()=>void invoke({profile,provider,action:'enable',enabled:!status.enabled})}>
        {status.enabled ? 'Вимкнути' : 'Увімкнути'}
      </Button>}
    </div>
    <div className="provider-card__line">
      <input ref={key} className="provider-card__field" aria-label={'API-ключ ' + title} type="password"
        disabled={busy} maxLength={512} autoComplete="new-password" spellCheck={false}
        placeholder={status?.source === 'environment' ? 'Ключ зі змінної середовища' : saved ? 'Ключ збережено · введіть новий для заміни' : 'Вставте API-ключ'}
        onChange={event=>setTyped(Boolean(event.currentTarget.value.trim()))}
        onKeyDown={event=>{event.stopPropagation(); if (event.key === 'Enter' && typed) {event.preventDefault();save();}}}
        onPaste={event=>event.stopPropagation()} />
      <Button size="sm" variant="primary" disabled={busy || !typed} onClick={save}>{saved ? 'Замінити ключ' : 'Зберегти ключ'}</Button>
    </div>
    <div className="provider-card__line">
      <Button size="sm" disabled={busy || local || !saved || !status.enabled || typed}
        onClick={()=>void invoke({profile,provider,action:'check'})}>Перевірити підключення</Button>
      {saved && (confirm ? <>
        <Button variant="danger" size="sm" disabled={busy} onClick={()=>void invoke({profile,provider,action:'remove'})}>Підтвердити видалення</Button>
        <Button size="sm" onClick={()=>setConfirm(false)}>Скасувати</Button>
      </> : <Button size="sm" variant="ghost" disabled={busy} onClick={()=>setConfirm(true)}>
        {status.source === 'environment' ? 'Від’єднати ключ' : 'Видалити ключ'}
      </Button>)}
    </div>
    {error && <span role="alert">{error}</span>}
    {!local && (status?.models || active) && <label className="provider-card__line">
      Модель для хмарного режиму
      <select className="provider-card__field" value={active || ''} disabled={busy} onChange={e=>choose(e.target.value)}>
        <option value="" disabled>Виберіть модель</option>
        {active && !status?.models?.includes(active) && <option value={active}>{active}</option>}
        {status?.models?.map(name=><option key={name} value={name}>{name}</option>)}
      </select>
    </label>}
    {saved && active && <small>Збережена модель · {active}</small>}
  </section>;
}
