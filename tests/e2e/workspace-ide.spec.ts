import { _electron, chromium, expect, test } from '@playwright/test';
import type { Page, Request } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { startWeb } from '../../src/main/web-server';

function fixture() {
  const root = resolve('continuum-test-data');
  mkdirSync(root,{recursive:true});
  const directory = mkdtempSync(join(root,'workspace-ide-'));
  const a = join(directory,'проєкт-А');
  const b = join(directory,'проєкт-Б');
  mkdirSync(a); mkdirSync(b);
  writeFileSync(join(a,'alpha.txt'),'alpha\r\n');
  writeFileSync(join(b,'beta.txt'),'beta\r\n');
  return {directory,a,b};
}

async function project(page: Page, name: string, path?: string) {
  await page.getByRole('button',{name:'Новий проєкт',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'Створити проєкт'});
  await dialog.getByLabel('Вибрати папку на комп’ютері').check();
  if (path) {
    await dialog.getByLabel('Шлях до папки проєкту').fill(path);
    await dialog.getByRole('button',{name:'Перевірити папку'}).click();
    await expect(dialog.getByLabel('Назва проєкту')).toHaveValue(path.split(/[\\/]/u).at(-1)!);
  } else {
    await dialog.getByRole('button',{name:'Вибрати папку…',exact:true}).click();
    await expect(dialog.getByLabel('Назва проєкту')).not.toHaveValue('');
  }
  await dialog.getByLabel('Назва проєкту').fill(name);
  await dialog.getByLabel('Початковий доступ до папки').selectOption('ask');
  await dialog.getByRole('button',{name:'Створити',exact:true}).click();
  await page.getByRole('button',{name:`Новий чат у проєкті ${name}`,exact:true}).click();
  await expect(page.locator('.topbar__crumb')).toHaveText(name);
}

async function inspector(page: Page) {
  const toggle = page.getByRole('button',{name:'Розгорнути праву панель'});
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('tab',{name:'Файли',exact:true}).click();
}

test('Web: відкидає застаріле дерево проєкту A та ізолює редактор, Git і незалежний чат', async () => {
  const {directory,a,b} = fixture();
  execFileSync('git',['init','--quiet',a],{windowsHide:true});
  const web = await startWeb(directory,resolve('dist/renderer'),0);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1480,height:920}});
    await page.goto(web.url);
    const firstTree = page.waitForResponse(response => response.url().endsWith('/api/chat-tree'),{timeout:10_000});
    await project(page,'A',a);
    const chatA = (await firstTree).request().postDataJSON().chat;
    await inspector(page);
    await page.getByRole('button',{name:'alpha.txt',exact:true}).click();
    const editor = page.locator('.monaco-editor');
    await expect(editor).toBeVisible();
    await editor.locator('.view-line').first().click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('End');
    await page.keyboard.type(' saved');
    await expect(page.getByRole('button',{name:'Зберегти',exact:true})).toBeEnabled();
    const [saved] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/save-chat-file'),{timeout:10_000}),
      page.getByRole('tab',{name:'Файли',exact:true}).click(),
    ]);
    expect(saved.ok()).toBe(true);
    expect(await saved.json()).toMatchObject({status:'saved'});
    await expect.poll(() => readFileSync(join(a,'alpha.txt'),'utf8')).toBe('alpha saved\r\n');
    await page.getByRole('tab',{name:'Зміни',exact:true}).click();
    await page.getByRole('button',{name:'Зміни Git',exact:true}).click();
    await page.getByRole('button',{name:/Новий файл.*alpha\.txt/u}).click();
    await expect(page.locator('.monaco-diff-editor')).toBeVisible();
    await project(page,'B',b);
    await inspector(page);
    await expect(page.getByRole('button',{name:'beta.txt',exact:true})).toBeVisible();
    let release: () => void = () => undefined;
    const delayed = new Promise<void>(resolveRequest => {release = resolveRequest;});
    const isTreeA = (request: Request) => request.url().endsWith('/api/chat-tree') && request.postDataJSON()?.chat === chatA;
    let intercept = true;
    await page.route('**/api/chat-tree', async route => {
      if (!intercept || !isTreeA(route.request())) return route.continue();
      intercept = false;
      const response = await route.fetch();
      await delayed;
      await route.fulfill({response});
    });
    try {
      const seen = page.waitForRequest(isTreeA,{timeout:10_000});
      await page.getByRole('button',{name:'A',exact:true}).click();
      await seen;
      await page.getByRole('button',{name:'B',exact:true}).click();
      await inspector(page);
      await expect(page.getByRole('button',{name:'beta.txt',exact:true})).toBeVisible();
      const completed = page.waitForResponse(response => isTreeA(response.request()),{timeout:10_000});
      release();
      await (await completed).finished();
      await expect(page.getByRole('button',{name:'beta.txt',exact:true})).toBeVisible();
    } finally { release(); }
    await expect(page.getByRole('button',{name:'alpha.txt',exact:true})).toHaveCount(0);
    await expect(page.getByRole('tab',{name:'alpha.txt',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Новий чат',exact:true}).first().click();
    await expect(page.getByText('Робочу папку до цього чату ще не прив’язано.')).toBeVisible();
    await page.getByRole('button',{name:'Інтегрований термінал',exact:true}).click();
    await expect(page.getByText('Інтерактивний PowerShell доступний у десктопному Continuum.')).toBeVisible();
  } finally { await browser.close(); await web.close(); }
});

test('Windows: наскрізний сценарій проєктів, PowerShell, конфлікту та візуальних станів IDE', async ({}, info) => {
  test.skip(process.platform !== 'win32','Потрібна Windows із ConPTY.');
  const {directory,a,b} = fixture();
  const png = join(directory,'pixel.png');
  writeFileSync(png,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG9sAAAAASUVORK5CYII=','base64'));
  const application = await _electron.launch({args:['.'],env:{...process.env,CONTINUUM_DATA_DIR:directory},timeout:35_000});
  try {
    await application.evaluate(({dialog}, paths) => {
      dialog.showOpenDialog = async () => ({canceled:false,filePaths:[paths.shift() ?? '']});
      dialog.showMessageBox = async () => ({response:1,checkboxChecked:false});
    },[a,b,png]);
    const page = await application.firstWindow();
    await expect(page.getByRole('heading',{name:'Чим займемося?'})).toBeVisible();
    await project(page,'A');
    await inspector(page);
    await page.screenshot({path:info.outputPath('01-project-files.png')});
    await page.getByRole('button',{name:'alpha.txt',exact:true}).click();
    const editor = page.locator('.monaco-editor').first();
    await expect(editor).toBeVisible();
    await page.getByRole('button',{name:'Інтегрований термінал',exact:true}).click();
    await page.getByRole('button',{name:'Новий термінал',exact:true}).click();
    await expect(page.getByRole('tab',{name:'PowerShell 1',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Новий термінал',exact:true}).click();
    await expect(page.getByRole('tab',{name:'PowerShell 2',exact:true})).toBeVisible();
    await page.screenshot({path:info.outputPath('02-chat-editor-two-terminals.png')});
    const infoA = await page.evaluate(async () => {
      const state = await window.continuum.state();
      const chat = state.chats.find(row => row.projectId === state.projects?.find(p => p.name === 'A')?.id)!;
      const owner = {profile:state.profile,chat:chat.id};
      const list = await window.continuum.manualTerminal!({...owner,action:'list'});
      return {owner,list};
    });
    expect(infoA.list.map(item => item.cwd)).toEqual([a,a]);
    const targetA = {...infoA.owner,terminal:infoA.list[0].id};
    const outputA = () => page.evaluate(async target => (await window.continuum.manualTerminal!({...target,action:'read',offset:0})).text,targetA);
    const writeA = (text:string) => page.evaluate(({target,text}) => window.continuum.manualTerminal!({...target,action:'write',text}),{target:targetA,text});
    const prompt = `PS ${a}>`;
    await expect.poll(outputA,{timeout:15_000}).toContain(prompt);
    await writeA("Write-Output ('READY' + '_CONTINUUM'); Start-Sleep -Seconds 60; Write-Output ('SLEEP' + '_FINISHED')\r");
    await expect.poll(outputA,{timeout:15_000}).toContain('READY_CONTINUUM');
    await writeA('\u0003');
    await expect.poll(async () => (await outputA()).split('READY_CONTINUUM').at(-1),{timeout:15_000}).toContain(prompt);
    expect(await outputA()).not.toContain('SLEEP_FINISHED');
    await writeA('Write-Output (([char]0x0416).ToString() + [char]0x0438 + [char]0x0432 + "-CONTINUUM")\r');
    await expect.poll(outputA,{timeout:15_000}).toContain('Жив-CONTINUUM');
    await page.getByLabel('Автозбереження при втраті фокуса').uncheck();
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' user');
    writeFileSync(join(a,'alpha.txt'),'external\r\n');
    await expect(page.getByText('Файл змінився на диску. Правки залишилися у вкладці.')).toBeVisible();
    expect(readFileSync(join(a,'alpha.txt'),'utf8')).toBe('external\r\n');
    await page.screenshot({path:info.outputPath('03-save-conflict.png')});
    await page.getByRole('button',{name:'Порівняти версії'}).click();
    await expect(page.locator('.monaco-diff-editor')).toBeVisible();
    await page.screenshot({path:info.outputPath('04-diff.png')});
    await project(page,'B');
    await inspector(page);
    await expect(page.getByRole('button',{name:'beta.txt',exact:true})).toBeVisible();
    await expect(page.getByRole('tab',{name:'PowerShell 2',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'alpha.txt',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Інтегрований термінал',exact:true}).click();
    await page.getByRole('button',{name:'Новий термінал',exact:true}).click();
    await expect(page.getByRole('tab',{name:'PowerShell 1',exact:true})).toBeVisible();
    await expect(page.locator('.terminal-panel__details')).toContainText(b);
    const count = await page.evaluate(async () => (await window.continuum.state()).workspaces.length);
    await page.getByRole('button',{name:'Новий чат',exact:true}).first().click();
    await expect(page.getByText('Робочу папку до цього чату ще не прив’язано.')).toBeVisible();
    await page.getByRole('button',{name:'Додати вкладення',exact:true}).click();
    await expect(page.getByText('pixel.png',{exact:true})).toBeVisible();
    expect(await page.evaluate(async () => (await window.continuum.state()).workspaces.length)).toBe(count);
    await page.screenshot({path:info.outputPath('05-independent-chat.png')});
    await page.getByRole('button',{name:'A',exact:true}).click();
    await expect(page.getByRole('tab',{name:'PowerShell 2',exact:true})).toBeVisible();
    await page.getByRole('tab',{name:'Редактор',exact:true}).click();
    await expect(page.getByText('Файл змінився на диску. Правки залишилися у вкладці.')).toBeVisible();
    await page.getByRole('button',{name:'Дії проєкту A',exact:true}).click();
    await page.getByRole('menuitem',{name:'Налаштування проєкту',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Налаштування проєкту'})).toBeVisible();
    await page.screenshot({path:info.outputPath('06-project-settings.png')});
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Дії проєкту B',exact:true}).click();
    await page.getByRole('menuitem',{name:'Видалити проєкт',exact:true}).click();
    await page.getByLabel('Завершити термінали, активні запуски та плани проєкту').check();
    await page.getByRole('button',{name:'Підтвердити видалення',exact:true}).click();
    await expect(page.getByRole('button',{name:'B',exact:true})).toHaveCount(0);
    expect(existsSync(join(b,'beta.txt'))).toBe(true);
    expect(await page.evaluate(async () => (await window.continuum.state()).workspaces.length)).toBe(count - 1);
    await page.evaluate(async () => window.continuum.settings({...((await window.continuum.state()).settings),theme:'light'}));
    await expect(page.locator('[data-theme="light"]')).toBeVisible();
    await page.screenshot({path:info.outputPath('07-ide-light.png')});
    await application.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(900,680));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('08-ide-compact.png')});
  } finally { await application.close(); }
});

test('Windows: виробничий ZIP містить native ConPTY та завантажує node-pty з Electron', async () => {
  test.skip(process.platform !== 'win32','Потрібна Windows із ConPTY.');
  const {directory} = fixture();
  execFileSync('powershell.exe',['-NoProfile','-File','scripts/package.ps1'],{cwd:resolve('.'),windowsHide:true,timeout:95_000});
  const archive = resolve('release/Continuum-win-x64.zip');
  const contents = execFileSync('tar.exe',['-tf',archive],{encoding:'utf8',windowsHide:true});
  expect(contents).toContain('resources/app/node_modules/node-pty/prebuilds/win32-x64/conpty.node');
  execFileSync('tar.exe',['-xf',archive,'-C',directory],{windowsHide:true});
  const application = await _electron.launch({executablePath:join(directory,'Continuum-win-x64','Continuum.exe'),args:[],env:{...process.env,CONTINUUM_DATA_DIR:directory},timeout:35_000});
  try {
    const page = await application.firstWindow();
    const started = await page.evaluate(async () => {
      const chat = await window.continuum.newChat();
      const {profile} = await window.continuum.state();
      return window.continuum.manualTerminal!({action:'create',profile,chat:chat.id});
    });
    expect(started.pid).toBeGreaterThan(0);
    expect(started.shell).toMatch(/^(?:pwsh|powershell)\.exe$/iu);
  } finally { await application.close(); }
});
