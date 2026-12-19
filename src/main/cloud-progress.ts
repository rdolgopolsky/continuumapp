import { z } from 'zod';
import { fileHash } from './workspaces';
import { safeCloudText } from './model-gateway';
import { TaskBudgetStop } from './task-budget';

type Span=[number,number];
export class SourceCoverage {
  private records=new Map<string,{hash:string;ranges:Span[]}>();
  private repeats=0;
  private sources=new Map<string,{hash:string;text:string;start:number}[]>();
  recall(query:string,hashes:Map<string,string>,present:string){
    const terms=[...new Set(query.match(/[\p{L}\d_-]{4,64}/gu)??[])].slice(-80);
    const selected=[];
    for(const [path,parts] of [...this.sources].reverse()){
      const matches=parts.filter(p=>p.hash===hashes.get(path));
      if(!matches.length) continue;
      let best:{score:number;text:string;start:number}|undefined;
      for(const part of matches){
        const score=terms.filter(t=>part.text.includes(t));
        const i=part.text.indexOf(score.sort((a,b)=>b.length-a.length)[0]??'');
        const offset=Math.min(Math.max(0,i-240),Math.max(0,part.text.length-720));
        const text=part.text.slice(offset,offset+720);
        if((!best||best.score<=score.length) && !present.includes(JSON.stringify(text).slice(1,-1)))
          best={score:score.length,text,start:part.start+offset};
      }
      if(best && (best.score||query.includes(path)||this.sources.size<=2)) selected.push({path,start:best.start,text:best.text});
      if(selected.length>=4) break;
    }
    return selected;
  }
  fork(){
    const next=new SourceCoverage();
    next.records=structuredClone(this.records);
    next.sources=structuredClone(this.sources);
    next.repeats=this.repeats;
    return next;
  }
  reset(){
    this.records.clear();
    this.sources.clear();
    this.repeats=0;
  }
  add(path:string,hash:string,start:number,end:number){
    const previous=this.records.get(path);
    const ranges=previous?.hash===hash?previous.ranges:[];
    const fresh:Span[]=[];
    let offset=start;
    for(const [a,b] of ranges){
      if(a>offset) fresh.push([offset,Math.min(end,a)]);
      offset=Math.max(offset,b);
      if(offset>=end) break;
    }
    if(offset<end) fresh.push([offset,end]);
    const merged:Span[]=[];
    for(const [a,b] of [...ranges,[start,end] as Span].sort((x,y)=>x[0]-y[0])){
      const last=merged.at(-1);
      if(last && last[1]>=a) last[1]=Math.max(last[1],b);
      else merged.push([a,b]);
    }
    this.records.set(path,{hash,ranges:merged});
    this.repeats=fresh.length?0:this.repeats+1;
    return {fresh,merged,repeats:this.repeats};
  }
  compact(content:string,hashes:Map<string,string>){
    let s;
    try{s=JSON.parse(content);}catch{return content;}
    if(s?.kind==='source' && (s.redacted || !s.hash || hashes.get(s.path)!==s.hash)) return 'Версію джерела не підтверджено. Онови читання.';
    if(s?.kind!=='source'||typeof s.text!=='string'||
      !Number.isSafeInteger(s.start)||s.start<0||s.end!==s.start+s.text.length||!s.text.length||!safeCloudText(s.text)) return content;
    const {fresh,merged,repeats}=this.add(s.path,s.hash,s.start,s.end);
    const recent=this.sources.get(s.path)?.filter(p=>p.hash===s.hash && p.start!==s.start)??[];
    this.sources.delete(s.path);
    this.sources.set(s.path,[...recent.slice(-5),{hash:s.hash,start:s.start,text:s.text}]);
    if(this.sources.size>12) this.sources.delete([...this.sources.keys()][0]);
    if(repeats>=3) throw new TaskBudgetStop('Повторне читання тих самих даних без прогресу. Прогрес збережено.','no_progress');
    if(fresh.length===1 && fresh[0][0]===s.start && fresh[0][1]===s.end) return content;
    return JSON.stringify({path:s.path,hash:s.hash,total:s.total,covered:merged,complete:false,
      excerpt:fresh.length?undefined:s.text.slice(0,Math.min(s.text.length,480)),
      fragments:fresh.map(([start,end])=>({start,end,text:s.text.slice(start-s.start,end-s.start)})),
      next:fresh.length?'Наведені лише нові діапазони UTF-16.':'Діапазон передавався в попередньому запиті й може бути поза поточним контекстом. Використай пошук точного фрагмента або виконай наступну дію.'});
  }
}

const part=z.strictObject({draft:z.strictObject({
  edit:z.boolean().optional(),path:z.string().min(1).max(500),part:z.number().int().min(1).max(64),text:z.string().min(1).max(65536),last:z.boolean(),
})});
export type FileDraft={baseHash?:string;ready?:boolean;path:string;part:number;text:string;hash:string;stage:string};
export function appendDraft(value:unknown,stage:string,previous?:FileDraft,hashes?:Map<string,string>){
  const {draft}=part.parse(value);
  const baseHash=previous?.baseHash??(draft.edit?hashes?.get(draft.path):undefined);
  if((draft.edit && !baseHash) || (baseHash && hashes?.get(draft.path)!==baseHash) ||
    (previous && Boolean(previous.baseHash)!==Boolean(baseHash)) || (draft.edit===false && baseHash))
    throw new Error('Версію файла для редагування не підтверджено.');
  if(previous && (previous.stage!==stage||previous.path!==draft.path||previous.hash!==fileHash(previous.text))) throw new Error('Версія чернетки змінилася.');
  if(draft.part!==(previous?.part??0)+1 || (!draft.last && !draft.text.endsWith('\n'))) throw new Error('Порушено послідовність або межу фрагмента.');
  const text=(previous?.text??'')+draft.text;
  if(text.length>131072||text.includes('\0')||/[\uD800-\uDFFF]/u.test(text)||!safeCloudText(text)) throw new Error('Недопустимий вміст чернетки.');
  return {last:draft.last,file:{baseHash,path:draft.path,part:draft.part,text,hash:fileHash(text),stage}};
}
