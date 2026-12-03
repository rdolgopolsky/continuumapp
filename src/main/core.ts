import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, lstatSync } from 'node:fs';
import { join, extname, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { memoryKinds, modes, settingsSchema, taskGrantSchema, workspacePermissionsSchema } from '../contracts';
import type { ActivityEvent, CycleReport, PlanEvent, State, StreamEvent, WorkspacePermissions } from '../contracts';
import { BrowserService } from './browser';
import { Store } from './database';
import { addMemory, retrieve } from './memory';
import { metrics } from './resources';
import { Runtime } from './runtime';
import { command, execute, ProcessManager } from './terminal';
import { deletedRevisions, hasPermission, makeDirectory, pickWorkspace, projectPath, readText, restore, save, search, tree } from './workspaces';

const id = z.string().uuid();
const path = z.string().max(1000);
const location = z.object({id,path});
const noArg = z.undefined();
const taskActions = z.enum(['git-status','git-diff','git-log','npm-build','npm-test','npm-dev','node-check']);

export interface Host {
  directory: string;
  publish(channel:'state-event'|'stream-event'|'activity-event'|'plan-event',value:State|StreamEvent|ActivityEvent|PlanEvent):void;
  notify(text:string):void;
  clearNotifications():void;
  setAutoStart?(enabled:boolean):void;
  getAutoStart?():boolean;
  createDesktopShortcut?():string;
  confirm(title:string,label:string,detail:string):Promise<boolean>;
  pick(kind:'folder'|'files'):Promise<string[]>;
  directPaths?:boolean;
  exportFile(filename:string,content:string):Promise<boolean|{filename:string;content:string}>;
}

export function createCore(host:Host) {
  const directory = host.directory;
  mkdirSync(directory,{recursive:true});
  const lock = new DatabaseSync(join(directory,'instance.sqlite'));
  let store: Store;
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
    store = new Store(join(directory,'continuum.sqlite'));
  } catch (error) {
    lock.close();
    if (error instanceof Error && /locked/u.test(error.message)) throw new Error('Continuum уже працює з цією базою. Закрийте інший екземпляр.');
    throw error;
  }
  let browser = new BrowserService(join(directory,'browser',store.profile));
  const selectedAttachments = new Set<string>();
  let foreground = new AbortController();
  const processManager = new ProcessManager(changed);
  const runtime = new Runtime(
    store,
    event => host.publish('stream-event',event),
    changed,
    host.notify,
    async (path,text) => {
      return host.confirm('Запит агента на запис',path,text.length > 4000 ? text.slice(0,4000)+'\n… ('+text.length+' символів)' : text);
    },
    event => host.publish('activity-event',event),
    processManager,
    (title,label,detail) => host.confirm(title,label,detail),
    event => host.publish('plan-event',event),
  );

  function state(): State {
    const log = store.journal();
    const byKind = (kind:string) => log.filter(item => item.kind === kind);
    const points = byKind('generation.metrics').map(item => JSON.parse(item.body) as {tokens:number;duration:number});
    const tokens = points.reduce((sum,point) => sum + point.tokens,0);
    const time = points.reduce((sum,point) => sum + point.duration,0);
    const settings = store.settings();
    const autonomyLog: CycleReport[] = byKind('cycle.report').slice(0,100).map(item => ({
      id:item.id,
      created:item.created,
      ...(JSON.parse(item.body) as Omit<CycleReport,'id'|'created'>),
    }));
    return {
      settings:{...settings,autoStart:host.getAutoStart?.() ?? settings.autoStart}, chats:store.list('chats'), workspaces:store.list('workspaces'), tasks:store.list('tasks'), processes:processManager.list(), audit:log.slice(0,150), autonomyLog,
      identity:byKind('identity.reflection').slice(0,100), profile:store.profile, profiles:store.list('profiles'), next:runtime.next, busy:runtime.busy,
      analytics:{cycles:byKind('cycle.start').length,messages:byKind('cycle.message').length,proposals:byKind('cycle.proposal').length,errors:byKind('generation.error').length+byKind('cycle.error').length,memories:store.list('memory').length,tokens,tokensPerSecond:time ? tokens/(time/1e9) : null,started:store.item('profiles',store.profile).created},
    };
  }


  function changed() { host.publish('state-event',state()); }

  const methods = new Map<string,(input:unknown)=>unknown>();
  function bind<Schema extends z.ZodType, Result>(name:string,schema:Schema,handler:(data:z.output<Schema>)=>Result) {
    methods.set(name,input => handler(schema.parse(input)));
  }

  function stop() {
    foreground.abort();
    foreground = new AbortController();
    runtime.cancel();
    processManager.stopAll();
  }

  async function emergency() {
    stop();
    store.settings({...store.settings(),autonomous:false});
    runtime.schedule(10);
    host.clearNotifications();
    store.log('emergency.stop',{});
    changed();
    await browser.close().catch(() => undefined);
  }

  bind('state',noArg,state);
  bind('metrics',noArg,metrics);
  bind('settings',settingsSchema,value => {
    const old = store.settings();
    if (value.autoStart !== (host.getAutoStart?.() ?? old.autoStart)) {
      if (!host.setAutoStart) throw new Error('Автозапуск Windows керується з десктопного застосунку.');
      host.setAutoStart(value.autoStart);
    }
    const schedulerChanged = old.autonomous !== value.autonomous || old.interval !== value.interval || old.gameMode !== value.gameMode;
    if ((!value.autonomous && old.autonomous) || (!old.gameMode && value.gameMode)) runtime.cancel();
    store.settings(value);
    if (schedulerChanged) runtime.schedule(value.interval, !old.autonomous && value.autonomous ? 'Увімкнення автономності' : 'Зміна налаштувань розкладу');
    changed();
    return state();
  });
  bind('desktop-shortcut',noArg,() => {
    if (!host.createDesktopShortcut) throw new Error('Створення ярлика доступне в десктопному застосунку.');
    return host.createDesktopShortcut();
  });
  bind('new-chat',id.or(z.literal('')).optional(),workspace => {
    if (workspace) store.item('workspaces',workspace);
    const chat = runtime.chat(workspace);
    changed();
    return chat;
  });
  bind('chat-workspace',z.object({chat:id,workspace:id.or(z.literal(''))}),input => {
    const chat = store.item('chats',input.chat);
    if (input.workspace) store.item('workspaces',input.workspace);
    store.put('chats',{...chat,workspace:input.workspace});
    changed();
    return state();
  });
  bind('messages',id,chat => {
    const item = store.item('chats',chat);
    if (item.unread) {
      store.put('chats',{...item,unread:0});
      changed();
    }
    return runtime.messages(chat);
  });
  bind('runs',id,chat => runtime.runs(chat));
  bind('plans',id,chat => runtime.plans(chat));
  bind('pause-plan',id,planId => runtime.pausePlan(planId));
  bind('resume-plan',id,planId => runtime.resumePlan(planId));
  bind('cancel-plan',id,planId => runtime.cancelPlan(planId));
  bind('processes',noArg,() => processManager.list());
  bind('stop-process',id,processId => processManager.stop(processId));
  bind('send',z.object({chat:id,text:z.string().trim().max(24000),attachments:z.array(path).max(6),browserImage:z.boolean().optional(),browserPage:z.boolean().optional(),clientMessageId:z.string().max(120).optional(),forcePlan:z.boolean().optional()}),async input => {
    let text = input.text;
    const images: string[] = [];
    for (const file of input.attachments) {
      if (!selectedAttachments.has(file)) throw new Error('Оберіть вкладення через діалог або перетягніть файл у чат.');
      const space = pickWorkspace(file);
      if (space.directory) throw new Error('Додавайте папки через робочий простір.');
      const resolved = projectPath(space,'','read');
      const ext = extname(resolved).toLowerCase();
      if (['.png','.jpg','.jpeg','.webp'].includes(ext)) {
        if (lstatSync(resolved).size > 6*1024*1024) throw new Error('Зображення понад 6 МіБ.');
        images.push(readFileSync(resolved).toString('base64'));
      } else text += '\n\nВкладення ' + space.name + '\n' + readText(resolved,16000);
    }
    const page = input.browserImage || input.browserPage ? await browser.report(input.browserImage) : undefined;
    if (page?.screenshot) images.push(page.screenshot);
    if (!text.trim() && !images.length && !page) throw new Error('Додайте повідомлення або вкладення.');
    return runtime.send(input.chat,text || 'Проаналізуй вкладення.',images,{
      page:page ? JSON.stringify({...page,screenshot:undefined}) : undefined,
      remember:!page && !input.attachments.length ? input.text : undefined,
      clientMessageId:input.clientMessageId,
      forcePlan:input.forcePlan,
    });
  });
  bind('retry',id,chat => runtime.send(chat,'',[],{retry:true}));
  bind('stop',noArg,() => runtime.cancel());
  bind('emergency',noArg,emergency);
  bind('pick',z.enum(['folder','files']),async kind => {
    const files = await host.pick(kind);
    return addWorkspace(files,kind);
  });
  bind('pick-path',z.object({kind:z.enum(['folder','files']),paths:z.array(path).min(1).max(6)}),input => {
    if (!host.directPaths) throw new Error('Потрібен системний діалог.');
    return addWorkspace(input.paths,input.kind);
  });
  function addWorkspace(files:string[],kind:'folder'|'files') {
    if (files.some(file => !isAbsolute(file))) throw new Error('Вкажіть абсолютний шлях.');
    const items = files.map(file => pickWorkspace(file));
    if (items.some(item => Boolean(item.directory) !== (kind === 'folder'))) throw new Error('Тип вибраного шляху не відповідає запиту.');
    for (const item of items) if (!item.directory) selectedAttachments.add(item.root);
    const added = items.map(item => store.list('workspaces').find(space => space.root.toLowerCase() === item.root.toLowerCase()) ?? store.put('workspaces',item));
    changed();
    return added;
  }
  bind('workspace',z.object({id,mode:z.enum(modes),background:z.boolean(),permissions:workspacePermissionsSchema.optional()}),input => {
    const space = store.item('workspaces',input.id);
    if (input.mode === 'full' && !space.directory) throw new Error('Повний доступ у папці доступний лише для папки.');
    const sanitized: WorkspacePermissions | undefined = input.permissions
      ? (space.directory
        ? input.permissions
        : { ...input.permissions, mkdir: false, move: false, delete: false, terminal: false, git: false, install: false, devServer: false, testBuild: false })
      : undefined;
    const nextSpace = { ...space, mode: input.mode, background: Number(input.background), permissions: sanitized };
    if (!input.background || input.mode === 'chat' || (space.mode === 'full' && input.mode !== 'full')) runtime.cancelBackground();
    if (!hasPermission(nextSpace, 'devServer')) processManager.stopByWorkspace(space.id);
    store.put('workspaces',nextSpace);
    store.log('permission.change',{workspace:space.id,mode:input.mode,background:input.background,permissions:sanitized});
    runtime.notifyActivity('оновлення дозволів простору');
    changed();
    return state();
  });
  bind('tree',location,input => tree(store.item('workspaces',input.id),input.path));
  bind('file',location,input => readText(projectPath(store.item('workspaces',input.id),input.path,'read')));
  bind('search',z.object({id,query:z.string().trim().min(2).max(150)}),input => search(store.item('workspaces',input.id),input.query));
  bind('save',location.extend({text:z.string().max(1024*1024)}),input => {
    const revision = save(store,store.item('workspaces',input.id),input.path,input.text);
    runtime.notifyActivity('редагування файлу');
    changed();
    return revision;
  });
  bind('mkdir',location,input => {
    makeDirectory(store.item('workspaces',input.id),input.path);
    store.log('file.mkdir',input);
    changed();
  });
  bind('revisions',location,input => {
    const normalized = input.path.replaceAll('\\','/');
    projectPath(store.item('workspaces',input.id),normalized,'read',true);
    return store.list('revisions').filter(item => item.path === input.id + ':' + normalized);
  });
  bind('deleted-files',id,workspace => deletedRevisions(store,store.item('workspaces',workspace)));
  bind('restore',z.object({id,revision:id}),input => {
    restore(store,store.item('workspaces',input.id),input.revision);
    changed();
  });
  bind('memory',z.string().max(500),async query => {
    const all = store.list('memory');
    if (!query.trim()) return all;
    return runtime.busy ? all.filter(item => store.lexical(query).includes(item.id)) : retrieve(store,query,null,foreground.signal);
  });
  bind('add-memory',z.object({kind:z.enum(memoryKinds),text:z.string().trim().min(1).max(6000),workspace:id.or(z.literal(''))}),input => {
    if (input.workspace) store.item('workspaces',input.workspace);
    addMemory(store,input.kind,input.text,'Користувач',input.workspace);
    runtime.notifyActivity('новий запис пам’яті');
    changed();
  });
  bind('delete-memory',id,memory => {
    store.deleteMemory(memory);
    runtime.notifyActivity('оновлення пам’яті');
    changed();
  });
  bind('add-task',z.string().trim().min(1).max(2500),title => {
    store.put('tasks',{id:randomUUID(),title,status:'open',created:Date.now()});
    runtime.notifyActivity('нове завдання');
    changed();
  });
  bind('task-status',z.object({id,status:z.enum(['open','done'])}),input => {
    runtime.cancelBackground();
    store.put('tasks',{...store.item('tasks',input.id),status:input.status});
    runtime.notifyActivity('зміна статусу завдання');
    changed();
  });
  bind('task-grant',z.strictObject({id,grant:taskGrantSchema.nullable()}),input => {
    const task = store.item('tasks',input.id);
    const grant = input.grant;
    if (grant) {
      const space = store.item('workspaces',grant.workspace);
      if (grant.scope === 'folder') {
        if (!space.directory || !space.background || space.mode !== 'full') throw new Error('Увімкніть режим «Повний доступ у папці» та фонову роботу у вибраному просторі.');
      } else {
        if (!space.background || space.mode === 'chat') throw new Error('Увімкніть фонове читання у вибраному робочому просторі.');
        for (const file of grant.files) {
          const target = projectPath(space,file,'read');
          if (!lstatSync(target).isFile()) throw new Error('Погодьте конкретні текстові файли.');
        }
      }
    }
    runtime.cancelBackground();
    store.put('tasks',{...task,grant:grant ?? undefined});
    store.log('task.permission',{id:task.id,grant});
    runtime.notifyActivity('дозвіл на завдання');
    changed();
  });
  bind('profile',z.object({id:id.optional(),name:z.string().trim().min(1).max(60).optional()}),async input => {
    stop();
    await runtime.idle();
    await browser.close();
    const profile = input.name ? store.put('profiles',{id:randomUUID(),name:input.name,created:Date.now()}) : store.item('profiles',input.id ?? store.profile);
    store.profile = profile.id;
    selectedAttachments.clear();
    browser = new BrowserService(join(directory,'browser',profile.id));
    store.set('activeProfile',profile.id);
    store.log('profile.open',{name:profile.name});
    runtime.schedule();
    return state();
  });
  bind('export',z.object({type:z.enum(['memory','experiment']),format:z.enum(['json','csv'])}),async input => {
    const rows: object[] = input.type === 'memory' ? store.list('memory') : store.journal();
    const fields = [...new Set(rows.flatMap(row => Object.keys(row)))];
    const quote = (value: unknown) => {
      const text = String(value ?? '');
      return '"' + (/^[=+\-@\t\r]/u.test(text) ? "'" : '') + text.replaceAll('"','""') + '"';
    };
    const filename = 'continuum-' + input.type + '.' + input.format;
    const content = input.format === 'json' ? JSON.stringify(rows,null,2) : '\uFEFF'+[fields.map(quote).join(','),...rows.map(row => fields.map(key => quote(Reflect.get(row,key))).join(','))].join('\r\n');
    return host.exportFile(filename,content);
  });
  bind('terminal',z.object({id,action:taskActions,path:path.optional()}),async input => {
    const current = foreground.signal;
    const prepared = command(store.item('workspaces',input.id),input.action,input.path);
    const label = [prepared.program,...prepared.args].join(' ');
    const profile = store.profile;
    const allowed = await host.confirm('Виконання команди',label,prepared.cwd);
    if (!allowed || current.aborted || profile !== store.profile) throw new Error('Виконання скасовано.');
    const checked = command(store.item('workspaces',input.id),input.action,input.path);
    store.log('terminal.start',{command:label,workspace:input.id});
    try {
      const output = await execute(checked,current);
      store.log('terminal.finish',{command:label,result:output.slice(0,2000)});
      return output;
    } catch (error) {
      store.log('terminal.error',{command:label,message:String(error)});
      throw error;
    } finally { changed(); }
  });
  bind('browser',z.object({action:z.enum(['go','close','back','click','type','scroll','viewport','switch','close-tab','report','screenshot','tabs','inspect']),value:z.string().max(3000).optional(),second:z.string().max(3000).optional()}),async input => {
    const report = await browser.action(input.action,input.value,input.second);
    store.log('browser.action',{action:input.action,url:report.url});
    changed();
    return report;
  });

  return {
    invoke(name:string,value:unknown) {
      const handler = methods.get(name);
      if (!handler) throw new Error('Невідомий метод.');
      return handler(value);
    },
    channels:[...methods.keys()],
    authorizeAttachment(value:unknown) {
      const valid = path.safeParse(value);
      if (valid.success) selectedAttachments.add(valid.data);
    },
    log:(kind:string,detail:unknown) => store.log(kind,detail),
    settings:() => store.settings(),
    start() {
      store.log('app.start',{platform:process.platform,host:host.directPaths ? 'web' : 'desktop'});
      runtime.reconcileInterruptedPlans();
      runtime.schedule();
    },
    emergency,
    async close() {
      stop();
      runtime.shutdown();
      await Promise.allSettled([browser.close(),runtime.idle()]);
      store.db.close();
      lock.close();
    },
  };
}
