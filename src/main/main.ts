import { Providers } from './providers';
import { attachProviders } from './model-gateway';
import { safeStorage, app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, shell, Tray } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { createCore } from './core';
import { ManualTerminalService, terminalRequest } from './manual-terminal';
import { appId, windowsLaunch } from './windows-launch';

const customPath = process.env.CONTINUUM_DATA_DIR;
const isTestSession = Boolean(customPath && /continuum-test-data/iu.test(customPath));
if (customPath) app.setPath('userData',customPath);
else if (!app.isPackaged && existsSync(join(app.getAppPath(),'start-continuum.ps1'))) {
  app.setPath('userData',join(app.getAppPath(),'continuum-local'));
}
protocol.registerSchemesAsPrivileged([{scheme:'continuum',privileges:{standard:true,secure:true,supportFetchAPI:true,codeCache:true}}]);
let window: BrowserWindow;
let tray: Tray | undefined;
let quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();

void app.whenReady().then(() => {
  protocol.handle('continuum',request => {
    const url = new URL(request.url);
    if (url.hostname !== 'app' || (url.pathname !== '/index.html' && !/^\/assets\/[\w.-]+$/u.test(url.pathname))) return new Response(null,{status:404});
    return net.fetch(pathToFileURL(join(__dirname,'renderer',url.pathname.slice(1))).href);
  });
  const notifications = new Set<Notification>();
  const launch = windowsLaunch();
  let lastNotifiedChatId: string | undefined;
  const show = (chatId?: string) => {
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    if (chatId && !window.webContents.isDestroyed()) window.webContents.send('open-chat',chatId);
  };
  const icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAlklEQVR42mNgGAVQYKAR9J+eeOg54NTu/3BMiRqSHYBsKDomRQ1NHEAMppoDqClHFQcQ8ilVHUDIcHyOoKoDSI13ih1AasIiRT1eB+AyhFgH4DODoAPwWUpMAYNLH7ojsDoAl2vxiZGjftQBg9cBA54IB0U2HBQF0aApigdNZTTg1fGgaJAMeJNswBqlA94sHzk9oxELAOriBjLiWETCAAAAAElFTkSuQmCC');
  app.setAppUserModelId(appId);
  const requireNative = createRequire(__filename);
  const terminals = new ManualTerminalService((shell, args, options) => {
    const native = requireNative('node-pty') as typeof import('node-pty');
    return native.spawn(shell, args, options);
  });
  const core = createCore({
    directory:app.getPath('userData'),
    releaseTerminals: (profile, chats) => terminals.release(profile, chats),
    hasLiveTerminal: (profile, chats) => terminals.hasLive(profile, chats),
    revealFile: path => shell.showItemInFolder(path),
    publish(channel,value) {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(channel,value);
    },
    notify(message,chatId) {
      const currentSettings = core.settings();
      if (!currentSettings.notifications || currentSettings.gameMode || !Notification.isSupported()) return;
      if (chatId) lastNotifiedChatId = chatId;
      const notice = new Notification({title:'Continuum',body:message.slice(0,400),icon});
      notifications.add(notice);
      notice.on('click',() => {
        lastNotifiedChatId = undefined;
        show(chatId);
      });
      notice.on('show',() => core.log('notification.shown',{system:'Windows'}));
      notice.on('close',() => notifications.delete(notice));
      notice.on('failed',() => {notifications.delete(notice);core.log('notification.error',{system:'Windows'});});
      notice.show();
      core.log('notification.requested',{system:'Windows',chat:chatId});
    },
    clearNotifications:() => notifications.forEach(notification => notification.close()),
    ...(launch ? { getAutoStart: launch.getAutoStart, setAutoStart: launch.setAutoStart } : {}),
    async confirm(title,label,detail) {
      const choice = await dialog.showMessageBox(window,{type:'question',title,message:label,detail,buttons:['Скасувати','Дозволити'],defaultId:0,cancelId:0});
      return choice.response === 1;
    },
    async pick(kind) {
      const result = await dialog.showOpenDialog(window,{title:kind === 'folder' ? 'Папка робочого простору' : 'Файли для Continuum',properties:kind === 'folder' ? ['openDirectory'] : ['openFile','multiSelections']});
      return result.canceled ? [] : result.filePaths;
    },
    async exportFile(filename,content) {
      const result = await dialog.showSaveDialog(window,{defaultPath:filename});
      if (!result.filePath || result.canceled) return false;
      writeFileSync(result.filePath,content,'utf8');
      return true;
    },
    async exportBinaryFile(filename,base64) {
      const result = await dialog.showSaveDialog(window,{defaultPath:filename});
      if (!result.filePath || result.canceled) return false;
      writeFileSync(result.filePath,Buffer.from(base64,'base64'));
      return true;
    },
  });
  const providers = attachProviders(environment => new Providers(app.getPath('userData'),safeStorage,
    core.profile,()=>core.settings().modelMode === 'local',environment));
  ipcMain.handle('grant-cloud-session',(event:IpcMainInvokeEvent,value:unknown)=>{
    if(event.sender!==window.webContents || event.senderFrame!==window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    return core.grantCloudSession(value);
  });
  ipcMain.handle('provider',(event:IpcMainInvokeEvent,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    return providers.handle(value);
  });
  ipcMain.handle('manual-terminal',async (event:IpcMainInvokeEvent,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    const request = terminalRequest.parse(value);
    const cwdPath = request.action === 'create' ? request.path : undefined;
    let context = core.terminalContext(request.profile, request.chat, cwdPath, request.action === 'create');
    if (request.action === 'close' && terminals.isRunning(context,request.terminal)) {
      const answer = await dialog.showMessageBox(window,{type:'question',title:'Закрити термінал',message:'Завершити PowerShell і процеси цієї вкладки?',buttons:['Скасувати','Завершити'],defaultId:0,cancelId:0});
      if (answer.response !== 1) return false;
      context = core.terminalContext(request.profile, request.chat);
    }
    if (request.action === 'close') { terminals.execute(context,request); return true; }
    return terminals.execute(context, request);
  });
  for (const channel of core.channels) ipcMain.handle(channel,(event:IpcMainInvokeEvent,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    return core.invoke(channel,value);
  });
  ipcMain.handle('copy-text',(event:IpcMainInvokeEvent,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    return clipboard.writeText(z.string().max(1024 * 1024).parse(value));
  });
  ipcMain.handle('clipboard-image',async (event:IpcMainInvokeEvent) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    const items = await clipboard.read();
    for (const item of items) {
      const mime = item.types.find(type => type === 'image/png' || type === 'image/jpeg' || type === 'image/webp' || type.startsWith('image/'));
      if (!mime) continue;
      const payload = await item.getType(mime);
      if (payload instanceof Blob) {
        const buffer = Buffer.from(await payload.arrayBuffer());
        if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') {
          return buffer.toString('base64');
        }
        const converted = nativeImage.createFromBuffer(buffer);
        if (!converted.isEmpty()) return converted.toPNG().toString('base64');
      }
    }
    return null;
  });
  window = new BrowserWindow({
    width:1480,height:920,minWidth:830,minHeight:570,show:false,backgroundColor:'#111216',title:'Continuum',autoHideMenuBar:true,icon,
    webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,spellcheck:false},
  });
  window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  function releaseRendererResources() { terminals.release(); core.releaseEditorDrafts(); }
  window.webContents.once('destroyed', releaseRendererResources);
  window.webContents.on('render-process-gone', releaseRendererResources);
  window.webContents.on('will-navigate',event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback) => callback(false));
  window.webContents.session.setPermissionCheckHandler(() => false);
  ipcMain.on('drag-authorize',(event,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
    core.authorizeAttachment(value);
  });
  window.once('ready-to-show',() => show());
  window.on('close',event => {
    if (!quitting && tray && core.settings().tray) { event.preventDefault(); window.hide(); }
  });
  app.on('second-instance',() => {
    const target = lastNotifiedChatId;
    lastNotifiedChatId = undefined;
    show(target);
  });
  app.on('before-quit',event => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    terminals.release();
    void core.close().finally(() => app.quit());
  });
  try {
    if (!icon.isEmpty()) {
      tray = new Tray(icon);
      tray.setToolTip('Continuum');
      core.log('tray.ready',{});
      tray.on('double-click',() => show());
      tray.setContextMenu(Menu.buildFromTemplate([
        {label:'Відкрити Continuum',click:() => show()},
        {label:'Аварійна зупинка',click:() => void core.emergency()},
        {label:'Вийти',click:() => app.quit()},
      ]));
    }
  } catch (error) { core.log('tray.error',String(error)); }

  if (!isTestSession && launch) {
    try {
      launch.ensureStartMenuShortcut();
    } catch (error) {
      core.log('shortcut.error',String(error));
    }
    try {
      if (core.settings().autoStart && !launch.getAutoStart()) {
        launch.setAutoStart(true);
      }
    } catch (error) {
      core.log('autostart.error',String(error));
    }
  }

  core.start();
  void window.loadURL('continuum://app/index.html');
}).catch(error => {
  console.error(error);
  app.exit(1);
});
