import { app, shell } from 'electron';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const appId = 'local.continuum.desktop';

export function buildAutoStartConfig(root: string, systemRoot = process.env.SystemRoot ?? 'C:\\Windows') {
  const vbs = join(root, 'start-continuum.vbs');
  if (existsSync(vbs)) {
    return {
      path: join(systemRoot, 'System32', 'wscript.exe'),
      args: [vbs],
    };
  }
  const ps1 = join(root, 'start-continuum.ps1');
  return {
    path: join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1],
  };
}

export function windowsLaunch() {
  if (process.platform !== 'win32') return undefined;
  const root = [app.getAppPath(), dirname(process.execPath)].find(directory => existsSync(join(directory, 'start-continuum.ps1')));
  if (!root) return undefined;
  const login = buildAutoStartConfig(root);
  const getAutoStart = () => {
    const state = app.getLoginItemSettings(login);
    return state.openAtLogin && state.launchItems.some(item => item.name === appId && item.scope === 'user' && item.enabled);
  };

  return {
    getAutoStart,
    setAutoStart(enabled: boolean) {
      app.setLoginItemSettings({ ...login, name: appId, openAtLogin: enabled, enabled });
      if (getAutoStart() !== enabled) throw new Error('Windows не підтвердила зміну автозапуску.');
    },
    ensureStartMenuShortcut() {
      const programsDir = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
      if (!existsSync(programsDir)) return '';
      const shortcutPath = join(programsDir, 'Continuum.lnk');
      const iconPath = join(root, 'continuum.ico');
      const saved = shell.writeShortcutLink(shortcutPath, 'replace', {
        target: process.execPath,
        args: app.isPackaged ? '' : `"${root}"`,
        cwd: root,
        description: 'Continuum',
        appUserModelId: appId,
        icon: existsSync(iconPath) ? iconPath : process.execPath,
        iconIndex: 0,
      });
      if (!saved) throw new Error('Windows не створила системний ярлик Continuum.');
      return shortcutPath;
    },
  };
}

