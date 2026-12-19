import { expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { Providers } from '../../src/main/providers';
import { attachProviders, cloudText } from '../../src/main/model-gateway';

const key = 'test-only-credential-0001';
const second = 'test-only-credential-0002';
const storage = {
  isAsyncEncryptionAvailable:async()=>true,
  encryptStringAsync:async (text:string)=>Buffer.from(text.split('').reverse().join('')),
  decryptStringAsync:async (bytes:Buffer)=>({result:bytes.toString().split('').reverse().join(''),shouldReEncrypt:false}),
};
const root = () => {
  mkdirSync('continuum-test-data',{recursive:true});
  return mkdtempSync(resolve('continuum-test-data','provider-test-'));
};
const openai = {profile:'test',provider:'openai'} as const;
const gemini = {profile:'test',provider:'gemini'} as const;

it('С6.1 · Сховище ізолює профілі, перевіряє IPC та не повертає ключі', async()=>{
  let profile = 'test';
  const directory = root();
  const vault = new Providers(directory,storage,()=>profile,()=>false,{});
  expect((await vault.handle({...openai,action:'save',key,extra:true})).error).toBeTruthy();
  expect((await vault.handle({...openai,action:'save',provider:'other',key})).error).toBeTruthy();
  expect((await vault.handle({...openai,action:'save',key:'bad'})).error).toBeTruthy();
  expect(await vault.handle({...openai,action:'save',key})).toEqual({source:'saved',enabled:true});
  expect(await vault.credential('gemini')).toBeUndefined();
  profile='other';
  expect(await vault.credential('openai')).toBeUndefined();
  expect((await vault.handle({...openai,action:'remove'})).error).toBeTruthy();
  const blocked = new Providers(directory,{...storage,isAsyncEncryptionAvailable:async()=>false},()=>openai.profile,()=>false,{});
  expect((await blocked.handle({...openai,action:'save',key:second})).error).toBeTruthy();
  expect(await blocked.credential('openai')).toBe(key);
});

it('С6.1 · Каталоги OpenAI і Gemini працюють лише за дозволом та приховують помилки з ключами', async()=>{
  let local = true;
  const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({data:[{id:'gpt-chat'},{id:key},{id:'text-embedding-3'}]}))
    .mockResolvedValueOnce(Response.json({models:[{name:'models/gemini-example',supportedGenerationMethods:['generateContent']},
      {name:'models/other',supportedGenerationMethods:['embedContent']}],nextPageToken:'more'}))
    .mockResolvedValueOnce(Response.json({models:[{name:'models/gemini-next',supportedGenerationMethods:['generateContent']}]}))
    .mockResolvedValueOnce(new Response(key,{status:401})).mockRejectedValueOnce(new Error(key));
  const vault = new Providers(root(),storage,()=>openai.profile,()=>local,{},transport);
  for(const input of [openai,gemini]) await vault.handle({...input,action:'save',key});
  const check = () => vault.handle({...openai,action:'check'});
  expect((await check()).error).toBeTruthy();
  local=false;
  await vault.handle({...openai,action:'enable',enabled:false});
  expect((await check()).error).toBeTruthy();
  expect(transport).not.toHaveBeenCalled();
  expect((await vault.handle({...openai,action:'save',key})).enabled).toBe(false);
  await vault.handle({...openai,action:'enable',enabled:true});
  expect((await check()).models).toEqual(['gpt-chat']);
  expect((await vault.handle({...gemini,action:'check'})).models).toEqual(['gemini-example','gemini-next']);
  expect(transport.mock.calls[0][0]).toBe('https://api.openai.com/v1/models');
  expect(new Headers(transport.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer '+key);
  expect(new Headers(transport.mock.calls[1][1]?.headers).get('x-goog-api-key')).toBe(key);
  expect(String(transport.mock.calls[2][0])).toContain('pageToken=more');
  for(const [url,options] of transport.mock.calls) {
    expect(String(url)).not.toContain(key);
    expect(options?.redirect).toBe('error');
    expect(options?.body).toBeUndefined();
  }
  for(let i=0;i<2;i++){
    const result=await check();
    expect(result.error).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain(key);
  }
});

it('С6.1 · Заміна відкликає активний запит, видалення блокує резервний ключ', async()=>{
  const vault=attachProviders(()=>new Providers(root(),storage,()=>openai.profile,()=>false,{openai:key}));
  const route={provider:'openai' as const,model:'test',text:'Hello'};
  const send=(transport:typeof fetch)=>cloudText(route,20,new AbortController().signal,()=>{},transport);
  await expect(send(async(_,options)=>{
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer '+key);
    await vault.handle({...openai,action:'save',key:second});
    expect(options?.signal?.aborted).toBe(true);
    return new Response('');
  })).rejects.toThrow();
  await send(async(_,options)=>{
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer '+second);
    return new Response('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  await vault.handle({...openai,action:'remove'});
  const never = vi.fn<typeof fetch>();
  await expect(send(never)).rejects.toThrow();
  expect(never).not.toHaveBeenCalled();
});
