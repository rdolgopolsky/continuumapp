import { app, shell } from 'electron';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const appId = 'local.continuum.desktop';

export function windowsLaunch() {
  if (process.platform !== 'win32') return undefined;
  const root = [app.getAppPath(),dirname(process.execPath)].find(directory => existsSync(join(directory,'start-continuum.ps1')));
  if (!root) return undefined;
  const launcher = join(root,'start-continuum.ps1');
  const target = join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const args = ['-NoLogo','-NoProfile','-WindowStyle','Hidden','-File','"'+launcher+'"'];
  const login = {path:target,args};
  const getAutoStart = () => {
    const state = app.getLoginItemSettings(login);
    return state.openAtLogin && state.launchItems.some(item => item.name === appId && item.scope === 'user' && item.enabled);
  };

  return {
    getAutoStart,
    setAutoStart(enabled:boolean) {
      app.setLoginItemSettings({...login,name:appId,openAtLogin:enabled,enabled});
      if (getAutoStart() !== enabled) throw new Error('Windows не підтвердила зміну автозапуску.');
    },
    createDesktopShortcut() {
      const path = join(app.getPath('desktop'),'Continuum.lnk');
      if (existsSync(path) && shell.readShortcutLink(path).appUserModelId !== appId) throw new Error('На робочому столі вже є інший ярлик Continuum.');
      const saved = shell.writeShortcutLink(path,{
        target,args:args.join(' '),cwd:root,description:'Continuum',appUserModelId:appId,
        icon:join(root,'continuum.ico'),iconIndex:0,
      });
      if (!saved) throw new Error('Windows не створила ярлик Continuum.');
      return path;
    },
  };
}

