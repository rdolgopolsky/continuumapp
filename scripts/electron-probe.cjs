const { appendFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { app, BrowserWindow, crashReporter } = require('electron');

const directory = process.env.CONTINUUM_PROBE_DIR;
mkdirSync(directory,{recursive:true});
const mark = (stage, detail = {}) => appendFileSync(join(directory,'stages.jsonl'),JSON.stringify({stage,...detail})+'\n');
mark('main',{versions:process.versions});
app.setPath('userData',join(directory,'profile'));
app.setPath('crashDumps',join(directory,'dumps'));
crashReporter.start({uploadToServer:false});
app.on('child-process-gone',(_event,details) => mark('child-process-gone',details));
app.on('render-process-gone',(_event,_contents,details) => mark('render-process-gone',details));
app.whenReady().then(async () => {
  mark('ready');
  const window = new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  await window.loadURL('data:text/html,<title>Electron probe</title><h1>Electron probe</h1>');
  mark('loaded',{title:window.getTitle()});
  app.exit(0);
}).catch(error => {mark('error',{message:String(error)});app.exit(1);});

