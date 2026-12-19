import type { RequestUsage } from '../contracts';

export function CloudCost({requests}:{requests?:RequestUsage[]}){
  const sent=requests?.filter(r=>r.state!=='unsent'&&r.state!=='rejected')??[];
  if(!sent.length) return null;
  const priced=sent.filter(r=>r.costUsd!==undefined);
  const pending=sent.filter(r=>r.costUsd===undefined && r.reserveUsd!==undefined);
  return <div>
    {priced.length>0 && <span>Оцінка за даними API {priced.some(r=>r.costUpperBound)?'до ':''}{priced.reduce((n,r)=>n+r.costUsd!,0).toFixed(6)} USD · тариф Standard від {priced[0].tariffDate} </span>}
    {pending.length>0 && <span>Непідтверджений резерв {pending.reduce((n,r)=>n+r.reserveUsd!,0).toFixed(6)} USD </span>}
    {sent.some(r=>r.reserveUsd===undefined) && <span>Ціна частини запитів невідома</span>}
  </div>;
}
