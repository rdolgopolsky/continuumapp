import type { Providers } from './providers';
import { chatTextProvider, providerModelKey, type ChatProvider, type Settings } from '../contracts';
import { complete as local } from './ollama';
import { redactSecrets } from './workspaces';

export const complete: typeof local = (...args) => local(...args);

const endpoints = {
  openai: 'https://api.openai.com/v1/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
} as const;

type Provider = keyof typeof endpoints;
export function decodePastedImage(raw: string): string {
  const clean = raw.trim().replace(/^data:image\/(?:png|jpeg|webp);base64,/iu, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(clean) || clean.length % 4 !== 0) {
    throw new Error('Непідтримуваний формат зображення з буфера обміну.');
  }
  const buf = Buffer.from(clean, 'base64');
  if (!buf.length || buf.length > 6 * 1024 * 1024) {
    throw new Error('Зображення з буфера обміну перевищує 6 МіБ або порожнє.');
  }
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!isPng && !isJpeg && !isWebp) {
    throw new Error('Непідтримуваний формат зображення з буфера обміну.');
  }
  return buf.toString('base64');
}

export type CloudMessage={role:'user'|'assistant'|'system';content:string;images?:string[]};
export type Route = { json?:boolean; provider: Provider; model: string; text: string; images?:string[]; context?:CloudMessage[] };
const keys = { openai: process.env.CONTINUUM_OPENAI_API_KEY, gemini: process.env.CONTINUUM_GEMINI_API_KEY };
delete process.env.CONTINUUM_OPENAI_API_KEY;
delete process.env.CONTINUUM_GEMINI_API_KEY;

let providers: Providers | undefined;
export function attachProviders(create:(environment:typeof keys)=>Providers) {
  providers = create(keys);
  return providers;
}

export function providerRevision(id:Provider) {
  return providers?.revision(id);
}

export function routeText(settings: Settings, text: string, plain: boolean, choice:ChatProvider='auto'): Route | undefined {
  const explicit = /^\/(openai|gemini)(?=\s|$)(?:\s+(\S+))?(?:\s+([\s\S]+))?$/iu.exec(text.trim());
  if (explicit) return { provider: explicit[1].toLowerCase() as Provider, model: explicit[2] ?? '', text: explicit[3] ?? '' };
  const provider = chatTextProvider(settings,choice);
  if (provider !== 'ollama' && plain && !text.trim().startsWith('/'))
    return { provider, model: settings[providerModelKey(provider)], text };
  return undefined;
}

export function allowText(route: Route, mode: Settings['modelMode'], isPrivate: boolean) {
  if (mode === 'local') throw new Error('Увімкнено режим «Лише локально». Зовнішні запити вимкнено.');
  if (!Object.hasOwn(endpoints, route.provider) || redactSecrets(route.model) !== route.model || !/^[a-z0-9][a-z0-9._-]{0,99}$/iu.test(route.model) || !route.text.trim())
    throw new Error('Вкажіть провайдера, ID моделі та текст запиту.');
  if (isPrivate || route.text.length > 4000 || !safeCloudText(route.text) || route.context?.some(message=>!safeCloudText(message.content)))
    throw new Error('Перевірте приватність, вкладення, секрети й локальні шляхи. Максимум 4000 символів у повідомленні.');
}

export function safeCloudText(text:string) {
  text=text.replaceAll('\r\n','\n');
  return text===redactSecrets(text) && !(
      /(?:["'](?:api[_-]?key|password|secret|token|access_token|private_key|authorization)["']\s*:\s*["'][^"']{4,}|(?<![a-z])[a-z]:[\\/]|\\\\[^\\]+\\|\/(?:home|Users)\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|AIza[\w-]{16,}|\bsk-[\w-]{12,}|[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069])/iu.test(text) || /[\u2028\u2029\u206a-\u206f]/u.test(text));
}

export class ProviderBusy extends Error {
  constructor(readonly status:number){
    super('Провайдер відхилив запит (HTTP '+status+').');
  }
}

export async function cloudText(route: Route, tokens: number, signal: AbortSignal, authorize: () => void,
  transport: typeof fetch = fetch, credential?:string, observe?:import('./request-budget').UsageObserver) {
  const { provider, model, text } = route;
  const revision = providerRevision(provider);
  credential ??= providers ? await providers.credential(provider) : keys[provider];
  if (revision?.aborted) throw new Error('Змінилися налаштування провайдера.');
  if (!credential?.trim()) throw new Error('Для цього провайдера немає активного ключа API. Перевірте налаштування провайдера.');
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(Math.min(480000,Math.max(120000,tokens*35))), ...(revision ? [revision] : [])]);
  const fail = 'Не отримано повної текстової відповіді від провайдера.';
  allowText(route, 'hybrid', false);
  let count=0;
  const messages=[...(route.context??[]),{role:'user',content:text,images:route.images}].map(({role,content,images})=>{
    if(!images?.length) return {role,content};
    if(role!=='user' || (count+=images.length)>6) throw new Error('Перевірте джерело та кількість зображень.');
    return {role,content:[{type:'text',text:content},...images.map(raw=>{
      const data=decodePastedImage(raw);
      const mime=data.startsWith('/9j/')?'jpeg':data.startsWith('iVBOR')?'png':'webp';
      return {type:'image_url',image_url:{url:'data:image/'+mime+';base64,'+data}};
    })]};
  });
  const request = JSON.stringify({ model, messages, stream: true, response_format:route.json?{type:'json_object'}:undefined,
    stream_options: { include_usage: true }, store: provider === 'openai' ? false : undefined,
    ...(provider === 'openai' ? { max_completion_tokens: tokens } : { max_tokens: tokens }) });
  authorize();
  deadline.throwIfAborted();
  observe?.({state:'unknown'});
  const response = await transport(endpoints[provider], {
    method: 'POST', redirect: 'error', signal: deadline,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential.trim() }, body: request,
  }).catch(() => { throw new Error('Помилка мережі або тайм-аут провайдера.'); });
  if (!response.ok || !response.body) {
    observe?.({finish:'http_'+response.status,...(response.status===429?{state:'rejected' as const}:{})});
    await response.body?.cancel().catch(() => undefined);
    const message='Провайдер відхилив запит (HTTP ' + response.status + ').';
    if(response.status===429 || response.status>=500) throw new ProviderBusy(response.status);
    throw new Error(message);
  }
  let content = '', buffer = '', finish = '', done = false, bytes = 0;
  let input: number | undefined, output: number | undefined;
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const part = await reader.read();
      deadline.throwIfAborted();
      authorize();
      bytes += part.value?.byteLength ?? 0;
      if (bytes > 4194304) throw new Error(fail);
      buffer += decoder.decode(part.value, { stream: !part.done });
      const lines = buffer.split(/\r?\n/u);
      buffer = part.done ? '' : lines.pop()!;
      for (const line of lines) {
        if (!line.trim() || line.startsWith(':')) continue;
        if (!line.startsWith('data:') || done) throw new Error(fail);
        const data = line.slice(5).trim();
        if (data === '[DONE]') { done = true; continue; }
        const event = JSON.parse(data);
        if (event.error || !Array.isArray(event.choices) || event.choices.length > 1) throw new Error(fail);
        const choice = event.choices[0];
        if (choice) {
          const delta = choice.delta;
          if (finish || !delta || delta.tool_calls || delta.function_call || delta.refusal || (choice.index ?? 0) !== 0 ||
              (delta.content != null && typeof delta.content !== 'string')) throw new Error(fail);
          content += delta.content ?? '';
          finish = choice.finish_reason ?? '';
        }
        const usage = event.usage;
        if (Number.isSafeInteger(usage?.prompt_tokens) && usage.prompt_tokens >= 0) input = usage.prompt_tokens;
        if (Number.isSafeInteger(usage?.completion_tokens) && usage.completion_tokens >= 0) output = usage.completion_tokens;
        if(usage){
          const details=usage.prompt_tokens_details;
          const cached=details?.cached_tokens;
          const writes=details?.cache_write_tokens;
          const extended=details?.cache_write_tokens_details?.ttl_12h_tokens;
          const reasoning=usage.completion_tokens_details?.reasoning_tokens;
          observe?.({input,output,...(finish?{finish}:{}),
            ...(Number.isSafeInteger(writes)&&writes>=0&&writes+(cached??0)<=(input??-1)?{cacheWrites:writes}:{}),
            ...(Number.isSafeInteger(extended)&&extended>=0&&extended<=writes?{longWrites:extended}:{}),
            ...(Number.isSafeInteger(cached)&&cached>=0&&cached<=(input??-1)?{cached}:{}),
            ...(Number.isSafeInteger(reasoning)&&reasoning>=0&&reasoning<=(output??-1)?{reasoning}:{}),
          });
        }
      }
      if (part.done || done) break;
    }
    if (!done || !['stop','length'].includes(finish) || !content.trim()) throw new Error(fail);
    return { content, input, output, finish };
  } catch {
    throw new Error(fail);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
