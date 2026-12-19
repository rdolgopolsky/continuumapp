import { randomUUID } from 'node:crypto';
import type { Store } from './database';
import type { AgentRun, RequestUsage } from '../contracts';
import type { Route } from './model-gateway';
import { estimateTokens } from './context-budget';
import { TaskBudgetStop } from './task-budget';

type Limits={input:number;output:number;combined?:number};
type Meta=NonNullable<AgentRun['gateway']>;
const verified='2026-12-19';
const catalog=new Map([
  ['gpt-6.2-sol',{combined:1050000,output:128000,inputRate:2,cached:.1,outputRate:10}],
  ['gpt-4.1',{combined:1047576,output:32768,inputRate:2,cached:.5,outputRate:8}],
  ['gpt-4.1-mini',{combined:1047576,output:32768,inputRate:.4,cached:.1,outputRate:1.6}],
  ['gpt-5-mini',{combined:400000,output:128000,inputRate:.25,cached:.025,outputRate:2}],
]);
export function standardModel(route:Pick<Route,'provider'|'model'>){
  const item=route.provider==='openai'?catalog.get(route.model):undefined;
  if(!item) return;
  return {...item,source:'https://developers.openai.com/api/docs/models/'+route.model,verified};
}
const models=new Map<string,Limits>();

export function rememberLimits(provider:Route['provider'],model:string,input:unknown,output:unknown,combined?:number){
  if(typeof input!=='number'||typeof output!=='number'||!Number.isSafeInteger(input)||!Number.isSafeInteger(output)||input<2048||output<128) return;
  if(combined!==undefined && (!Number.isSafeInteger(combined)||combined<2048)) return;
  models.set(provider+':'+model,{input,output,combined});
}

export function modelLimits(route:Pick<Route,'provider'|'model'>){
  const info=standardModel(route);
  const reported=info ? {input:route.model==='gpt-6.2-sol'?922000:info.combined,combined:info.combined,output:info.output} : models.get(route.provider+':'+route.model);
  const limits=reported??{input:32768,output:16384,combined:32768};
  return {reported,context:limits.combined??limits.input+limits.output,input:limits.input,output:limits.output};
}

export function automaticOutput(route:Pick<Route,'provider'|'model'>,phase:string,retry=0){
  const limits=modelLimits(route);
  const fraction=phase==='stage' || phase==='project' ? .25 : .125;
  const units=Math.max(512,Math.floor(Math.min(limits.context,limits.input)*fraction));
  return Math.min(limits.output,units*2**retry);
}

export function reservedUsage(r:RequestUsage){
  return r.state==='unsent'||r.state==='rejected'?0:(r.input??r.estimate)+(r.output??r.reserved);
}

export function requestEstimate(route:Route){
  return [...route.context??[],{content:route.text,images:route.images}].reduce((n,m)=>
    n+estimateTokens(m.content)+8+(m.images?.length??0)*1024,8);
}

export function priceUsage(r:RequestUsage,rates?:{input:number;output:number;cached?:number}){
  if(!rates||r.state!=='confirmed'||r.input===undefined||r.output===undefined||
    Object.values(rates).some(n=>!Number.isFinite(n)||n<0)||r.cached && rates.cached===undefined) return undefined;
  const cached=r.cached??0;
  return ((r.input-cached)*rates.input+cached*(rates.cached??0)+r.output*rates.output)/1e6;
}

export type UsageObserver=(event:Partial<RequestUsage>)=>void;

export async function metered<T extends {input?:number;output?:number;finish:string}>(
  meta:Meta,route:Route,phase:string,requested:number,remaining:number,
  send:(cap:number,observe:UsageObserver)=>Promise<T>,snapshot?:(r:RequestUsage)=>void,retry=0,db?:Store,
){
  const limits=modelLimits(route);
  const estimate=requestEstimate(route);
  const available=Math.min(remaining,limits.context);
  let cap=estimate>limits.input?0:Math.floor(Math.min(requested,limits.output,available-Math.ceil(estimate*1.08)-32));
  const r:RequestUsage={phase,state:'unsent',estimate,reserved:Math.max(0,cap),retry};
  const calls=meta.requests??=[];
  calls.push(r);
  const ticket=randomUUID();
  let held=false;
  const profile=db?.profile;
  let budget=0,heldDay='';
  const charge=(commit=false)=>{
    if(!db || held) return;
    if(db.profile!==profile) throw new TaskBudgetStop('Профіль змінився.');
    const day=new Date().toISOString().slice(0,10);
    const info=standardModel(route);
    const bound=Math.min(limits.input,[...route.context??[],{content:route.text,images:route.images}].reduce((n,m)=>n+Buffer.byteLength(m.content)+64+(m.images?.length??0)*limits.input,256));
    if(info && day>=verified && Date.now()-Date.parse(verified)<90*86400000){
      r.tariffDate=verified;
      r.reserveUsd=standardPrice(route,{...r,state:'confirmed',input:bound,output:cap})?.value;
    }
    db.db.exec('BEGIN IMMEDIATE');
    try{
      const limit=budget=db.settings().cloudDailyCents;
      heldDay=day;
      const sum=db.db.prepare('SELECT SUM(amount) AS used, COUNT(*)-COUNT(amount) AS missing FROM cloud_budget WHERE profile=? AND day=?').get(db.profile,day)!;
      if(limit && r.reserveUsd!==undefined && info){
        const outputRate=info.outputRate*(bound>272000&&route.model==='gpt-6.2-sol'?1.5:1);
        const room=(limit*1e7-Number(sum.used)-1)/1e9;
        const fit=Math.floor((room-r.reserveUsd)*1e6/outputRate)+cap;
        if(!commit && fit>=16 && fit<cap){
          cap=r.reserved=fit;
          r.reserveUsd=standardPrice(route,{...r,state:'confirmed',input:bound,output:cap})?.value;
        }
      }
      const amount=r.reserveUsd===undefined?null:Math.ceil(r.reserveUsd*1e9);
      if(limit && (amount===null || sum.missing || Number(sum.used)+amount>limit*1e7))
        throw new TaskBudgetStop(amount===null||sum.missing?'Невідома ціна запиту або попередніх витрат. Передачу заблоковано.':'Запит перевищує залишок денного бюджету хмари.'+(bound===limits.input?' Для зображень резервується повна межа входу.':''));
      if(commit) db.db.prepare('INSERT INTO cloud_budget VALUES (?,?,?,?)').run(ticket,db.profile,day,amount);
      db.db.exec('COMMIT');
      held=commit;
    }catch(e){db.db.exec('ROLLBACK');throw e;}
  };
  const settle=()=>{
    if(!db||!held) return;
    const cost=r.tariffDate?standardPrice(route,r):undefined;
    if(cost){r.costUsd=cost.value;r.costUpperBound=cost.upper;}
    const amount=r.state==='rejected'||r.state==='unsent'?0:cost?.value;
    if(amount!==undefined) db.db.prepare('UPDATE cloud_budget SET amount=? WHERE id=?').run(Math.ceil(amount*1e9),ticket);
  };
  const observe:UsageObserver=event=>{
    if(event.state==='unknown' && db && r.state==='unsent' && (db.profile!==profile || db.settings().cloudDailyCents!==budget || heldDay!==new Date().toISOString().slice(0,10)))
      throw new TaskBudgetStop('Змінився профіль або денний бюджет.');
    if(event.state==='unknown' && r.state==='unsent') charge(true);
    Object.assign(r,event);
    if(r.input!==undefined || r.output!==undefined) r.state=r.input!==undefined && r.output!==undefined?'confirmed':'partial';
    settle();
    snapshot?.({...r});
  };
  try{
    snapshot?.({...r});
    if(!Number.isFinite(cap)||cap<16) throw new TaskBudgetStop('Недостатньо бюджету для наступного виклику. Запит не надіслано.');
    charge();
    const previous=calls.at(-2);
    if(retry && previous?.finish==='length' && previous.reserved>=cap)
      throw new TaskBudgetStop('Повтор з таким самим або меншим бюджетом зупинено. Прогрес збережено.','partial');
    const response=await send(cap,observe);
    observe({state:'unknown',input:response.input??r.input,output:response.output??r.output,finish:response.finish});
    return response;
  }finally{
    settle();
    if(!r.finish) r.finish=r.state==='unsent'?'not_sent':'interrupted';
    snapshot?.({...r});
    const sent=calls.filter(x=>x.state!=='unsent');
    meta.estimate=sent.reduce((n,x)=>n+x.estimate,0);
    for(const key of ['input','output'] as const) meta[key]=sent.some(x=>x[key]!==undefined)?sent.reduce((n,x)=>n+(x[key]??0),0):undefined;
    meta.finish=r.finish;
  }
}

function standardPrice(route:Route,r:RequestUsage){
  const model=standardModel(route);
  if(!model || r.state!=='confirmed'||r.input===undefined||r.output===undefined) return;
  const sol=route.model==='gpt-6.2-sol';
  const long=sol && r.input>272000;
  const input=model.inputRate*(long?2:1);
  const cached=model.cached*(long?2:1);
  const output=model.outputRate*(long?1.5:1);
  const ordinary=r.input-(r.cached??0);
  const writes=sol?Math.min(ordinary,r.cacheWrites??ordinary):0;
  const extended=Math.min(writes,r.longWrites??writes);
  const base=priceUsage(r,{input,cached,output});
  if(base===undefined) return;
  return {value:base+input*(.25*writes+1.25*extended)/1e6,upper:r.cached===undefined||Boolean(sol && (r.cacheWrites===undefined||writes && r.longWrites===undefined))};
}
