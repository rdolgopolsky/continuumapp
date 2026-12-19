import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { fullWorkspacePermissions } from '../../src/contracts';
import { Store } from '../../src/main/database';
import { _electron, expect, test } from '@playwright/test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isolatedWorkspace } from '../isolated-workspace';

test('С6.1 · Electron зберігає, замінює та видаляє захищений ключ після перезапуску', async()=>{
  test.setTimeout(100000);
  const fixture = isolatedWorkspace('qwen3.5:9b');
  const launch = async () => _electron.launch({args:['.','--user-data-dir='+fixture.profile],
    env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'',CONTINUUM_GEMINI_API_KEY:''}});
  const key = 'synthetic-credential-123456';
  for(const restart of [false,true]){
    const app=await launch();
    try {
      expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
      const page=await app.firstWindow();
      await page.getByTestId('sidebar').getByRole('button',{name:'Налаштування',exact:true}).click();
      await page.getByRole('tab',{name:'Моделі та продуктивність'}).click();
      const card=page.getByRole('region',{name:'OpenAI',exact:true});
      const field=card.getByLabel('API-ключ OpenAI');
      await expect(field).toHaveAttribute('type','password');
      await expect(field).toHaveValue('');
      if(!restart){
        await field.fill(key);
        await card.getByText('Зберегти ключ').click();
        await expect(card.getByText('Замінити ключ')).toBeVisible();
        await expect(field).toHaveValue('');
        await expect(card.getByText('Перевірити підключення')).toBeDisabled();
        await expect(page.getByRole('region',{name:'Gemini',exact:true})).toContainText('Ключ не задано');
        await field.fill(key+'-new');
        await card.getByText('Замінити ключ').click();
        await card.getByText('Вимкнути',{exact:true}).click();
        await expect(card.getByText('Увімкнути',{exact:true})).toBeVisible();
        const files=readdirSync(fixture.profile).filter(name=>name.startsWith('credential-'));
        expect(files).toHaveLength(1);
        expect(readFileSync(join(fixture.profile,files[0])).includes(Buffer.from(key))).toBe(false);
      } else {
        await card.getByText('Увімкнути',{exact:true}).click();
        await app.evaluate(()=>{
          const original=globalThis.fetch;
          globalThis.fetch=async(url,options)=>{
            if (!String(url).startsWith('https://')) return original(url,options);
            if (String(url)!=='https://api.openai.com/v1/models' ||
                new Headers(options?.headers).get('Authorization')!=='Bearer synthetic-credential-123456-new') throw new Error('Unexpected request');
            return Response.json({data:[{id:'example-chat'}]});
          };
        });
        await page.getByLabel('Обробка запитів',{exact:true}).selectOption('hybrid');
        await card.getByText('Перевірити підключення').click();
        await expect(card.getByRole('status')).toHaveText('Підключено');
        await card.getByRole('combobox').selectOption('example-chat');
        await expect.poll(async()=>page.evaluate(async()=> (await window.continuum.state()).settings.openaiModel)).toBe('example-chat');
        await card.getByText('Видалити ключ').click();
        await card.getByText('Підтвердити видалення').click();
        await expect(card).toContainText('Ключ не задано');
      }
      expect(JSON.stringify(await page.evaluate(()=>window.continuum.state()))).not.toContain(key);
    } finally {await app.close();}
  }
});

test('С6.2 · Діалог OpenAI → Gemini передає лише підтверджені пари через Electron', async()=>{
  const fixture = isolatedWorkspace('qwen3.5:9b');
  const app = await _electron.launch({args:['.','--user-data-dir='+fixture.profile],
    env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'synthetic-openai',CONTINUUM_GEMINI_API_KEY:'synthetic-gemini'}});
  try {
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
    await app.evaluate(({dialog})=>{
      const original = globalThis.fetch;
      const approvals:string[] = [];
      dialog.showMessageBox = async (...args:unknown[])=>{
        const prompt = args.at(-1) as {title:string;detail:string};
        if(prompt.title!=='Передати цей текст зовнішній моделі?') throw Error('Unexpected prompt');
        approvals.push(prompt.detail);
        return {response:1,checkboxChecked:false};
      };
      globalThis.fetch=async(url,options)=>{
        if(!String(url).startsWith('https://')) return original(url,options);
        const {messages,model}=JSON.parse(String(options?.body));
        const first=String(url)==='https://api.openai.com/v1/chat/completions';
        const value=first?'alpha':'beta';
        const expected=first?[{role:'user',content:'alpha'}]:[{role:'user',content:'alpha'},{role:'assistant',content:'verified-alpha'},{role:'user',content:'beta'}];
        if((!first && String(url)!=='https://generativelanguage.googleapis.com/v1beta/openai/chat/completions') ||
          approvals.shift()!==(first?value:'Ви\nalpha\n\nContinuum\nverified-alpha\n\nВи\nbeta') || model!=='example-chat' ||
          JSON.stringify(messages)!==JSON.stringify(expected)) throw Error('Unexpected payload');
        const event={choices:[{delta:{content:'verified-'+value},finish_reason:'stop'}]};
        return new Response('data: '+JSON.stringify(event)+'\n\ndata: [DONE]\n\n');
      };
    });
    const page=await app.firstWindow();
    await page.getByTestId('sidebar').waitFor();
    for(const modelMode of ['hybrid','cloud'] as const){
      await page.evaluate(async mode=>{
        const {settings}=await window.continuum.state();
        await window.continuum.settings({...settings,modelMode:mode,cloudProvider:'gemini',geminiModel:'example-chat',openaiModel:'example-chat'});
      },modelMode);
      const first=modelMode==='hybrid';
      const picker=page.getByLabel('Провайдер чату',{exact:true});
      await picker.selectOption(first?'openai':'gemini');
      await expect(picker).toHaveValue(first?'openai':'gemini');
      await page.getByRole('textbox',{name:'Повідомлення',exact:true}).fill(first?'alpha':'beta');
      await page.getByRole('button',{name:'Надіслати',exact:true}).click();
      await expect(page.getByText(first?'verified-alpha':'verified-beta',{exact:true}).first()).toBeVisible();
      await expect(picker).toHaveValue(first?'openai':'gemini');
      await expect.poll(()=>page.evaluate(async()=> (await window.continuum.state()).chats.find(item=>item.title==='alpha')?.provider)).toBe(first?'openai':'gemini');
    }
  } finally {await app.close();}
});

test('С6.1 · Окремі моделі OpenAI та Gemini після перезапуску й перемикання в чаті',async()=>{
  test.setTimeout(90000);
  const fixture=isolatedWorkspace('qwen3.5:9b');
  for(const restart of [false,true]){
    const app=await _electron.launch({args:['.','--user-data-dir='+fixture.profile],
      env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'synthetic-openai',CONTINUUM_GEMINI_API_KEY:'synthetic-gemini'}});
    try {
      expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
      await app.evaluate(()=>{
        const original=globalThis.fetch;
        globalThis.fetch=async(url,options)=>{
          if (!String(url).startsWith('https://')) return original(url,options);
          if(String(url)==='https://api.openai.com/v1/models') return Response.json({data:[{id:'open-a'},{id:'open-b'}]});
          if(String(url).startsWith('https://generativelanguage.googleapis.com/v1beta/models?'))
            return Response.json({models:[{name:'models/gem-a',supportedGenerationMethods:['generateContent']}]});
          throw Error('Unexpected request');
        };
      });
      const page=await app.firstWindow();
      const sidebar=page.getByTestId('sidebar');
      await sidebar.getByRole('button',{name:'Налаштування',exact:true}).click();
      await page.getByRole('tab',{name:'Моделі та продуктивність'}).click();
      if(!restart) await page.getByLabel('Обробка запитів',{exact:true}).selectOption('hybrid');
      for(const [title,model] of [['Gemini','gem-a'],['OpenAI','open-a']]){
        const card=page.getByRole('region',{name:title,exact:true});
        if(!restart){
          await card.getByText('Перевірити підключення').click();
          await card.getByRole('combobox').selectOption(model);
        }
        await expect(card.getByRole('combobox')).toHaveValue(restart && title==='OpenAI'?'open-b':model);
      }
      await expect(page.getByRole('region',{name:'Gemini',exact:true}).getByRole('combobox')).toHaveValue('gem-a');
      await sidebar.getByRole('button',{name:'Новий чат',exact:true}).first().click();
      const picker=page.getByLabel('Провайдер чату',{exact:true});
      const model=page.getByLabel('Хмарна модель',{exact:true});
      await picker.selectOption('openai');
      if(!restart){
        await page.getByLabel('Оновити список моделей',{exact:true}).click();
        await model.selectOption('open-b');
      }
      await expect(model).toHaveValue('open-b');
      await picker.selectOption('ollama');
      await expect(model).toHaveCount(0);
      await picker.selectOption('gemini');
      await expect(model).toHaveValue('gem-a');
      await expect.poll(()=>page.evaluate(async()=> (await window.continuum.state()).settings.openaiModel)).toBe('open-b');
      if(restart){
        await sidebar.getByRole('button',{name:'Налаштування',exact:true}).click();
        await page.getByRole('tab',{name:'Моделі та продуктивність'}).click();
        await page.getByLabel('Обробка запитів',{exact:true}).selectOption('local');
        await sidebar.getByRole('button',{name:'Новий чат',exact:true}).first().click();
        await expect(picker).toHaveCount(0);
      }
    } finally {await app.close();}
  }
});

test('С6.2 · Галочка без першого діалогу, відкликання, HTTP 429 та часткова відповідь',async()=>{
  const fixture=isolatedWorkspace('qwen3.5:9b');
  const app=await _electron.launch({args:['.','--user-data-dir='+fixture.profile],
    env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'synthetic-openai',CONTINUUM_GEMINI_API_KEY:''}});
  try {
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
    await app.evaluate(({dialog})=>{
      const original=globalThis.fetch;
      let approvals=0;
      dialog.showMessageBox=async(...args:unknown[])=>{
        const prompt=args.at(-1) as {title:string};
        if(!prompt.title.includes('Передати цей текст')) throw Error('Unexpected prompt');
        approvals++;
        return {response:1,checkboxChecked:false};
      };
      globalThis.fetch=async(url,options)=>{
        if(!String(url).startsWith('https://')) return original(url,options);
        if(String(url)!=='https://api.openai.com/v1/chat/completions') throw Error('Unexpected request');
        const text=JSON.parse(String(options?.body)).messages.at(-1).content;
        if(text==='limited') return new Response('',{status:429});
        const event={choices:[{delta:{content:'reply-'+text+'-'+approvals},finish_reason:text==='cut'?'length':'stop'}]};
        return new Response('data: '+JSON.stringify(event)+'\n\ndata: [DONE]\n\n');
      };
    });
    const page=await app.firstWindow();
    await page.getByTestId('sidebar').waitFor();
    await page.evaluate(async()=>{
      const {settings}=await window.continuum.state();
      await window.continuum.settings({...settings,modelMode:'hybrid',openaiModel:'fixture',geminiModel:'other'});
    });
    const picker=page.getByLabel('Провайдер чату',{exact:true});
    await picker.selectOption('openai');
    const consent=page.getByRole('checkbox',{name:/Без підтверджень/});
    await expect(consent).not.toBeChecked();
    await consent.check();
    const send=async(text:string)=>{
      await page.getByRole('textbox',{name:'Повідомлення',exact:true}).fill(text);
      await page.getByRole('button',{name:'Надіслати',exact:true}).click();
    };
    await send('one');
    await expect(page.getByText('reply-one-0',{exact:true})).toBeVisible();
    await expect(consent).toBeChecked();
    await send('limited');
    await expect(page.getByText('Провайдер відхилив запит (HTTP 429).',{exact:true})).toBeVisible();
    await expect(page.getByText(/Часткову відповідь збережено/)).toHaveCount(0);
    await expect(page.getByTestId('continue-response-btn')).toHaveCount(0);
    await send('two');
    await expect(page.getByText('reply-two-0',{exact:true})).toBeVisible();
    await consent.uncheck();
    await send('cut');
    await expect(page.getByText('reply-cut-1',{exact:true})).toBeVisible();
    await expect(page.getByText(/Часткову відповідь збережено/)).toBeVisible();
    await consent.check();
    await picker.selectOption('gemini');
    await expect(consent).not.toBeChecked();
  } finally {await app.close();}
});

test('С6.2 · Вкладення зі скріпки, пам’ять і двоетапний агент без діалогів у Electron',async()=>{
  const fixture=isolatedWorkspace();
  const app=await _electron.launch({args:['.','--user-data-dir='+fixture.profile],
    env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'synthetic-openai',CONTINUUM_GEMINI_API_KEY:''}});
  try {
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
    await app.evaluate(({dialog},file)=>{
      const original=globalThis.fetch;
      let count=0;
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
      dialog.showMessageBox=async()=>{throw Error('Unexpected confirmation');};
      globalThis.fetch=async(url,options)=>{
        if(!String(url).startsWith('https://')) return original(url,options);
        if(String(url)!=='https://api.openai.com/v1/chat/completions') throw Error('Unexpected request');
        const {messages}=JSON.parse(String(options?.body));
        const body=JSON.stringify(messages);
        const last=messages.at(-1).content;
        if(body.includes('continuum-test-data') || (count<3 && !body.includes('route.ts'))) throw Error('Wrong file scope');
        count++;
        let content='';
        if(count===1 && body.includes('SkyHarbor') && !body.includes('violet') && last==='Aurora direct') content='DIRECT_OK';
        if(count===2 && !body.includes('SkyHarbor') && body.includes('violet') && last==='Aurora agent')
          content=JSON.stringify({steps:[{tool:'lines',file:1,start:1,end:1},{tool:'count',file:1}]});
        if(count===3 && body.includes('SkyHarbor') && body.includes('violet') && body.includes('words')) content='AGENT_OK';
        if(count===4 && last[0]?.text==='Image test' && last[1]?.image_url?.url.startsWith('data:image/png;base64,') && !body.includes('SkyHarbor')) content='IMAGE_OK';
        if(!content) throw Error('Context mismatch');
        const event={choices:[{delta:{content},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:30}};
        return new Response('data: '+JSON.stringify(event)+'\n\ndata: [DONE]\n\n');
      };
    },join(fixture.files,'route.ts'));
    const page=await app.firstWindow();
    await page.getByTestId('sidebar').waitFor();
    await page.evaluate(async()=>{
      const {settings}=await window.continuum.state();
      await window.continuum.settings({...settings,modelMode:'hybrid',openaiModel:'fixture'});
      await window.continuum.addMemory({kind:'Семантична',workspace:'',text:'Aurora violet'});
    });
    await page.getByLabel('Провайдер чату',{exact:true}).selectOption('openai');
    const attach=async(prompt:string)=>{
      await page.getByRole('button',{name:'Додати вкладення'}).click();
      await expect(page.getByText(/Вибрані текстові файли/)).toBeVisible();
      await page.getByRole('checkbox',{name:/Без підтверджень/}).check();
      if(prompt==='Aurora agent') await page.getByRole('checkbox',{name:/Аналіз вкладень/}).check();
      await page.getByRole('textbox',{name:'Повідомлення',exact:true}).fill(prompt);
      await page.getByRole('button',{name:'Надіслати',exact:true}).click();
    };
    await attach('Aurora direct');
    await expect(page.getByText('DIRECT_OK',{exact:true})).toBeVisible();
    await expect(page.locator('.chat-provider__options')).not.toContainText(/токен|бюджет/i);
    await expect(page.locator('.chat-provider__options select')).toHaveCount(0);
    await page.locator('.chat-provider__options summary').click();
    await page.getByRole('checkbox',{name:/Мої записи пам’яті/}).check();
    await expect(page.getByRole('checkbox',{name:/Без підтверджень/})).toBeChecked();
    await attach('Aurora agent');
    await expect(page.getByText('AGENT_OK',{exact:true})).toBeVisible();
    await expect(page.getByText('Перевірені результати інструментів')).toBeVisible();
    const last=await page.evaluate(async()=>{
      const chat=(await window.continuum.state()).chats.find(c=>c.title==='Aurora direct')!;
      return (await window.continuum.runs(chat.id)).at(-1);
    });
    expect(last).toMatchObject({status:'completed',modelCalls:2,gateway:{files:1,steps:2,memories:1,input:200,output:60}});
    await page.evaluate(async()=>{
      const state=await window.continuum.state();
      const chat=state.chats.find(c=>c.title==='Aurora direct')!.id;
      const context={history:true,memory:false,agent:false};
      const session=await window.continuum.grantCloudSession!({profile:state.profile,chat,provider:'openai',model:'fixture',context});
      const image=document.createElement('canvas').toDataURL();
      await window.continuum.send({chat,cloudSession:session,cloudContext:context,text:'Image test',images:[image],attachments:[]});
    });
    await expect(page.getByText('IMAGE_OK',{exact:true})).toBeVisible();
  } finally {await app.close();}
});

test('С6.3 · Проєкт у Electron, пам’ять, навички й обидва провайдери',async()=>{
  const fixture=isolatedWorkspace();
  const db=new Store(join(fixture.profile,'continuum.sqlite'));
  const projectId=randomUUID();
  try{
    const chat=db.item('chats',fixture.chat);
    const space=db.item('workspaces',chat.workspace);
    db.put('workspaces',{...space,mode:'full',permissions:fullWorkspacePermissions(true)});
    db.put('projects',{id:projectId,profileId:db.profile,name:'Orbit63',description:'',instructions:'',createdAt:1,updatedAt:1,
      memoryScope:'project_only',defaultMemoryPolicy:'normal',defaultPermissionPreset:'full',workspaceIds:[space.id],primaryWorkspaceId:space.id,skillIds:[]});
    db.put('chats',{...chat,projectId,permissionPolicy:{preset:'full',updatedAt:1}});
    db.settings({...db.settings(),modelMode:'hybrid',openaiModel:'first',geminiModel:'second'});
  }finally{db.db.close();}
  const app=await _electron.launch({args:['.','--user-data-dir='+fixture.profile],
    env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'synthetic-openai',CONTINUUM_GEMINI_API_KEY:'synthetic-gemini'}});
  try{
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
    await app.evaluate(({dialog})=>{
      dialog.showMessageBox=async()=>{throw Error('Unexpected confirmation');};
      const original=globalThis.fetch;
      globalThis.fetch=async(url,options)=>{
        if(!String(url).startsWith('https://')) return original(url,options);
        const {model,messages}=JSON.parse(String(options?.body));
        const first=model==='first';
        const payload=JSON.stringify(messages);
        if(!payload.includes('НАВИЧКА: $bem-methodology') || (first?!payload.includes('Orbit cobalt'):!payload.includes('<h1>Orbit</h1>'))) throw Error('Unexpected context');
        const file=first?{path:'index.html',text:'<h1>Orbit</h1>'}:{path:'index.html',edits:[{target:'Orbit',replacement:'Moon'}]};
        const done=messages.some((m:{content:string})=>m.content.includes('Інструмент workspace_'));
        const content=JSON.stringify(done?{answer:'OK'}:{calls:[{name:first?'workspace_create_file':'workspace_apply_patch',arguments:file}]});
        const event={choices:[{delta:{content},finish_reason:'stop'}]};
        return new Response('data: '+JSON.stringify(event)+'\n\ndata: [DONE]\n\n');
      };
    });
    const page=await app.firstWindow();
    await page.getByRole('navigation').getByRole('button',{name:'Пам’ять',exact:true}).click();
    await page.getByLabel('Де зберегти запис').selectOption(projectId);
    await page.getByLabel('Запис пам’яті',{exact:true}).fill('Orbit cobalt');
    await page.getByRole('button',{name:'Зберегти в пам’яті'}).click();
    await expect(page.getByLabel('Запис пам’яті',{exact:true})).toHaveValue('');
    await page.getByTestId('sidebar').getByText(fixture.title,{exact:true}).click();
    for(const provider of ['openai','gemini']){
      await page.getByLabel('Провайдер чату',{exact:true}).selectOption(provider);
      const consent=page.getByRole('checkbox',{name:/Без підтверджень/});
      await expect(consent).not.toBeChecked();
      await consent.check();
      if(provider==='openai'){
        await page.locator('.chat-provider__options summary').click();
        await page.getByRole('checkbox',{name:/Мої записи пам/}).check();
      }
      const verb=provider==='openai'?'Створи':'Онови';
      await page.getByRole('textbox',{name:'Повідомлення',exact:true}).fill(verb+' index.html Orbit $bem-methodology');
      await page.getByRole('button',{name:'Надіслати',exact:true}).click();
      await expect(page.getByText(/Перевірено на диску/)).toHaveCount(provider==='openai'?1:2);
      expect(readFileSync(join(fixture.files,'index.html'),'utf8')).toBe(provider==='openai'?'<h1>Orbit</h1>':'<h1>Moon</h1>');
    }
  }finally{await app.close();}
});

test('С6.4 · Сервер, дозволена вкладка та зупинка процесу в проєктному чаті Electron',async()=>{
  test.setTimeout(90000);
  const fixture=isolatedWorkspace();
  const listener=createServer();
  await new Promise<void>(resolve=>listener.listen(0,'127.0.0.1',resolve));
  const address=listener.address();
  await new Promise<void>(resolve=>listener.close(()=>resolve()));
  if(!address || typeof address==='string') throw Error('Немає порту');
  const origin='http://127.0.0.1:'+address.port;
  writeFileSync(join(fixture.files,'preview.cjs'),"const s=require('node:http').createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<button id=day>Orbit64</button>')});s.listen("+address.port+",'127.0.0.1');setTimeout(()=>s.close(),50000)");
  const db=new Store(join(fixture.profile,'continuum.sqlite'));
  try{
    const chat=db.item('chats',fixture.chat);
    const space=db.item('workspaces',chat.workspace);
    db.put('workspaces',{...space,mode:'full',permissions:fullWorkspacePermissions(true)});
    const project=db.put('projects',{id:randomUUID(),profileId:db.profile,name:'Orbit64',description:'',instructions:'',createdAt:1,updatedAt:1,
      memoryScope:'project_only',defaultMemoryPolicy:'normal',defaultPermissionPreset:'full',workspaceIds:[space.id],skillIds:[]});
    db.put('chats',{...chat,provider:'gemini',browserOrigins:[origin],projectId:project.id,permissionPolicy:{preset:'full',updatedAt:1}});
    db.settings({...db.settings(),modelMode:'hybrid',geminiModel:'second',maxTaskTokens:48000});
  }finally{db.db.close();}
  const app=await _electron.launch({args:['.','--user-data-dir='+fixture.profile],env:{...process.env,CONTINUUM_DATA_DIR:fixture.profile,CONTINUUM_OPENAI_API_KEY:'',CONTINUUM_GEMINI_API_KEY:'synthetic-gemini'}});
  try{
    expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(fixture.profile);
    await app.evaluate(({dialog},origin)=>{
      dialog.showMessageBox=async()=>{throw Error('Unexpected prompt');};
      let phase=0;
      let id='';
      const original=globalThis.fetch;
      globalThis.fetch=async(url,options)=>{
        if(!String(url).startsWith('https://')) return original(url,options);
        const {messages}=JSON.parse(String(options?.body));
        const call=(name:string,args:object)=>({calls:[{name,arguments:args}]});
        if(phase===1){
          const data=messages.find((m:{content:string})=>m.content.startsWith('Інструмент process_start\n'));
          id=JSON.parse(data.content.split('\n')[1]).id;
          await new Promise(resolve=>setTimeout(resolve,700));
        }
        const value=[
          call('process_start',{executable:'node',args:['preview.cjs'],cwd:'.'}),
          call('browser_tab',{action:'go',url:origin}),
          call('browser_tab',{action:'inspect',selector:'#day'}),
          call('process_stop',{id}),
          {answer:JSON.stringify(messages).includes('Orbit64')?'Підтверджено Orbit64':'Немає даних'},
        ][phase++];
        return new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(value)},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
      };
    },origin);
    const page=await app.firstWindow();
    await page.getByTestId('sidebar').getByText(fixture.title,{exact:true}).click();
    await page.getByRole('checkbox',{name:/Без підтверджень/}).check();
    await page.getByRole('textbox',{name:'Повідомлення',exact:true}).fill('Виконай process_start node preview.cjs. Через browser_tab відкрий '+origin+' та оглянь #day. Після цього process_stop. Повідом текст кнопки. Без змін файлів.');
    await page.getByRole('button',{name:'Надіслати',exact:true}).click();
    await expect.poll(()=>page.evaluate(async id=>(await window.continuum.runs(id)).at(-1)?.status,fixture.chat),{timeout:30000}).toMatch(/completed|failed/);
    const result=await page.evaluate(async id=>(await window.continuum.runs(id)).at(-1)!,fixture.chat);
    expect(result.status,JSON.stringify([result.error,result.operations.map(o=>[o.tool,o.status,o.error])])).toBe('completed');
    expect(result.operations.filter(o=>o.status==='completed' && /^(process_|browser_)/.test(o.tool)).map(o=>o.tool)).toEqual(['process_start','browser_tab','browser_tab','process_stop']);
    await expect(page.getByText('Підтверджено Orbit64',{exact:true})).toBeVisible();
  }finally{await app.close();}
});
