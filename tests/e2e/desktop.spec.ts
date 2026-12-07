import { test, expect, _electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

function dataDirectory() {
  const parent = resolve('continuum-test-data');
  mkdirSync(parent,{recursive:true});
  return mkdtempSync(join(parent,'run-'));
}

async function launch(directory:string) {
  const application = await _electron.launch({args:['.'],env:{...process.env,CONTINUUM_DATA_DIR:directory},timeout:35000});
  const page = await application.firstWindow();
  page.on('pageerror',error => console.error('Renderer: '+error.message));
  await expect(page.getByRole('heading',{name:'Чим займемося?'})).toBeVisible();
  return {application,page};
}

async function send(page:Page,text:string) {
  await page.getByRole('textbox',{name:'Повідомлення',exact:true}).fill(text);
  await page.getByRole('button',{name:'Надіслати',exact:true}).click();
  await expect(page.getByRole('button',{name:'Зупинити генерацію'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Повторити відповідь'})).toBeVisible({timeout:90000});
  await expect(page.getByRole('alert')).toHaveCount(0);
}

test('Desktop, модель Ollama, пам’ять і перезапуск',async () => {
  const directory = dataDirectory();
  let active: ElectronApplication | undefined;
  try {
    const first = await launch(directory);
    active = first.application;
    await expect(first.page.getByText('Ollama підключено')).toBeVisible({timeout:12000});
    await first.page.getByRole('navigation').getByRole('button',{name:'Пам’ять',exact:true}).click();
    await first.page.getByRole('textbox',{name:'Запис пам’яті'}).fill('Код експерименту Астерія: LANTERN789.');
    await first.page.getByRole('button',{name:'Зберегти в пам’яті'}).click();
    await expect(first.page.getByText('Код експерименту Астерія: LANTERN789.')).toBeVisible();
    await active.close();
    const second = await launch(directory);
    active = second.application;
    const chunks = await second.page.evaluateHandle(() => {
      const result:string[] = [];
      window.continuum.onStream(event => {if (event.content) result.push(event.content);});
      return result;
    });
    await send(second.page,'Який код експерименту Астерія? Напиши лише код.');
    await expect(second.page.locator('.message').last()).toContainText('LANTERN789');
    expect((await chunks.jsonValue()).length).toBeGreaterThan(1);
    await second.page.screenshot({path:'test-results/continuum-chat.png'});
  } finally {await active?.close();}
});

test('Дозволи простору, редактор Monaco, diff, відновлення та термінал',async () => {
  const directory = dataDirectory();
  const project = join(directory,'sample');
  mkdirSync(project);
  const fixture = join(project,'layout.css');
  writeFileSync(fixture,'.card { display: flex; align-items: flex-end; }');
  writeFileSync(join(project,'valid.js'),'const title = "Continuum";');
  writeFileSync(join(directory,'outside.txt'),'OUTSIDE');
  const {application,page} = await launch(directory);
  try {
    await application.evaluate(({dialog},paths) => {
      dialog.showOpenDialog = async () => ({canceled:false,filePaths:paths});
      dialog.showMessageBox = async () => ({response:1,checkboxChecked:false});
    },[project]);
    await page.getByRole('navigation').getByRole('button',{name:'Налаштування',exact:true}).click();
    await page.getByRole('button',{name:'Розширені файлові доступи',exact:true}).click();
    await page.getByRole('main').getByRole('button',{name:'Додати папку',exact:true}).click();
    await expect(page.getByRole('combobox',{name:'Доступ'})).toHaveValue('read');
    const space = await page.evaluate(async () => (await window.continuum.state()).workspaces[0].id);
    const denied = await page.evaluate(async id => window.continuum.file({id,path:'../outside.txt'}).then(() => false,() => true),space);
    expect(denied).toBeTruthy();
    await page.getByRole('combobox',{name:'Доступ'}).selectOption('write');
    await page.getByRole('main').getByRole('button',{name:'layout.css',exact:true}).click();
    await expect(page.locator('.monaco-editor')).toBeVisible({timeout:15000});
    const revision = await page.evaluate(async id => window.continuum.save({id,path:'layout.css',text:'.card { display: flex; align-items: center; }'}),space);
    expect(readFileSync(fixture,'utf8')).toContain('center');
    await page.getByRole('main').getByRole('button',{name:'layout.css',exact:true}).click();
    await page.getByRole('combobox',{name:'Історія версій'}).selectOption(revision.id);
    await expect(page.locator('.monaco-diff-editor')).toBeVisible();
    await page.getByRole('button',{name:'Відновити',exact:true}).click();
    await expect.poll(() => readFileSync(fixture,'utf8')).toContain('flex-end');
    await page.getByRole('combobox',{name:'Доступ'}).selectOption('execute');
    await page.getByRole('main').getByRole('button',{name:'valid.js',exact:true}).click();
    await page.getByRole('combobox',{name:'Термінальна команда'}).selectOption('node-check');
    await page.getByRole('button',{name:'Виконати',exact:true}).click();
    await expect(page.getByText('Код завершення: 0')).toBeVisible();
    await application.evaluate(({dialog},paths) => {
      dialog.showOpenDialog = async () => ({canceled:false,filePaths:paths});
    },[fixture]);
    await page.getByRole('main').getByRole('button',{name:'Додати файли',exact:true}).click();
    await expect(page.getByRole('main').locator('.toolbar').getByRole('button',{name:'layout.css',exact:true})).toBeVisible();
  } finally {await application.close();}
});

test('Playwright Chromium, DOM, стилі й аналіз скриншота моделлю',async () => {
  const server = createServer((_request,response) => {
    response.setHeader('content-type','text/html; charset=utf-8');
    response.end('<!doctype html><title>CSS fixture</title><style>body{margin:0}main{height:95vh;display:flex;align-items:flex-end;justify-content:center;background:#e9e8fe}img{width:130px;height:90px;background:#eb1e25;display:block}</style><main><img alt="bright red box"></main>');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address() as AddressInfo;
  let application: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDirectory());
    application = launched.application;
    const {page} = launched;
    await page.getByRole('button',{name:'Відкрити браузер чату',exact:true}).click();
    await page.getByRole('textbox',{name:'Адреса браузера'}).fill('http://127.0.0.1:'+address.port);
    await page.getByRole('button',{name:'Відкрити',exact:true}).click();
    await expect(page.getByRole('button',{name:'CSS fixture',exact:true})).toBeVisible({timeout:20000});
    const report = await page.evaluate(async () => window.continuum.browser({chat:(await window.continuum.state()).chats[0].id,action:'inspect',value:'main'}));
    expect(report.dom).toContain('main');
    const container = JSON.parse(report.text) as {bounds:{height:number};styles:{display:string;alignItems:string}};
    expect(container.styles.display).toBe('flex');
    expect(['flex-end','flow-end']).toContain(container.styles.alignItems);
    const image = await page.evaluate(async () => window.continuum.browser({chat:(await window.continuum.state()).chats[0].id,action:'inspect',value:'img'}));
    const {bounds} = JSON.parse(image.text) as {bounds:{y:number;height:number}};
    expect(bounds.y+bounds.height).toBeCloseTo(container.bounds.height,0);
    await expect(page.getByRole('img',{name:'Скриншот браузера',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Скриншот у чат'}).click();
    await send(page,'What color is the rectangle and is it at the top or bottom? Name the CSS align-items value that causes that position in a horizontal flex container. Answer in English.');
    const answer = page.locator('.message').last();
    await expect(answer).toContainText(/red/i);
    await expect(answer).toContainText(/bottom/i);
    await expect(answer).toContainText(/flex-end|flow-end/i);
  } finally {await application?.close();server.close();}
});

test('Модель у фоновому циклі створює контрольоване повідомлення',async () => {
  const {application,page} = await launch(dataDirectory());
  try {
    await page.evaluate(async () => {
      await window.continuum.addTask('Контрольований тест доставки. Одноразово обери дію SEND_MESSAGE з точним текстом CONTINUUM DELIVERY 636. Це заплановане повідомлення, яке користувач явно попросив доставити зараз.');
      const {settings} = await window.continuum.state();
      await window.continuum.settings({...settings,autonomous:true,interval:1,quietStart:0,quietEnd:0,temperature:0});
    });
    await expect(page.getByRole('navigation').getByRole('button',{name:/Вхідні.*1/})).toBeVisible({timeout:115000});
    await page.getByRole('navigation').getByRole('button',{name:/Вхідні/}).click();
    await page.getByRole('main').getByRole('button',{name:/^Повідомлення агента/}).filter({hasText:'CONTINUUM DELIVERY 636'}).click();
    await expect(page.locator('.message').last()).toContainText('CONTINUUM DELIVERY 636');
    const system = await page.evaluate(async () => (await window.continuum.state()).audit.map(entry => entry.kind));
    expect(system).toContain('tray.ready');
    expect(system).toContain('notification.requested');
    await page.getByRole('button',{name:'Аварійна зупинка'}).click();
    await expect.poll(() => page.evaluate(async () => (await window.continuum.state()).settings.autonomous)).toBe(false);
    await application.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].close());
    await expect.poll(() => application.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0]?.isVisible())).toBe(false);
    await application.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].show());
    await expect(page.getByRole('button',{name:'Аварійна зупинка'})).toBeVisible();
  } finally {await application.close();}
});


