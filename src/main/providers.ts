import { rememberLimits } from './request-budget';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { CloudProvider, ProviderStatus } from '../contracts';

const provider = z.enum(['openai','gemini']);
const secret = z.string().trim().min(12).max(512).regex(/^[a-zA-Z0-9_.-]+$/u);
const common = {profile:z.string().min(1).max(256),provider};
const request = z.discriminatedUnion('action',[
  z.object({...common,action:z.literal('status')}).strict(),
  z.object({...common,action:z.literal('check')}).strict(),
  z.object({...common,action:z.literal('save'),key:secret}).strict(),
  z.object({...common,action:z.literal('enable'),enabled:z.boolean()}).strict(),
  z.object({...common,action:z.literal('remove')}).strict(),
]);
const record = z.object({...common,key:secret.nullable().optional(),enabled:z.boolean()}).strict();

type Storage = Pick<typeof import('electron').safeStorage,'encryptStringAsync'|'decryptStringAsync'|'isAsyncEncryptionAvailable'>;

export class Providers {
  private pending = new Set<string>();
  private controllers = new Map<string,AbortController>();
  constructor(private directory:string, private storage:Storage, private profile:()=>string,
    private local:()=>boolean, private environment:Partial<Record<CloudProvider,string>>,private transport:typeof fetch = (...args)=>fetch(...args)) {}

  private path(id:CloudProvider) {
    const name = createHash('sha256').update(JSON.stringify([this.profile(),id])).digest('hex');
    return join(this.directory,'credential-' + name + '.bin');
  }

  revision(id:CloudProvider) {
    const path = this.path(id);
    const existing = this.controllers.get(path);
    if (existing) return existing.signal;
    const controller = new AbortController();
    this.controllers.set(path,controller);
    return controller.signal;
  }

  private async read(id:CloudProvider) {
    const profile = this.profile();
    const path = this.path(id);
    if (!existsSync(path)) return {profile,provider:id,enabled:true,key:undefined};
    const result = await this.storage.decryptStringAsync(readFileSync(path));
    const item = record.parse(JSON.parse(result.result));
    if (item.profile !== profile || item.provider !== id || this.profile() !== profile) throw new Error();
    return item;
  }

  async credential(id:CloudProvider) {
    try {
      const state = await this.read(id);
      if (!state.enabled || this.local()) return;
      return state.key === undefined ? this.environment[id] : state.key ?? undefined;
    } catch { throw new Error('Неможливо відкрити захищений ключ. Збережіть його знову.'); }
  }

  async handle(value:unknown):Promise<ProviderStatus> {
    const failure = (error:string):ProviderStatus => ({source:'empty',enabled:false,error});
    const result = request.safeParse(value);
    if (!result.success) return failure('Перевірте формат ключа та параметри запиту.');
    const input = result.data;
    const id = input.provider;
    const path = this.path(id);
    if (input.profile !== this.profile()) return failure('Профіль змінився.');
    if (this.pending.has(path)) return failure('Триває зміна ключа. Спробуйте ще раз.');
    const writing = !['status','check'].includes(input.action);
    if (writing) this.pending.add(path);
    const revision = this.revision(id);
    try {
      let state = input.action === 'save' || input.action === 'remove'
        ? {profile:input.profile,provider:id,key:input.action === 'save' ? input.key : null,enabled:input.action === 'save'}
        : await this.read(id);
      if (input.action === 'save' && existsSync(path)) {
        const previous = await this.read(id).catch(()=>undefined);
        if (previous?.key !== null && previous?.enabled === false) state.enabled=false;
      }
      if (input.action === 'enable') state = {...state,enabled:input.enabled};
      if (writing) {
        if (!await this.storage.isAsyncEncryptionAvailable()) return failure('Захищене сховище недоступне. Зміни не збережено.');
        const bytes = await this.storage.encryptStringAsync(JSON.stringify(state));
        if (this.profile() !== input.profile) return failure('Профіль змінився.');
        const temp = path + '.' + randomUUID();
        try {
          writeFileSync(temp,bytes,{flag:'wx',mode:0o600});
          renameSync(temp,path);
        } finally { if (existsSync(temp)) unlinkSync(temp); }
        this.controllers.get(path)?.abort();
        this.controllers.delete(path);
      }
      const key = state.key === undefined ? this.environment[id] : state.key;
      const status:ProviderStatus = {enabled:state.enabled,source:!key ? 'empty' : state.key ? 'saved' : 'environment'};
      if (this.profile() !== input.profile) return failure('Профіль змінився.');
      if (input.action !== 'check') return status;
      if (!key || !state.enabled) return {...status,error:'Збережіть ключ та увімкніть провайдера.'};
      if (this.local()) return {...status,error:'Для перевірки виберіть гібридний або хмарний режим.'};
      return {...status,...await catalog(id,key,this.transport,revision,()=>this.profile() === input.profile && !this.local())};
    } catch { return failure('Не вдалося відкрити захищене сховище. Спробуйте зберегти ключ знову.'); }
    finally { if (writing) this.pending.delete(path); }
  }
}

async function catalog(id:CloudProvider,key:string,transport:typeof fetch,revision:AbortSignal,allowed:()=>boolean) {
  const signal = AbortSignal.any([revision,AbortSignal.timeout(20000)]);
  const models = new Set<string>();
  const openai = id === 'openai';
  const url = new URL(openai ? 'https://api.openai.com/v1/models' : 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000');
  const headers = new Headers();
  headers.set(openai ? 'Authorization' : 'x-goog-api-key',openai ? 'Bearer ' + key : key);
  try {
    for (let page=0;page<10;page++) {
      if (!allowed() || signal.aborted) throw new Error();
      const response = await transport(url.href,{signal,headers,redirect:'error',credentials:'omit'});
      if (!response.ok) {
        await response.body?.cancel();
        return {error:[400,401,403].includes(response.status) ? 'Перевірте API-ключ і дозволи облікового запису.'
          : response.status === 429 ? 'Вичерпано квоту або перевищено частоту запитів.' : 'Помилка провайдера HTTP ' + response.status};
      }
      const data = await response.json();
      if (!allowed() || signal.aborted) throw new Error();
      const items = openai ? data.data : data.models;
      if (!Array.isArray(items)) throw new Error();
      for (const item of items) {
        if (!openai && !item.supportedGenerationMethods?.includes('generateContent')) continue;
        const name = openai ? item.id : item.name?.replace(/^models\//u,'');
        if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,99}$/iu.test(name) ||
            /(?:embedding|moderation|whisper|audio|realtime|transcribe|tts|image|dall-e|sora|^ft-|^sk-|^AIza)/iu.test(name) || name.includes(key)) continue;
        if(!openai) rememberLimits('gemini',name,item.inputTokenLimit,item.outputTokenLimit);
        models.add(name);
      }
      if (openai || !data.nextPageToken) return models.size ? {models:[...models].sort()} : {error:'У каталозі немає текстових моделей.'};
      url.searchParams.set('pageToken',data.nextPageToken);
    }
  } catch {}
  return {error:'Список моделей недоступний. Перевірте мережу, режим і стан ключа.'};
}
