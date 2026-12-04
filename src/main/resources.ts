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

export interface ResourceSnapshot {
  cpu: number | null;
  ramUsedMb: number;
  ramTotalMb: number;
  ramFreeMb: number;
  vramUsedMb: number | null;
  modelSizeMb: number | null;
  cpuOffloadBytes: number | null;
  activeContextLength: number | null;
  runningModels: string[];
  vramSource: 'ollama_ps' | 'unavailable';
  vramAdvisory: string | null;
  online: boolean;
}

const psSchema = z.object({
  models: z.array(z.object({
    name: z.string(),
    size: z.number().optional(),
    size_vram: z.number().optional(),
    context_length: z.number().optional(),
  })),
});

export async function inspectResourceSnapshot(signal?: AbortSignal): Promise<ResourceSnapshot> {
  const local = localResources();
  const ramTotalMb = Math.round(local.ramTotal / (1024 * 1024));
  const ramUsedMb = Math.round(local.ram / (1024 * 1024));
  const ramFreeMb = Math.max(0, ramTotalMb - ramUsedMb);
  try {
    const reqSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(1200)]) : AbortSignal.timeout(1200);
    const response = await api('/api/ps', undefined, reqSignal);
    const active = psSchema.parse(response).models;
    const vramValues = active.flatMap(model => (typeof model.size_vram === 'number' && Number.isFinite(model.size_vram) ? [model.size_vram] : []));
    const sizeValues = active.flatMap(model => (typeof model.size === 'number' && Number.isFinite(model.size) ? [model.size] : []));
    const ctxValues = active.flatMap(model => (typeof model.context_length === 'number' && Number.isFinite(model.context_length) ? [model.context_length] : []));
    const totalVramBytes = vramValues.length > 0 ? vramValues.reduce((sum, value) => sum + value, 0) : null;
    const totalSizeBytes = sizeValues.length > 0 ? sizeValues.reduce((sum, value) => sum + value, 0) : null;
    const cpuOffloadBytes = totalVramBytes !== null && totalSizeBytes !== null ? Math.max(0, totalSizeBytes - totalVramBytes) : null;
    const vramUsedMb = totalVramBytes !== null ? Math.round(totalVramBytes / (1024 * 1024)) : null;
    const modelSizeMb = totalSizeBytes !== null ? Math.round(totalSizeBytes / (1024 * 1024)) : null;
    const activeContextLength = ctxValues.length > 0 ? Math.max(...ctxValues) : null;
    const vramSource = vramUsedMb !== null ? 'ollama_ps' : 'unavailable';
    const vramAdvisory = vramSource === 'unavailable'
      ? 'Надійне живе вимірювання VRAM недоступне (модель не завантажена в Ollama або /api/ps не повернув size_vram). Застосовано консервативні профілі.'
      : cpuOffloadBytes !== null && cpuOffloadBytes > 64 * 1024 * 1024
        ? `Виявлено частковий CPU offload (${Math.round(cpuOffloadBytes / (1024 * 1024))} МБ поза VRAM). Бюджет VRAM у налаштуваннях є програмним орієнтиром.`
        : null;
    return {
      cpu: local.cpu,
      ramUsedMb,
      ramTotalMb,
      ramFreeMb,
      vramUsedMb,
      modelSizeMb,
      cpuOffloadBytes,
      activeContextLength,
      runningModels: active.map(model => model.name),
      vramSource,
      vramAdvisory,
      online: true,
    };
  } catch {
    return {
      cpu: local.cpu,
      ramUsedMb,
      ramTotalMb,
      ramFreeMb,
      vramUsedMb: null,
      modelSizeMb: null,
      cpuOffloadBytes: null,
      activeContextLength: null,
      runningModels: [],
      vramSource: 'unavailable',
      vramAdvisory: 'Ollama /api/ps недоступний для живого вимірювання VRAM. Застосовано консервативні профілі.',
      online: false,
    };
  }
}

export async function metrics(): Promise<Metrics> {
  const local = localResources();
  try {
    const [installed, response] = await Promise.all([models(),api('/api/ps')]);
    const active = psSchema.parse(response).models;
    const values = active.flatMap(model => model.size_vram === undefined ? [] : [model.size_vram]);
    const vram = values.length ? values.reduce((sum,value) => sum+value,0) : null;
    const vramSource: 'ollama_ps' | 'unavailable' = vram !== null ? 'ollama_ps' : 'unavailable';
    const vramAdvisory = vramSource === 'unavailable'
      ? 'Живий замір VRAM доступний після завантаження моделі в Ollama (/api/ps). Ліміт VRAM у Continuum є програмним орієнтиром.'
      : null;
    return {...local,vram,vramTotal:null,vramSource,vramAdvisory,running:active.map(model => model.name),models:installed,online:true};
  } catch {
    return {...local,vram:null,vramTotal:null,vramSource:'unavailable',vramAdvisory:'Ollama офлайн: вимірювання VRAM недоступне.',running:[],models:[],online:false};
  }
}

