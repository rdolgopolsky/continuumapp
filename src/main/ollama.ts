import { z } from 'zod';
import type { Model, Settings } from '../contracts';

export const base = 'http://127.0.0.1:11434';
const tool = z.object({ function: z.object({name: z.string(), arguments: z.record(z.string(), z.unknown())}) });
const chunk = z.object({
  error: z.string().optional(),
  done: z.boolean().optional(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
  eval_duration: z.number().optional(),
  message: z.object({content: z.string().optional(), thinking: z.string().optional(), tool_calls: z.array(tool).optional()}).optional(),
});

const embeddingBase = process.env.CONTINUUM_EMBED_SERVER === '1' ? 'http://127.0.0.1:11735' : base;

export type Tool = z.infer<typeof tool>;
export type ChatInput = {role: string; content: string; images?: string[]; tool_calls?: Tool[]; tool_name?: string};
type Request = { format?: object; tools?: object[]; tokens?: number; thinking?: boolean; context?: number };

export async function api(path: '/api/tags' | '/api/ps' | '/api/embed' | '/api/show', body?: object, signal = AbortSignal.timeout(5000)): Promise<unknown> {
  const response = await fetch(base + path, {redirect:'error', signal, ...(body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})});
  if (!response.ok) throw new Error('Ollama відповіла HTTP ' + response.status);
  return response.json();
}

export async function models(): Promise<Model[]> {
  const result = z.object({models:z.array(z.object({name:z.string(),digest:z.string(),capabilities:z.array(z.string()).optional()}))}).parse(await api('/api/tags'));
  return result.models.filter(model => !model.name.endsWith('-cloud') && !model.name.includes('/'));
}

export async function embeddings(model: string, input: string[], signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(25000);
  const response = await fetch(embeddingBase+'/api/embed',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({model,input,keep_alive:0}),signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
  if (!response.ok) throw new Error('Ollama embeddings HTTP '+response.status);
  const result = z.object({embeddings:z.array(z.array(z.number()))}).parse(await response.json());
  return result.embeddings;
}

export async function embeddingAvailable(model: string) {
  if (embeddingBase === base) return (await models()).some(item => item.name === model || item.name === model+':latest');
  const response = await fetch(embeddingBase+'/api/tags',{redirect:'error',signal:AbortSignal.timeout(2500)});
  if (!response.ok) return false;
  const installed = z.object({models:z.array(z.object({name:z.string()}))}).parse(await response.json());
  return installed.models.some(item => item.name === model || item.name === model+':latest');
}

export interface CompletionResult { content: string; calls: Tool[]; tokens: number; duration: number; promptTokens?: number; doneReason?: string }

export async function complete(settings: Settings, messages: ChatInput[], signal: AbortSignal, emit: (content: string, thinking: string) => void, request: Request = {}): Promise<CompletionResult> {
  const response = await fetch(base + '/api/chat', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(180000)]),
    body:JSON.stringify({model:settings.model,messages,stream:true,think:request.thinking ?? settings.thinking,keep_alive:settings.keepAlive,format:request.format,tools:request.tools,options:{num_ctx:request.context ?? settings.context,num_predict:request.tokens ?? settings.tokens,temperature:settings.temperature}}),
  });
  if (!response.ok || !response.body) throw new Error('Ollama HTTP ' + response.status + '. ' + (await response.text()).slice(0,500));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let calls: Tool[] = [];
  let tokens = 0;
  let promptTokens = 0;
  let duration = 0;
  let doneReason: string | undefined;
  let done = false;
  function consume(line: string) {
    if (!line.trim()) return;
    const item = chunk.parse(JSON.parse(line));
    if (item.error) throw new Error(item.error);
    const text = item.message?.content ?? '';
    const thinking = item.message?.thinking ?? '';
    content += text;
    if (item.message?.tool_calls) calls = calls.concat(item.message.tool_calls);
    if (text || thinking) emit(text, thinking);
    if (item.done) {
      tokens = item.eval_count ?? 0;
      promptTokens = item.prompt_eval_count ?? 0;
      duration = item.eval_duration ?? 0;
      doneReason = item.done_reason;
      done = true;
    }
  }
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      buffer += decoder.decode(part.value,{stream:true});
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(consume);
    }
    consume(buffer + decoder.decode());
    if (!done) throw new Error('Ollama перервала потік відповіді.');
    return { content, calls, tokens, promptTokens, duration, doneReason };
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

