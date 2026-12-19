import { chatAllowsCloud, chatTextProvider, cloudContextSchema, cloudGrantSchema, chatMemoryPolicies, chatPermissionPresets, chatRetentions, memoryKinds, modes, modelName, planTokenLimitSchema, projectMemoryScopes, settingsSchema, skillActivationModes, skillOrigins, skillScopes, skillTrustLevels, taskGrantSchema, workspacePermissionsSchema } from '../contracts';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, lstatSync } from 'node:fs';
import { join, extname, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { ChatDelete, ActivityEvent, CycleReport, ModelCompatibility, ModelInventoryItem, ModelPerformanceProfile, PlanEvent, State, StreamEvent, WorkspacePermissions } from '../contracts';
import { BrowserSessionManager, safeUrl } from './browser';
import { browserState } from './browser-state';
import { ChatLifecycle } from './chat-lifecycle';
import { usableMemory, writesMemory } from './chat-privacy';
import { Store } from './database';
import { gitChanges, gitFileReview, reviewSnapshots } from './file-review';
import { HardwareService } from './hardware';
import { addMemory, retrieve } from './memory';
import { estimateInitialProfile, isProfileStale, ModelCalibrationService } from './model-calibration';
import { assessModelCompatibility } from './model-compatibility';
import { ModelInventoryService } from './model-inventory';
import { ProjectService, resolveWorkingContext } from './projects';
import { IntelligentResourceController } from './resource-controller';
import { ResourceScheduler } from './resource-scheduler';
import { HardwareTelemetryService, metrics } from './resources';
import { Runtime } from './runtime';
import { SkillEngine } from './skills/skill-engine';
import { command, execute, ProcessManager } from './terminal';
import { createFile, deletedRevisions, hasPermission, makeDirectory, move, openEditorFile, pickWorkspace, projectPath, readText, remove, restore, save, saveEditorFile, search, tree, workspaceRelativePath } from './workspaces';
import { WorkspaceWatch } from './workspace-watch';

const id = z.string().uuid();
const path = z.string().max(1000);
const location = z.object({id,path});
const noArg = z.undefined();
const taskActions = z.enum(['git-status','git-diff','git-log','npm-build','npm-test','npm-dev','node-check']);

export interface Host {
  directory: string;
  publish(channel:'state-event'|'stream-event'|'activity-event'|'plan-event',value:State|StreamEvent|ActivityEvent|PlanEvent):void;
  notify(text:string,chatId?:string):void;
  clearNotifications():void;
  setAutoStart?(enabled:boolean):void;
  getAutoStart?():boolean;
  confirm(title:string,label:string,detail:string):Promise<boolean>;
  pick(kind:'folder'|'files'):Promise<string[]>;
  directPaths?:boolean;
  exportFile(filename:string,content:string):Promise<boolean|{filename:string;content:string}>;
  exportBinaryFile?(filename:string,base64:string):Promise<boolean|{filename:string;base64:string}>;
  releaseTerminals?(profile: string, chats?: string[]): void;
  hasLiveTerminal?(profile: string, chats: string[]): boolean;
  revealFile?(path: string): void;
}

import { decodePastedImage } from './model-gateway';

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
  const resourceScheduler = new ResourceScheduler();
  const workspaceWatch = new WorkspaceWatch();
  const editGrants = new Map<string, {profile:string; chat:string; id:string}>();
  const browser = new BrowserSessionManager(undefined,browserState(store));
  const lifecycle = new ChatLifecycle(store, resourceScheduler);
  const maintenance = new Map<string, Promise<void>>();
  let sweepTimer: ReturnType<typeof setInterval> | undefined;
  let switchingProfile = false;
  let stateVersion = 0;
  function operationalChat(chat: string) {
    const record = store.assertChatOpen(chat);
    if (maintenance.has(chat) || (record.projectId && maintenance.has(record.projectId))) throw new Error('Триває операція з чатом або проєктом.');
    return record;
  }
  function releaseFileGrants(chats?: string[]) {
    for (const [key, grant] of editGrants) if (grant.profile === store.profile && (!chats || chats.includes(grant.chat))) editGrants.delete(key);
  }
  function manualBrowserScope(chat:string) {
    const profile = store.profile;
    return {key:profile + ':' + chat,authorize() {
      if (store.profile !== profile) throw new Error('Активний профіль змінився.');
      operationalChat(chat);
    }};
  }
  const skillsEngine = new SkillEngine(directory,store);
  skillsEngine.ensureBuiltinSeeded();
  const hardwareService = new HardwareService();
  const telemetryService = new HardwareTelemetryService();
  const inventoryService = new ModelInventoryService();
  const resourceController = new IntelligentResourceController();
  let calibrationProgress: { modelName: string; step: string; progress: number } | null = null;
  let changed = () => undefined;
  const calibrationService = new ModelCalibrationService({
    readTelemetry: (force, signal) => telemetryService.collect({ force, active: true, hardware: hardwareService.current(), signal }),
    onProgress: evt => {
      calibrationProgress = evt;
      changed();
    },
  });
  const selectedAttachments = new Set<string>();
  let foreground = new AbortController();
  let closed = false;
  const processManager = new ProcessManager(() => changed());
  const runtime = new Runtime(
    store,
    event => host.publish('stream-event',event),
    () => changed(),
    host.notify,
    async (path,text) => {
      return host.confirm('Запит агента на запис',path,text.length > 4000 ? text.slice(0,4000)+'\n… ('+text.length+' символів)' : text);
    },
    event => host.publish('activity-event',event),
    processManager,
    (title,label,detail) => host.confirm(title,label,detail),
    event => host.publish('plan-event',event),
    skillsEngine,
    browser,
    {
      hardware: hardwareService,
      telemetry: telemetryService,
      inventory: inventoryService,
      scheduler: resourceScheduler,
      controller: resourceController,
      cancelCalibration: () => calibrationService.cancel(),
    },
  );

  function profileProcesses() {
    const workspaces = new Set(store.list('workspaces').map(space => space.id));
    return processManager.list().filter(process => workspaces.has(process.workspaceId));
  }

  const projectService = new ProjectService(
    store,
    lifecycle,
    chatId => runtime.isChatModelLocked(chatId),
    clean,
  );

  function assertProjectAvailable(projectId: string) {
    if (maintenance.has(projectId) || switchingProfile) throw new Error('Триває операція з проєктом.');
  }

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
      version:++stateVersion,
      settings:{...settings,autoStart:host.getAutoStart?.() ?? settings.autoStart},
      chats:store.list('chats'),
      projects:projectService.list(true),
      workspaces:store.listVisibleWorkspaces(),
      tasks:store.list('tasks'),
      processes:profileProcesses(),
      skills:skillsEngine.list(),
      skillProposals:store.list('skillProposals'),
      audit:log.slice(0,150),
      autonomyLog,
      identity:byKind('identity.reflection').slice(0,100),
      profile:store.profile,
      profiles:store.list('profiles'),
      next:runtime.next,
      busy:runtime.busy,
      analytics:{cycles:byKind('cycle.start').length,messages:byKind('cycle.message').length,proposals:byKind('cycle.proposal').length,errors:byKind('generation.error').length+byKind('cycle.error').length,memories:store.list('memory').length,tokens,tokensPerSecond:time ? tokens/(time/1e9) : null,started:store.item('profiles',store.profile).created},
    };
  }


  changed = () => {
    if (closed) return;
    host.publish('state-event',state());
  };

  const methods = new Map<string,(input:unknown)=>unknown>();
  function bind<Schema extends z.ZodType, Result>(name:string,schema:Schema,handler:(data:z.output<Schema>)=>Result) {
    methods.set(name,input => handler(schema.parse(input)));
  }

  function stop() {
    foreground.abort();
    foreground = new AbortController();
    calibrationService.cancel();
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

  function maintain(chat: string, work: () => Promise<void>) {
    if (closed || switchingProfile || maintenance.size) throw new Error('Дочекайтеся завершення попередньої операції з чатом.');
    const job = Promise.resolve().then(work).finally(() => maintenance.delete(chat));
    maintenance.set(chat, job);
    return job;
  }

  async function clean(input: Parameters<ChatLifecycle['finish']>[0]) {
    const key = store.profile + ':' + input.chat;
    await runtime.cleanChat(input.chat, async () => {
      await processManager.releaseChat(key);
      releaseFileGrants([input.chat]);
      store.releaseEditorDrafts([input.chat]);
      host.releaseTerminals?.(store.profile, [input.chat]);
      await browser.closeChat(key);
      lifecycle.finish(input);
      changed();
    });
  }

  function sweep() {
    if (closed || switchingProfile || maintenance.size) return;
    const scheduled = lifecycle.pending();
    for (const chat of store.list('chats')) {
      if (maintenance.has(chat.id) || runtime.activeChat(chat.id) || !lifecycle.due(chat)) continue;
      scheduled.push({ chat: chat.id, mode: 'forget' });
    }
    for (const input of scheduled) {
      if (maintenance.size) break;
      void maintain(input.chat, async () => {
        if (!store.item('chats', input.chat).deleting) {
          if (runtime.activeChat(input.chat) || !lifecycle.due(store.item('chats', input.chat))) return;
          lifecycle.begin(input);
          changed();
        }
        await clean(input);
      }).catch(error => { if (!closed) store.log('chat.cleanup.pending', { chat: input.chat, error: String(error) }); });
    }
  }

  function evaluateInventoryBundle(
    items: ModelInventoryItem[],
    hardware: Awaited<ReturnType<HardwareService['detect']>>,
  ): {
    items: ModelInventoryItem[];
    compatibilities: Record<string, ModelCompatibility>;
    profiles: Record<string, ModelPerformanceProfile>;
  } {
    const currentSettings = store.settings();
    const compatibilities: Record<string, ModelCompatibility> = {};
    const profiles: Record<string, ModelPerformanceProfile> = {};
    for (const item of items) {
      const comp = assessModelCompatibility(item, hardware, {
        allowCpuOffload: currentSettings.allowCpuOffload,
        vramBudgetMb: currentSettings.vramBudgetMb,
      });
      compatibilities[item.name] = comp;
      let stored = store.modelProfile(item.name, item.digest, hardware.fingerprint);
      if (stored && isProfileStale(stored, item.digest, hardware.fingerprint)) {
        stored = { ...stored, state: 'stale' };
      }
      if (!stored || (stored.state === 'estimated' && (stored.modelDigest !== item.digest || stored.hardwareFingerprint !== hardware.fingerprint))) {
        stored = estimateInitialProfile(item, hardware, comp, currentSettings.keepModelWarm);
      }
      profiles[item.name] = stored;
    }
    return { items, compatibilities, profiles };
  }

  bind('state',noArg,state);
  bind('metrics',noArg,async () => {
    const baseMetrics = await metrics();
    const hw = await hardwareService.detect().catch(() => store.latestHardwareProfile() ?? null);
    if (hw) store.saveHardwareProfile(hw);
    const tel = await telemetryService.collect({ force: false, active: runtime.busy, hardware: hw }).catch(() => null);
    let inventory: ModelInventoryItem[] = [];
    let compatibilities: Record<string, ModelCompatibility> | undefined;
    let profiles: Record<string, ModelPerformanceProfile> | undefined;
    if (hw && baseMetrics.online) {
      inventory = await inventoryService.inspect({ telemetry: tel }).catch(() => []);
      if (inventory.length) {
        const bundle = evaluateInventoryBundle(inventory, hw);
        compatibilities = bundle.compatibilities;
        profiles = bundle.profiles;
      }
    }
    return {
      ...baseMetrics,
      ...(hw ? { hardware: hw } : {}),
      ...(tel ? { telemetry: tel } : {}),
      ...(inventory.length ? { inventory, compatibilities, profiles } : {}),
      calibrationActive: calibrationProgress,
      scheduler: resourceScheduler.snapshot(),
      inferenceTelemetry: resourceScheduler.telemetry(),
    };
  });
  bind('hardware',noArg,async () => {
    const hw = await hardwareService.detect();
    store.saveHardwareProfile(hw);
    return hw;
  });
  bind('refresh-hardware',noArg,async () => {
    const hw = await hardwareService.detect({ force: true });
    store.saveHardwareProfile(hw);
    changed();
    return hw;
  });
  bind('model-inventory',z.boolean().optional(),async refresh => {
    const hw = await hardwareService.detect({ force: Boolean(refresh) });
    store.saveHardwareProfile(hw);
    const tel = await telemetryService.collect({ force: Boolean(refresh), active: runtime.busy, hardware: hw }).catch(() => null);
    const items = await inventoryService.inspect({ force: Boolean(refresh), telemetry: tel });
    return evaluateInventoryBundle(items, hw);
  });
  bind('chat-model',z.strictObject({chat:id,model:modelName,provider:z.enum(['auto','ollama','openai','gemini']).optional()}),input => {
    operationalChat(input.chat);
    runtime.setChatModel(input.chat, input.model, input.provider);
    return state();
  });
  bind('calibrate-model',z.strictObject({model:modelName,mode:z.enum(['quick','standard']).optional()}),async input => {
    const hw = await hardwareService.detect();
    store.saveHardwareProfile(hw);
    const items = await inventoryService.inspect({ force: true });
    const target = items.find(item => item.name === input.model || item.name === input.model + ':latest');
    if (!target) throw new Error('Обрану модель не знайдено в Ollama.');
    const currentSettings = store.settings();
    const comp = assessModelCompatibility(target, hw, {
      allowCpuOffload: currentSettings.allowCpuOffload,
      vramBudgetMb: currentSettings.vramBudgetMb,
    });
    const profileResult = await resourceScheduler.schedule({
      kind: 'calibration',
      label: 'calibrate:' + target.name,
      cancelPreemptible: () => calibrationService.cancel(),
      run: () => calibrationService.calibrate({
        model: target,
        hardware: hw,
        compatibility: comp,
        settings: currentSettings,
        mode: input.mode ?? 'quick',
      }),
    });
    store.saveModelProfile(profileResult);
    store.log('model.calibrated', { model: target.name, state: profileResult.state, maxVerifiedContext: profileResult.maxVerifiedContext, warmTokensPerSec: profileResult.warmTokensPerSec });
    changed();
    return profileResult;
  });
  bind('cancel-calibration',noArg,() => calibrationService.cancel());
  bind('reset-developer-settings',noArg,() => {
    const cur = store.settings();
    const defaults = settingsSchema.parse({});
    const reset = settingsSchema.parse({
      ...cur,
      adaptiveMode: 'auto',
      developerMode: false,
      context: defaults.context,
      tokens: defaults.tokens,
      temperature: defaults.temperature,
      keepAlive: defaults.keepAlive,
      thinking: defaults.thinking,
      thinkingMode: defaults.thinkingMode,
      minContext: defaults.minContext,
      maxContext: defaults.maxContext,
      maxOutputPerCall: defaults.maxOutputPerCall,
      minTemperature: defaults.minTemperature,
      maxTemperature: defaults.maxTemperature,
      vramBudgetMb: defaults.vramBudgetMb,
      maxIterations: defaults.maxIterations,
      maxToolCalls: defaults.maxToolCalls,
      maxStageRetries: defaults.maxStageRetries,
      backgroundMaxContext: defaults.backgroundMaxContext,
      backgroundMaxCallsPerCycle: defaults.backgroundMaxCallsPerCycle,
      settingsSchemaVersion: 2,
    });
    store.settings(reset);
    store.log('settings.developer.reset', {});
    changed();
    return state();
  });
  bind('settings',settingsSchema,value => {
    const old = store.settings();
    if (value.autoStart !== (host.getAutoStart?.() ?? old.autoStart)) {
      if (!host.setAutoStart) throw new Error('Автозапуск Windows керується з десктопного застосунку.');
      host.setAutoStart(value.autoStart);
    }
    const schedulerChanged = old.autonomous !== value.autonomous || old.interval !== value.interval || old.gameMode !== value.gameMode;
    if ((!value.autonomous && old.autonomous) || (!old.gameMode && value.gameMode)) runtime.cancel();
    if (old.modelMode!==value.modelMode || old.cloudProvider!==value.cloudProvider ||
        old.openaiModel!==value.openaiModel || old.geminiModel!==value.geminiModel) runtime.revokeCloudSession();
    store.settings(value);
    if (schedulerChanged) runtime.schedule(value.interval, !old.autonomous && value.autonomous ? 'Увімкнення автономності' : 'Зміна налаштувань розкладу');
    changed();
    return state();
  });
  const newChatArg = z.union([
    id,
    z.literal(''),
    z.strictObject({ workspace: id.or(z.literal('')).optional(), projectId: id.nullable().optional() }),
  ]).optional();
  function parseNewChatArg(raw: z.output<typeof newChatArg>) {
    if (!raw || typeof raw === 'string') return { workspace: raw ?? '', projectId: null as string | null };
    return { workspace: raw.workspace ?? '', projectId: raw.projectId ?? null };
  }
  function checkExplicitWorkspace(workspace: string) {
    if (!workspace) return;
    const record = store.item('workspaces', workspace);
    if (record.origin === 'attachment_legacy' || record.origin === 'quarantine') throw new Error('Робочий ресурс недоступний.');
  }
  bind('new-chat',newChatArg,raw => {
    const parsed = parseNewChatArg(raw);
    if (parsed.projectId) {
      assertProjectAvailable(parsed.projectId);
      const chat = projectService.createChatInProject(parsed.projectId, {
        workspace: parsed.workspace,
        fallbackModel: store.settings().model,
      });
      changed();
      return chat;
    }
    checkExplicitWorkspace(parsed.workspace);
    const chat = runtime.chat(parsed.workspace, 'Новий чат', false, false, store.settings().model);
    changed();
    return chat;
  });
  bind('new-temporary-chat',newChatArg,raw => {
    const parsed = parseNewChatArg(raw);
    if (parsed.projectId) {
      assertProjectAvailable(parsed.projectId);
      const chat = projectService.createChatInProject(parsed.projectId, {
        workspace: parsed.workspace,
        temporary: true,
        fallbackModel: store.settings().model,
      });
      changed();
      return chat;
    }
    checkExplicitWorkspace(parsed.workspace);
    const chat = runtime.chat(parsed.workspace, 'Новий чат', false, true, store.settings().model);
    changed();
    return chat;
  });
  bind('projects',noArg,() => projectService.list(true));
  bind('pick-project-folder',noArg,async () => {
    const profile = store.profile;
    const picked = await host.pick('folder');
    if (profile !== store.profile || switchingProfile) throw new Error('Активний профіль змінився.');
    if (!picked.length) return null;
    return projectService.inspectFolder(picked[0]);
  });
  bind('inspect-project-folder',path,folderPath => {
    if (!host.directPaths) throw new Error('У десктопному режимі використовуйте системний вибір папки.');
    return projectService.inspectFolder(folderPath);
  });
  bind('create-project',z.strictObject({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1000).optional(),
    instructions: z.string().max(12000).optional(),
    workspaceId: id.optional(),
    folderPath: path.optional(),
    confirmFullAccess: z.boolean().optional(),
    defaultModel: modelName.nullable().optional(),
    memoryScope: z.enum(projectMemoryScopes).optional(),
    defaultMemoryPolicy: z.enum(chatMemoryPolicies).optional(),
    defaultPermissionPreset: z.enum(chatPermissionPresets).optional(),
    defaultPermissions: workspacePermissionsSchema.optional(),
  }),input => {
    const project = projectService.create(input);
    changed();
    return project;
  });
  bind('update-project',z.strictObject({
    id,
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(1000).optional(),
    instructions: z.string().max(12000).optional(),
    pinned: z.boolean().optional(),
    collapsed: z.boolean().optional(),
    archived: z.boolean().optional(),
    defaultModel: modelName.nullable().optional(),
    memoryScope: z.enum(projectMemoryScopes).optional(),
    defaultMemoryPolicy: z.enum(chatMemoryPolicies).optional(),
    defaultPermissionPreset: z.enum(chatPermissionPresets).optional(),
    defaultPermissions: workspacePermissionsSchema.optional(),
    skillIds: z.array(id).max(30).optional(),
    primaryWorkspaceId: id.nullable().optional(),
  }),input => {
    assertProjectAvailable(input.id);
    projectService.update(input);
    if (input.archived !== undefined) runtime.cancelBackground();
    changed();
    return state();
  });
  bind('delete-project',z.strictObject({
    id,
    mode: z.enum(['keep_chats', 'delete_chats']),
    memoryMode: z.enum(['keep', 'forget', 'select']).optional(),
    keepIds: z.array(id).max(10000).optional(),
    cancelActive: z.boolean().optional(),
    keepFolderBindings: z.boolean().optional(),
  }),async input => {
    await maintain(input.id, async () => {
      projectService.get(input.id);
      const projectChats = store.list('chats').filter(chat => chat.projectId === input.id);
      const chatIds = new Set(projectChats.map(chat => chat.id));
      if (!input.cancelActive && host.hasLiveTerminal?.(store.profile, [...chatIds])) throw new Error('Підтвердьте завершення активних терміналів проєкту.');
      if (input.mode === 'keep_chats' && input.cancelActive) {
        for (const chat of projectChats) await runtime.cleanChat(chat.id, async () => {
          await processManager.releaseChat(store.profile + ':' + chat.id);
        });
        for (const plan of store.list('plans')) {
          if ((plan.projectId === input.id || chatIds.has(plan.chatId)) && ['planning', 'running', 'paused', 'verifying'].includes(plan.status)) runtime.cancelPlan(plan.id);
        }
      }
      await projectService.deleteProject(input);
      releaseFileGrants([...chatIds]);
      if (!input.keepFolderBindings) store.releaseEditorDrafts([...chatIds]);
      host.releaseTerminals?.(store.profile, [...chatIds]);
    });
    runtime.cancelBackground();
    changed();
    return state();
  });
  bind('project-workspace',z.strictObject({
    projectId: id,
    workspaceId: id.optional(),
    folderPath: path.optional(),
    action: z.enum(['attach', 'detach', 'attach-folder']),
    permissionPreset: z.enum(chatPermissionPresets).optional(),
    permissions: workspacePermissionsSchema.optional(),
    confirmFullAccess: z.boolean().optional(),
    replacePrimary: z.boolean().optional(),
  }),input => {
    assertProjectAvailable(input.projectId);
    if (input.action === 'attach') {
      if (!input.workspaceId) throw new Error('Оберіть робочий простір.');
      projectService.attachWorkspace(input.projectId, input.workspaceId);
    } else if (input.action === 'detach') {
      if (!input.workspaceId) throw new Error('Оберіть робочий простір.');
      const chats = store.list('chats').filter(chat => chat.projectId === input.projectId && chat.workspace === input.workspaceId);
      if (host.hasLiveTerminal?.(store.profile, chats.map(chat => chat.id))) throw new Error('Закрийте активні термінали цих чатів перед від’єднанням папки.');
      projectService.detachWorkspace(input.projectId, input.workspaceId);
      releaseFileGrants(chats.map(chat => chat.id));
      store.releaseEditorDrafts(chats.map(chat => chat.id));
      host.releaseTerminals?.(store.profile, chats.map(chat => chat.id));
    } else {
      if (!input.folderPath) throw new Error('Оберіть папку для прив’язки.');
      const project = projectService.get(input.projectId);
      const primary = project.primaryWorkspaceId ?? (project.workspaceIds.length === 1 ? project.workspaceIds[0] : undefined);
      const old = input.replacePrimary ? store.list('chats').filter(chat => chat.projectId === project.id && chat.workspace === primary) : [];
      if (host.hasLiveTerminal?.(store.profile, old.map(chat => chat.id))) throw new Error('Закрийте термінали основної папки перед заміною.');
      const updated = projectService.attachFolder({
        projectId: input.projectId,
        folderPath: input.folderPath,
        permissionPreset: input.permissionPreset,
        permissions: input.permissions,
        confirmFullAccess: input.confirmFullAccess,
        replacePrimary:input.replacePrimary,
      });
      if (primary && updated.primaryWorkspaceId !== primary && input.replacePrimary) {
        releaseFileGrants(old.map(chat => chat.id));
        store.releaseEditorDrafts(old.map(chat => chat.id));
        host.releaseTerminals?.(store.profile, old.map(chat => chat.id));
      }
    }
    changed();
    return state();
  });
  bind('project-resource',z.strictObject({
    projectId: id,
    action: z.enum(['add', 'remove']),
    path: path.optional(),
    resourceId: id.optional(),
  }),async input => {
    if (input.action === 'add') {
      let targetPath = input.path?.trim() ?? '';
      if (!targetPath) {
        const picked = await host.pick('files');
        if (!picked.length) return state();
        targetPath = picked[0];
      }
      projectService.addResource(input.projectId, targetPath);
    } else {
      if (!input.resourceId) throw new Error('Вкажіть ресурс для видалення.');
      projectService.removeResource(input.projectId, input.resourceId);
    }
    changed();
    return state();
  });
  bind('move-chat',z.strictObject({
    chatId: id,
    projectId: id.nullable(),
    newProjectName: z.string().trim().min(1).max(120).optional(),
    workspaceAction: z.enum(['keep', 'detach', 'bind']).optional(),
    bindWorkspaceId: id.optional(),
  }),input => {
    operationalChat(input.chatId);
    if (input.projectId) assertProjectAvailable(input.projectId);
    if (host.hasLiveTerminal?.(store.profile,[input.chatId])) throw new Error('Закрийте термінали чату перед перенесенням.');
    projectService.moveChat(input);
    host.releaseTerminals?.(store.profile,[input.chatId]);
    runtime.cancelBackground();
    changed();
    return state();
  });
  bind('chat-permissions',z.strictObject({
    chatId: id,
    preset: z.enum(chatPermissionPresets),
    permissions: workspacePermissionsSchema.optional(),
    grantWorkspace: z.boolean().optional(),
  }),input => {
    const updated = projectService.setChatPermissions(input);
    const effective = resolveWorkingContext(store, updated).permissions;
    if (!effective.devServer) runtime.revokeChatDevProcesses(updated.id);
    if (updated.workspace && !effective.terminal && !effective.edit && !effective.create) {
      runtime.notifyActivity('оновлення дозволів чату');
    }
    changed();
    return state();
  });
  bind('update-chat',z.strictObject({chat:id,title:z.string().trim().min(1).max(120).optional(),pinned:z.boolean().optional(),archived:z.boolean().optional(),memoryPolicy:z.enum(chatMemoryPolicies).optional(),retention:z.enum(chatRetentions).optional()}),input => {
    if (maintenance.has(input.chat)) throw new Error('Триває операція з чатом.');
    if (runtime.activeChat(input.chat) && (input.archived || input.memoryPolicy)) throw new Error('Спочатку призупиніть або завершіть поточне виконання.');
    lifecycle.update(input);
    if (input.archived !== undefined || input.memoryPolicy) runtime.cancelBackground();
    changed();
    return state();
  });
  bind('preview-chat-deletion',id,chat => ({ ...lifecycle.preview(chat), active: runtime.activeChat(chat) || Boolean(host.hasLiveTerminal?.(store.profile, [chat])) }));
  bind('delete-chat',z.strictObject({chat:id,mode:z.enum(['keep','forget','select']),keepIds:z.array(id).max(10000).optional(),cancelActive:z.boolean().optional(),consolidate:z.boolean().optional(),preview:z.string().length(64).optional()}),async input => {
    await maintain(input.chat, async () => {
      const chat = store.item('chats', input.chat);
      if (input.keepIds && input.mode !== 'select') throw new Error('Перелік спогадів доступний у режимі вибіркового збереження.');
      const intent: Parameters<ChatLifecycle['finish']>[0] = { ...input } satisfies ChatDelete;
      if (input.consolidate) {
        if (input.mode !== 'keep' || !writesMemory(chat) || runtime.activeChat(input.chat)) throw new Error('Для консолідації завершіть виконання й дозвольте запис пам’яті.');
        const newest = runtime.messages(chat.id).at(-1)?.id;
        intent.facts = await lifecycle.consolidate(chat, foreground.signal);
        if (runtime.messages(chat.id).at(-1)?.id !== newest) throw new Error('Історія змінилася. Підтвердьте операцію повторно.');
      }
      if (!input.cancelActive) {
        if (runtime.activeChat(chat.id) || lifecycle.preview(chat.id).unfinished) throw new Error('Підтвердьте скасування незавершеної роботи.');
        if (host.hasLiveTerminal?.(store.profile, [chat.id])) throw new Error('Підтвердьте завершення терміналів чату.');
      }
      lifecycle.begin(intent);
      changed();
      await clean(intent);
    });
    return state();
  });
  bind('convert-chat',z.strictObject({chat:id,mode:z.enum(['history','future','consolidate'])}),async input => {
    await maintain(input.chat, async () => {
      const chat = store.item('chats', input.chat);
      if (!chat.temporary || chat.deleting) throw new Error('Перетворення доступне для тимчасового чату.');
      if (runtime.activeChat(chat.id)) throw new Error('Спочатку призупиніть або завершіть поточне виконання.');
      const newest = runtime.messages(chat.id).at(-1)?.id;
      const facts = input.mode === 'consolidate' ? await lifecycle.consolidate(chat, foreground.signal) : [];
      if (runtime.activeChat(chat.id) || runtime.messages(chat.id).at(-1)?.id !== newest) throw new Error('Історія змінилася. Підтвердьте операцію повторно.');
      lifecycle.convert(store.item('chats', chat.id), input.mode, facts);
      changed();
    });
    return state();
  });
  bind('export-chat',z.strictObject({chat:id,format:z.enum(['md','json'])}),input => {
    const { filename, content } = lifecycle.export(input.chat, input.format);
    return host.exportFile(filename, content);
  });
  bind('chat-workspace',z.object({chat:id,workspace:id.or(z.literal(''))}),input => {
    const chat = operationalChat(input.chat);
    if (chat.workspace !== input.workspace && runtime.isChatModelLocked(chat.id)) {
      throw new Error('Завершіть активне виконання перед зміною робочої папки.');
    }
    if (chat.workspace !== input.workspace && host.hasLiveTerminal?.(store.profile, [chat.id])) throw new Error('Закрийте активні термінали цього чату перед зміною папки.');
    const blockingPlan = store.list('plans').find(
      plan => plan.chatId === chat.id && ['planning', 'running', 'paused', 'verifying'].includes(plan.status) && plan.workspaceId !== input.workspace,
    );
    if (blockingPlan) {
      throw new Error('Неможливо змінити робочий простір під час активного або призупиненого плану виконання.');
    }
    if (input.workspace) {
      const ws = store.item('workspaces', input.workspace);
      if (ws.origin === 'attachment_legacy' || ws.origin === 'quarantine' || ws.directory !== 1) {
        throw new Error('Для чату можна обрати лише дійсну робочу папку.');
      }
      if (chat.projectId) {
        const project = store.find('projects', chat.projectId);
        if (!project?.workspaceIds.includes(ws.id)) {
          throw new Error('Обрана папка не належить до прив’язаних папок поточного проєкту.');
        }
      }
    }
    store.put('chats',{...chat,workspace:input.workspace});
    if (chat.workspace !== input.workspace) {
      releaseFileGrants([chat.id]);
      store.releaseEditorDrafts([chat.id]);
      host.releaseTerminals?.(store.profile, [chat.id]);
    }
    changed();
    return state();
  });
  bind('messages',id,chat => {
    const item = store.item('chats',chat);
    if (item.deleting) throw new Error('Триває очищення чату.');
    if (item.unread) {
      store.put('chats',{...item,unread:0});
      changed();
    }
    return runtime.messages(chat);
  });
  bind('runs',id,chat => runtime.runs(chat));
  bind('plans',id,chat => runtime.plans(chat));
  bind('pause-plan',id,planId => runtime.pausePlan(planId));
  bind('resume-plan',id,planId => {
    operationalChat(store.item('plans', planId).chatId);
    return runtime.resumePlan(planId);
  });
  bind('update-plan-budget', z.object({ planId: id, maxTaskTokens: planTokenLimitSchema }), input => runtime.updatePlanBudget(input.planId, input.maxTaskTokens));
  bind('cancel-plan',id,planId => runtime.cancelPlan(planId));
  bind('processes',noArg,profileProcesses);
  bind('stop-process',id,processId => {
    if (!profileProcesses().some(process => process.id === processId)) throw new Error('Процес недоступний у цьому профілі.');
    processManager.stop(processId);
  });
  bind('revoke-cloud-session',id,session=>runtime.revokeCloudSession(session));
  bind('send',z.object({cloudContext:cloudContextSchema.optional(),cloudSession:id.optional(),chat:id,text:z.string().trim().max(24000),attachments:z.array(path).max(6),images:z.array(z.string().min(16).max(9_000_000)).max(6).optional(),browserImage:z.boolean().optional(),browserPage:z.boolean().optional(),clientMessageId:z.string().max(120).optional(),forcePlan:z.boolean().optional(),privateContext:z.boolean().optional()}),async input => {
    operationalChat(input.chat);
    const profile = store.profile;
    if (input.attachments.length + (input.images?.length ?? 0) > 6) throw new Error('Максимум 6 вкладень на повідомлення.');
    let text = input.text;
    const files:{name:string;text:string}[]=[];
    const cloud=input.cloudContext;
    const wantsFiles=Boolean(cloud && input.attachments.length);
    const checkTarget=()=>{
      const chat=operationalChat(input.chat);
      if (profile!==store.profile || !chatAllowsCloud(chat) || chatTextProvider(store.settings(),chat.provider)==='ollama' ||
          input.privateContext || (input.forcePlan && !chat.projectId) || input.browserPage || (!text.trim() && !input.images?.length && !input.attachments.length && !input.browserImage) || text.trim().startsWith('/'))
        throw new Error('Для зовнішнього аналізу потрібні звичайний чат, текст запиту й вибрана хмарна модель.');
    };
    if(wantsFiles || (cloud && (input.browserImage || input.images?.length)) || ((cloud?.agent || cloud?.memory) && !input.text.trim().startsWith('/'))) {
      checkTarget();
    }
    const images: string[] = [];
    for (const file of input.attachments) {
      if (!selectedAttachments.has(file)) throw new Error('Оберіть вкладення через діалог або перетягніть файл у чат.');
      const space = pickWorkspace(file);
      if (space.directory) throw new Error('Додавайте папки через робочий простір.');
      const resolved = projectPath(space,'','read');
      const ext = extname(resolved).toLowerCase();
      if (wantsFiles && !['.png','.jpg','.jpeg','.webp'].includes(ext)) {
        checkTarget();
        files.push({name:space.name,text:readText(resolved,16000)});
      } else if (['.png','.jpg','.jpeg','.webp'].includes(ext)) {
        if (lstatSync(resolved).size > 6*1024*1024) throw new Error('Зображення понад 6 МіБ.');
        images.push(readFileSync(resolved).toString('base64'));
      } else text += '\n\nВкладення ' + space.name + '\n' + readText(resolved,16000);
    }
    for (const pasted of input.images ?? []) {
      images.push(decodePastedImage(pasted));
    }
    const page = input.browserImage || input.browserPage ? await browser.action(input.chat,input.browserImage ? 'screenshot' : 'report',undefined,undefined,manualBrowserScope(input.chat)) : undefined;
    if (page && !page.url) throw new Error('Відкрийте сторінку в браузері цього чату.');
    if (page?.screenshot) images.push(page.screenshot);
    if (!text.trim() && !images.length && !page) throw new Error('Додайте повідомлення або вкладення.');
    if (profile !== store.profile) throw new Error('Активний профіль змінився.');
    operationalChat(input.chat);
    return runtime.send(input.chat,text || 'Проаналізуй вкладення.',images,{
      page:page && !(cloud && input.browserImage) ? JSON.stringify({
        url:page.url,
        title:page.title,
        layout:page.layout,
        lastInspection:page.lastInspection,
        elements:page.elements,
        text:page.text.slice(0,2500),
        dom:page.dom.slice(0,2500),
        accessibility:page.accessibility.slice(0,2000),
        console:page.console,
        network:page.network,
      }) : undefined,
      cloudContext:cloud,
      cloudFiles:files.length ? files : undefined,
      cloudSession:input.cloudSession,
      hasAttachments:Boolean(input.attachments.length || images.length),
      remember:!cloud?.memory && !input.privateContext && !page && !input.attachments.length && !(input.images?.length) ? input.text : undefined,
      privateContext:input.privateContext,
      clientMessageId:input.clientMessageId,
      forcePlan:input.forcePlan,
    });
  });
  bind('retry',id,chat => {
    operationalChat(chat);
    return runtime.send(chat,'',[],{retry:true});
  });
  bind('continue-message',z.strictObject({chat:id,messageId:id}),input => {
    operationalChat(input.chat);
    return runtime.continueMessage(input.chat, input.messageId);
  });
  bind('stop',noArg,() => runtime.cancel());
  bind('emergency',noArg,emergency);
  function addAttachments(files:string[]) {
    if (files.some(file => !isAbsolute(file))) throw new Error('Вкажіть абсолютний шлях.');
    const items: Array<{ path: string; name: string; size: number; ext: string }> = [];
    for (const file of files) {
      const space = pickWorkspace(file);
      if (space.directory) throw new Error('Додавайте папки через робочий простір.');
      const resolved = projectPath(space, '', 'read');
      const stat = lstatSync(resolved);
      selectedAttachments.add(space.root);
      items.push({ path: space.root, name: space.name, size: stat.size, ext: extname(resolved).toLowerCase() });
    }
    return items;
  }
  bind('pick-attachments',noArg,async () => {
    const profile = store.profile;
    const files = await host.pick('files');
    if (profile !== store.profile || switchingProfile) throw new Error('Активний профіль змінився.');
    return addAttachments(files);
  });
  bind('pick-attachment-paths',z.object({ paths: z.array(path).min(1).max(6) }),input => {
    if (!host.directPaths) throw new Error('Потрібен системний діалог.');
    return addAttachments(input.paths);
  });
  bind('legacy-workspace-audit',noArg,() => store.auditLegacyWorkspaces());
  bind('migrate-legacy-workspaces',z.strictObject({
    hideAttachmentWorkspaceIds: z.array(id).max(500),
    confirmExplicitFileIds: z.array(id).max(500).optional(),
  }),input => {
    store.hideLegacyAttachmentWorkspaces(input.hideAttachmentWorkspaceIds);
    if (input.confirmExplicitFileIds?.length) store.confirmExplicitFileWorkspaces(input.confirmExplicitFileIds);
    changed();
    return state();
  });
  bind('pick',z.enum(['folder','files']),async kind => {
    const profile = store.profile;
    const files = await host.pick(kind);
    if (profile !== store.profile || switchingProfile) throw new Error('Активний профіль змінився.');
    return addWorkspace(files,kind);
  });
  bind('pick-path',z.object({kind:z.enum(['folder','files']),paths:z.array(path).min(1).max(6)}),input => {
    if (!host.directPaths) throw new Error('Потрібен системний діалог.');
    return addWorkspace(input.paths,input.kind);
  });
  function addWorkspace(files:string[],kind:'folder'|'files') {
    if (files.some(file => !isAbsolute(file))) throw new Error('Вкажіть абсолютний шлях.');
    const items = files.map(file => ({
      ...pickWorkspace(file),
      origin: kind === 'folder' ? 'folder' as const : 'explicit_file' as const,
    }));
    if (items.some(item => Boolean(item.directory) !== (kind === 'folder'))) throw new Error('Тип вибраного шляху не відповідає запиту.');
    for (const item of items) if (!item.directory) selectedAttachments.add(item.root);
    const added = items.map(item => {
      const existing = store.list('workspaces').find(space => space.root.toLowerCase() === item.root.toLowerCase());
      if (!existing) return store.put('workspaces',item);
      if (existing.origin === 'project_folder' || existing.origin === 'quarantine' || existing.origin === 'attachment_legacy') {
        return store.put('workspaces',{...existing, origin:item.origin});
      }
      return existing;
    });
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
  const chatLocation = z.strictObject({chat:id,id,path:z.string().max(2000)});
  function chatSpace(input: {chat: string; id: string}) {
    const space = resolveWorkingContext(store, operationalChat(input.chat)).workspace;
    if (!space || space.id !== input.id) throw new Error('Робоча папка недоступна в цьому чаті.');
    return space;
  }
  const editorLocation = chatLocation.extend({profile:id});
  function editorSpace(input: {profile:string; chat:string; id:string}) {
    if (switchingProfile || input.profile !== store.profile) throw new Error('Активний профіль змінився.');
    return chatSpace(input);
  }
  bind('chat-tree',editorLocation,input => tree(editorSpace(input),input.path));
  function editGrantKey(input: {profile:string; chat:string; id:string; path:string}, space: ReturnType<typeof editorSpace>) {
    return JSON.stringify([input.profile,input.chat,input.id,workspaceRelativePath(space,input.path).toLowerCase()]);
  }
  function manualEditScope(input: {profile:string; chat:string; id:string; path:string}) {
    const space = editorSpace(input);
    const manualEdit = hasPermission(space,'read') && editGrants.has(editGrantKey(input,space));
    return {space:manualEdit ? {...space, permissions:{...space.permissions,edit:true}} : space,manualEdit};
  }
  function openManualFile(input: {profile:string; chat:string; id:string; path:string}) {
    const {space,manualEdit} = manualEditScope(input);
    const file = openEditorFile(space,input.path);
    return file.kind === 'text' ? {...file,manualEdit} : file;
  }
  bind('chat-file',editorLocation,openManualFile);
  bind('chat-file-permission',editorLocation.extend({allowEdit:z.boolean()}),async input => {
    const scope = editorSpace(input);
    const key = editGrantKey(input,scope);
    if (!input.allowEdit) editGrants.delete(key);
    else {
      if (openEditorFile(scope,input.path).kind !== 'text') throw new Error('Редагування доступне для текстових файлів.');
      if (editGrants.size >= 64 && !editGrants.has(key)) throw new Error('Досягнуто межі ручних дозволів редактора.');
      const canonical = projectPath(scope,input.path,'read');
      if (await host.confirm('Ручне редагування','Дозволити запис цього файлу у редакторі поточного чату?',canonical)) {
        if (projectPath(editorSpace(input),input.path,'read') !== canonical) throw new Error('Шлях до файлу змінився.');
        editGrants.set(key,{profile:input.profile,chat:input.chat,id:input.id});
      }
    }
    return openManualFile(input);
  });
  bind('save-chat-file',editorLocation.extend({text:z.string().max(1024 * 1024),expectedHash:z.string().regex(/^[a-f0-9]{64}$/u)}),input => saveEditorFile(store,manualEditScope(input).space,input.path,input.text,input.expectedHash));
  bind('track-chat-file-draft',editorLocation.extend({dirty:z.boolean()}),input => {
    if (switchingProfile || input.profile !== store.profile) throw new Error('Активний профіль змінився.');
    const target = input.dirty ? projectPath(editorSpace(input),input.path,'read') : undefined;
    store.trackEditorDraft(input.chat,input.id,input.path,target);
  });
  bind('chat-search',editorLocation.extend({query:z.string().trim().min(2).max(150)}),input => search(editorSpace(input),input.query));
  bind('chat-watch',editorLocation,input => {
    const space = editorSpace(input);
    if (!space.directory) return null;
    const directory = projectPath(space,input.path,'read');
    return lstatSync(directory).isDirectory() ? workspaceWatch.version(directory) : null;
  });
  bind('chat-file-action',editorLocation.extend({action:z.enum(['create','mkdir','move','delete','path','reveal']),to:path.optional(),text:z.string().max(1024 * 1024).optional()}),async input => {
    const space = editorSpace(input);
    if (input.action === 'path') return projectPath(space,input.path,'read');
    if (input.action === 'reveal') { host.revealFile?.(projectPath(space,input.path,'read')); return; }
    if (input.action === 'mkdir') makeDirectory(space,input.path);
    if (input.action === 'create') {
      const content = input.text ?? '';
      if (content.includes('\0') || Buffer.byteLength(content) > 1024 * 1024) throw new Error('Потрібен текст UTF-8 до 1 МіБ.');
      createFile(store,space,input.path,content);
    }
    if (input.action === 'move') {
      if (!input.to) throw new Error('Вкажіть новий відносний шлях.');
      move(store,space,input.path,input.to);
    }
    if (input.action === 'delete') {
      projectPath(space,input.path,'read');
      if (!await host.confirm('Видалення з диска','Видалити файл або папку?',input.path)) return;
      remove(store,editorSpace(input),input.path);
    }
  });
  bind('agent-file-review',editorLocation.extend({run:id,revision:id}),input => {
    const space = editorSpace(input);
    const run = store.item('runs', input.run);
    const file = workspaceRelativePath(space,input.path);
    const operation = run.operations.find(op => op.status === 'completed' && op.change?.path === file && op.change.revisionId === input.revision && op.tool !== 'workspace_restore_revision');
    if (run.chatId !== input.chat || run.workspaceId !== space.id || !operation?.change) {
      throw new Error('Підтверджена зміна недоступна в цьому чаті.');
    }
    projectPath(space,file,'read',true);
    const revision = store.item('revisions',input.revision);
    if (revision.path !== space.id + ':' + file) throw new Error('Ревізія не належить цьому файлу.');
    if (operation.change.previousPath) projectPath(space,operation.change.previousPath,'read',true);
    return reviewSnapshots(file,operation.change.kind === 'rename' ? revision.after : revision.before,revision.after);
  });
  bind('git-changes',editorLocation,input => gitChanges(editorSpace(input)));
  bind('git-file-review',editorLocation.extend({source:z.enum(['staged','unstaged','untracked'])}),input => gitFileReview(editorSpace(input),input.path,input.source));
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
    const all = store.memoryRecords();
    if (!query.trim()) return all;
    return runtime.busy ? all.filter(item => usableMemory(item) && store.lexical(query).includes(item.id)) : retrieve(store,query,null,foreground.signal,true,{ includeAllProjects: true });
  });
  bind('add-memory',z.object({kind:z.enum(memoryKinds),text:z.string().trim().min(1).max(6000),workspace:id.or(z.literal('')),projectId:id.nullable().optional()}),input => {
    if (maintenance.size) throw new Error('Триває операція з чатом.');
    if (input.workspace) store.item('workspaces',input.workspace);
    if (input.projectId) {
      const project=projectService.get(input.projectId);
      if(project.archivedAt || project.memoryScope==='none' || (input.workspace && !project.workspaceIds.includes(input.workspace)))
        throw new Error('Неможливо додати запис у пам’ять цього проєкту.');
    }
    addMemory(store,input.kind,input.text,'Користувач',input.workspace,'',undefined,input.projectId ?? null);
    runtime.notifyActivity('новий запис пам’яті');
    changed();
  });
  bind('delete-memory',id,memory => {
    if (maintenance.size) throw new Error('Триває операція з чатом.');
    store.item('memory', memory);
    runtime.cancelBackground();
    store.deleteMemory(memory);
    runtime.notifyActivity('оновлення пам’яті');
    changed();
  });
  bind('resolve-memory',z.strictObject({id,text:z.string().trim().min(1).max(6000)}),input => {
    if (maintenance.size) throw new Error('Триває операція з чатом.');
    const memory = store.item('memory', input.id);
    if (memory.status !== 'review' && store.memoryRecords().find(item => item.id === input.id)?.provenance !== 'legacy') throw new Error('Запис не очікує перегляду.');
    const now = Date.now();
    store.addMemory({ ...memory, text: input.text, source: 'Користувач', sources: [{ profileId: store.profile, createdAt: now, workspaceId: memory.workspace || undefined }], provenance: 'known', status: 'active', link: '', tags: '', related: '[]', changes: '[]', updatedAt: now });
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
      const settings=store.settings();
      if(grant.provider && (host.directPaths || settings.modelMode==='local' || settings[grant.provider==='openai'?'openaiModel':'geminiModel']!==grant.model))
        throw new Error('Перевірте вибір зовнішньої моделі.');
      const space = store.item('workspaces',grant.workspace);
      if (space.origin === 'attachment_legacy' || space.origin === 'quarantine') throw new Error('Робочий ресурс недоступний.');
      if (task.sourceChatId && resolveWorkingContext(store, operationalChat(task.sourceChatId)).workspaceId !== space.id) throw new Error('Папка не належить чату завдання.');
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
    store.put('tasks',{...task,grant:grant ?? undefined,pendingEffect:grant ? undefined : task.pendingEffect});
    store.log('task.permission',{id:task.id,grant});
    runtime.notifyActivity('дозвіл на завдання');
    changed();
  });
  bind('profile',z.object({id:id.optional(),name:z.string().trim().min(1).max(60).optional()}),async input => {
    if (switchingProfile || maintenance.size) throw new Error('Дочекайтеся завершення операцій з чатами.');
    switchingProfile = true;
    try {
      stop();
      await runtime.idle();
      await browser.close();
      const profile = input.name ? store.put('profiles',{id:randomUUID(),name:input.name,created:Date.now()}) : store.item('profiles',input.id ?? store.profile);
      if (profile.id !== store.profile) host.releaseTerminals?.(store.profile);
      if (profile.id !== store.profile) store.releaseEditorDrafts();
      if (profile.id !== store.profile) releaseFileGrants();
      if (profile.id !== store.profile) workspaceWatch.clear();
      store.profile = profile.id;
      skillsEngine.ensureBuiltinSeeded();
      selectedAttachments.clear();
      store.set('activeProfile',profile.id);
      store.log('profile.open',{name:profile.name});
      runtime.reconcileInterruptedPlans();
      runtime.schedule();
      return state();
    } finally {
      switchingProfile = false;
      sweep();
    }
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
  bind('browser',z.object({chat:id,action:z.enum(['go','new-tab','close','back','forward','reload','click','click-point','type','scroll','viewport','switch','close-tab','report','screenshot','tabs','inspect','allow-origin','revoke-origin','artifact','task-preview']),value:z.string().max(3000).optional(),second:z.string().max(3000).optional()}),async input => {
    const chat = store.item('chats',input.chat);
    if (chat.deleting) throw new Error('Триває очищення чату.');
    if (input.action === 'artifact') {
      const ref = {attachmentId:id.parse(input.value),artifactId:z.string().regex(/^[a-f0-9]{64}$/u).parse(input.second)};
      return {url:'',title:'',text:'',dom:'',accessibility:'',console:[],network:[],tabs:[],screenshot:store.attachedImages(chat.id,[ref])[0]};
    }
    operationalChat(input.chat);
    const scope = manualBrowserScope(input.chat);
    if (input.action === 'task-preview') {
      const run = store.item('runs',id.parse(input.value));
      if (run.chatId !== chat.id) throw new Error('Запуск не належить поточному чату.');
      const plan = store.list('plans').find(item => item.runId === run.id && item.chatId === chat.id);
      return browser.taskPreview(scope.key + ':' + (plan?.id ?? run.taskId),scope.authorize);
    }
    if (input.action === 'allow-origin' || input.action === 'revoke-origin') {
      const origin = safeUrl(input.value ?? '').origin;
      const before = chat.browserOrigins ?? [];
      const origins = input.action === 'allow-origin' ? [...new Set([...before,origin])] : before.filter(item => item !== origin);
      if (origins.length > 16) throw new Error('Для чату можна дозволити до 16 сайтів.');
      store.put('chats',{...chat,browserOrigins:origins});
      changed();
      return {url:'',title:'',text:'',dom:'',accessibility:'',console:[],network:[],tabs:[],allowedOrigins:origins};
    }
    const report = await browser.action(input.chat,input.action,input.value,input.second,scope);
    scope.authorize();
    store.log('browser.action',{chat:input.chat,action:input.action,tab:report.tabs.find(tab => tab.active)?.id});
    changed();
    return {...report,allowedOrigins:store.item('chats',input.chat).browserOrigins};
  });
  bind('skills',noArg,() => skillsEngine.list());
  bind('skill-detail',id,skillId => skillsEngine.detail(skillId));
  bind('skill-resource',z.object({skillId:id,path:z.string().trim().min(1).max(400)}),input => skillsEngine.readResource(input.skillId,input.path));
  bind('skill-create',z.object({
    name:z.string().trim().min(2).max(64),
    description:z.string().trim().min(3).max(1024),
    category:z.string().trim().max(80).optional(),
    body:z.string().trim().min(10).max(100000),
    scope:z.enum(skillScopes).optional(),
    workspaceIds:z.array(id).max(30).optional(),
    compatibility:z.string().trim().max(500).optional(),
    license:z.string().trim().max(200).optional(),
    allowedTools:z.array(z.string().trim().max(64)).max(30).optional(),
  }),input => {
    const detail = skillsEngine.create(input);
    changed();
    return detail;
  });
  bind('skill-save',z.object({id,markdown:z.string().min(10).max(200000),reason:z.string().max(200).optional()}),input => {
    const detail = skillsEngine.saveMarkdown(input.id,input.markdown,input.reason);
    changed();
    return detail;
  });
  bind('skill-delete',id,skillId => {
    skillsEngine.delete(skillId);
    for (const chat of store.list('chats')) {
      if (chat.pinnedSkillIds?.includes(skillId)) {
        store.put('chats',{...chat,pinnedSkillIds:chat.pinnedSkillIds.filter(s => s !== skillId)});
      }
    }
    changed();
    return state();
  });
  bind('skill-settings',z.object({
    id,
    enabled:z.boolean().optional(),
    mode:z.enum(skillActivationModes).optional(),
    scope:z.enum(skillScopes).optional(),
    workspaceIds:z.array(id).max(30).optional(),
    trust:z.enum(skillTrustLevels).optional(),
    category:z.string().trim().min(1).max(80).optional(),
  }),input => {
    if (input.workspaceIds) input.workspaceIds.forEach(wid => store.item('workspaces',wid));
    const updated = skillsEngine.updateSettings(input);
    changed();
    return updated;
  });
  bind('skill-revisions',id,skillId => skillsEngine.revisions(skillId));
  bind('skill-restore',z.object({skillId:id,revisionId:id}),input => {
    const detail = skillsEngine.restoreRevision(input.skillId,input.revisionId);
    changed();
    return detail;
  });
  bind('skill-discover-local',z.array(path).max(10).optional(),customDirs => skillsEngine.discoverLocal(customDirs ?? []));
  bind('skill-import-folder',z.object({path:path.optional(),origin:z.enum(skillOrigins).optional()}),async input => {
    let targetPath = input.path?.trim() ?? '';
    if (!targetPath) {
      const picked = await host.pick('folder');
      if (!picked.length) throw new Error('Імпорт скасовано користувачем.');
      targetPath = picked[0];
    }
    if (!isAbsolute(targetPath)) throw new Error('Вкажіть абсолютний шлях до папки навички.');
    const detail = skillsEngine.importFolder(targetPath,input.origin ?? 'folder');
    changed();
    return detail;
  });
  bind('skill-import-zip',z.object({path:path.optional(),filename:z.string().max(200).optional(),base64:z.string().max(8*1024*1024).optional()}),async input => {
    let buffer: Buffer;
    let name = input.filename ?? 'skill.zip';
    if (input.base64) {
      buffer = Buffer.from(input.base64,'base64');
    } else {
      let targetPath = input.path?.trim() ?? '';
      if (!targetPath) {
        const picked = await host.pick('files');
        if (!picked.length) throw new Error('Імпорт ZIP скасовано користувачем.');
        targetPath = picked[0];
      }
      if (!isAbsolute(targetPath)) throw new Error('Вкажіть абсолютний шлях до ZIP-архіву.');
      const stat = lstatSync(targetPath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 5*1024*1024) {
        throw new Error('ZIP-файл недоступний або перевищує 5 МіБ.');
      }
      buffer = readFileSync(targetPath);
      name = targetPath.split(/[\\/]/u).at(-1) ?? name;
    }
    const detail = skillsEngine.importZipBuffer(buffer,name);
    changed();
    return detail;
  });
  bind('skill-export-zip',id,async skillId => {
    const exported = skillsEngine.exportZipBuffer(skillId);
    const base64 = exported.buffer.toString('base64');
    if (host.exportBinaryFile) return host.exportBinaryFile(exported.filename,base64);
    return host.exportFile(exported.filename,base64);
  });
  bind('chat-skills',z.object({chatId:id,skillIds:z.array(id).max(30)}),input => {
    const chat = operationalChat(input.chatId);
    const unique = [...new Set(input.skillIds)].filter(sid => {
      try { store.item('skills',sid); return true; } catch { return false; }
    });
    store.put('chats',{...chat,pinnedSkillIds:unique});
    changed();
    return state();
  });
  bind('skill-proposals',noArg,() => store.list('skillProposals'));
  bind('skill-proposal-decide',z.object({id,approve:z.boolean()}),input => {
    const proposal = store.item('skillProposals',input.id);
    if (proposal.status !== 'pending') return state();
    if (input.approve) {
      if (proposal.kind === 'improve' && proposal.targetSkillId) {
        skillsEngine.saveMarkdown(proposal.targetSkillId,proposal.markdown,'Схвалена пропозиція на основі досвіду');
      } else {
        skillsEngine.installFromMarkdown(proposal.markdown,'experience','verified','global');
      }
    }
    store.put('skillProposals',{...proposal,status:input.approve ? 'approved' : 'rejected',decidedAt:new Date().toISOString()});
    store.log('skill.proposal.decided',{id:proposal.id,approve:input.approve});
    changed();
    return state();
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
    grantCloudSession(value:unknown) {
      const request=cloudGrantSchema.parse(value);
      operationalChat(request.chat);
      if(closed || switchingProfile) throw new Error('Профіль змінюється.');
      return runtime.grantCloudSession(request);
    },
    profile:() => store.profile,
    settings:() => store.settings(),
    releaseEditorDrafts() { runtime.revokeCloudSession(); store.releaseEditorDrafts(); releaseFileGrants(); },
    terminalContext(profile: string, chatId: string, subdirectory?: string, starting = false) {
      if (closed || switchingProfile || profile !== store.profile) throw new Error('Активний профіль змінився.');
      const chat = operationalChat(chatId);
      const context = resolveWorkingContext(store, chat);
      if (chat.workspace && !context.workspace) throw new Error('Робочий ресурс цього чату недоступний.');
      if (subdirectory !== undefined && !context.workspace) throw new Error('Чат не має робочої папки.');
      const cwd = starting && context.directory && context.workspace
        ? projectPath(subdirectory ? context.workspace : {...context.workspace, mode:'read', permissions:undefined}, subdirectory ?? '', 'read')
        : undefined;
      return {profile, chat: chat.id, project: context.projectId, workspace: context.workspaceId, cwd};
    },
    start() {
      store.log('app.start',{platform:process.platform,host:host.directPaths ? 'web' : 'desktop'});
      void hardwareService.detect().then(hw => store.saveHardwareProfile(hw)).catch(() => undefined);
      runtime.reconcileInterruptedPlans();
      sweep();
      sweepTimer = setInterval(sweep, 5000).unref();
      runtime.schedule();
    },
    emergency,
    async close() {
      closed = true;
      workspaceWatch.close();
      clearInterval(sweepTimer);
      calibrationService.cancel();
      stop();
      runtime.shutdown();
      await Promise.allSettled([...maintenance.values(), browser.close(),runtime.idle()]);
      store.db.close();
      lock.close();
    },
  };
}
