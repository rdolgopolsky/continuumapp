import { useState, type ReactNode } from 'react';
import { chatTextProvider, providerModelKey, type ChatProvider, type CloudProvider, type Settings } from '../contracts';
import { RefreshCw } from 'lucide-react';
import './chat-provider.scss';

export type Routing = {
  profile:string;
  settings:Settings;
  choice:ChatProvider;
  choose:(choice:ChatProvider)=>void;
  save:(values:Partial<Settings>)=>void;
};

function CloudModels({routing,provider,locked}:{routing:Routing;provider:CloudProvider;locked:boolean}) {
  const [models,setModels]=useState<string[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const key=providerModelKey(provider);
  const selected=routing.settings[key];
  async function refresh(){
    setLoading(true);
    setError('');
    try {
      const status=await window.continuum.provider!({action:'check',provider,profile:routing.profile});
      setModels(status.models ?? []);
      setError(status.error ?? '');
    } catch {setError('Каталог недоступний. Перевірте налаштування провайдера.');}
    finally {setLoading(false);}
  }
  return <>
    <select className="chat-provider__select" aria-label="Хмарна модель" disabled={locked || loading}
      title={selected || 'Оновіть список моделей'} value={selected} onChange={e=>routing.save({[key]:e.target.value})}>
      <option disabled value="">Оновіть список</option>
      {selected && !models.includes(selected) && <option value={selected}>{selected}</option>}
      {models.map(name=><option key={name} value={name}>{name}</option>)}
    </select>
    <button type="button" className="chat-provider__refresh" aria-label="Оновити список моделей"
      title="Запитати список моделей у провайдера" disabled={locked || loading} onClick={()=>void refresh()}>
      <RefreshCw size={14}/>
    </button>
    {error && <span role="alert" className="chat-provider__error">{error}</span>}
  </>;
}

export function ChatProviderPicker({routing,locked,children}:{routing?:Routing;locked:boolean;children:ReactNode}){
  if (!routing || routing.settings.modelMode==='local') return <>{children}</>;
  const {choice,settings,choose}=routing;
  const primary=chatTextProvider(settings);
  const provider=chatTextProvider(settings,choice);
  return <div className="chat-provider">
    <select className="chat-provider__select" aria-label="Провайдер чату" value={choice} disabled={locked}
      onChange={e=>choose(e.target.value as ChatProvider)}>
      <option value="auto">Авто · {primary==='ollama'?'Ollama':primary==='openai'?'OpenAI':'Gemini'}</option>
      <option value="ollama">Ollama</option>
      <option value="openai">OpenAI</option>
      <option value="gemini">Gemini</option>
    </select>
    {provider==='ollama' ? children : <CloudModels key={routing.profile+provider} routing={routing} provider={provider} locked={locked}/>}
  </div>;
}
