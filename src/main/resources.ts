import { cpus, freemem, totalmem } from 'node:os';
import { z } from 'zod';
import { api, models } from './ollama';
import type { Metrics } from '../contracts';

function snapshot() {
  return cpus().reduce((sum,{times}) => ({idle:sum.idle+times.idle,total:sum.total+Object.values(times).reduce((total,value) => total+value,0)}),{idle:0,total:0});
}

let previous = snapshot();
export function localResources() {
  const current = snapshot();
  const total = current.total - previous.total;
  const idle = current.idle - previous.idle;
  previous = current;
  return {cpu:total > 0 ? Math.max(0,Math.min(100,100*(1-idle/total))) : null,ram:totalmem()-freemem(),ramTotal:totalmem()};
}

export async function metrics(): Promise<Metrics> {
  const local = localResources();
  try {
    const [installed, response] = await Promise.all([models(),api('/api/ps')]);
    const active = z.object({models:z.array(z.object({name:z.string(),size_vram:z.number().optional()}))}).parse(response).models;
    const values = active.flatMap(model => model.size_vram === undefined ? [] : [model.size_vram]);
    return {...local,vram:values.length ? values.reduce((sum,value) => sum+value,0) : null,running:active.map(model => model.name),models:installed,online:true};
  } catch {
    return {...local,vram:null,running:[],models:[],online:false};
  }
}

