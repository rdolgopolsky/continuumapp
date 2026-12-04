import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, Notification, protocol, Tray } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCore } from './core';
import { appId, windowsLaunch } from './windows-launch';

const customPath = process.env.CONTINUUM_DATA_DIR;
if (customPath) app.setPath('userData',customPath);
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
  const show = () => { if (!window?.isDestroyed()) { window.show(); window.focus(); } };
  app.setAppUserModelId(appId);
  const core = createCore({
    directory:app.getPath('userData'),
    publish(channel,value) {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(channel,value);
    },
    notify(message) {
      const currentSettings = core.settings();
      if (!currentSettings.notifications || currentSettings.gameMode || !Notification.isSupported()) return;
      const notice = new Notification({title:'Continuum',body:message.slice(0,400)});
    notifications.add(notice);
    notice.on('click',show);
    notice.on('show',() => core.log('notification.shown',{system:'Windows'}));
    notice.on('close',() => notifications.delete(notice));
    notice.on('failed',() => {notifications.delete(notice);core.log('notification.error',{system:'Windows'});});
    notice.show();
    core.log('notification.requested',{system:'Windows'});
    },
    clearNotifications:() => notifications.forEach(notification => notification.close()),
    ...windowsLaunch(),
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
  for (const channel of core.channels) ipcMain.handle(channel,(event:IpcMainInvokeEvent,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('Недозволене джерело запиту.');
    return core.invoke(channel,value);
  });
  const icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAlklEQVR42mNgGAVQYKAR9J+eeOg54NTu/3BMiRqSHYBsKDomRQ1NHEAMppoDqClHFQcQ8ilVHUDIcHyOoKoDSI13ih1AasIiRT1eB+AyhFgH4DODoAPwWUpMAYNLH7ojsDoAl2vxiZGjftQBg9cBA54IB0U2HBQF0aApigdNZTTg1fGgaJAMeJNswBqlA94sHzk9oxELAOriBjLiWETCAAAAAElFTkSuQmCC');
  window = new BrowserWindow({
    width:1480,height:920,minWidth:830,minHeight:570,show:false,backgroundColor:'#111216',title:'Continuum',autoHideMenuBar:true,icon,
    webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,spellcheck:false},
  });
  window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  window.webContents.on('will-navigate',event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback) => callback(false));
  window.webContents.session.setPermissionCheckHandler(() => false);
  ipcMain.on('drag-authorize',(event,value:unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
    core.authorizeAttachment(value);
  });
  window.once('ready-to-show',show);
  window.on('close',event => {
    if (!quitting && tray && core.settings().tray) { event.preventDefault(); window.hide(); }
  });
  app.on('second-instance',show);
  app.on('before-quit',event => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void core.close().finally(() => app.quit());
  });
  try {
    if (!icon.isEmpty()) {
      tray = new Tray(icon);
      tray.setToolTip('Continuum');
      core.log('tray.ready',{});
      tray.on('double-click',show);
      tray.setContextMenu(Menu.buildFromTemplate([
        {label:'Відкрити Continuum',click:show},
        {label:'Аварійна зупинка',click:() => void core.emergency()},
        {label:'Вийти',click:() => app.quit()},
      ]));
    }
  } catch (error) { core.log('tray.error',String(error)); }

  core.start();
  void window.loadURL('continuum://app/index.html');
}).catch(error => {
  console.error(error);
  app.exit(1);
});
