import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { chromium } from 'playwright';
import type { Browser, BrowserContext, Page } from 'playwright';
import type { BrowserInspectElement, BrowserInspectReport, BrowserReport, BrowserReportElement } from '../contracts';
import { isBlockedSegment } from './workspaces';
import type { BrowserSnapshot } from './browser-state';

export function safeUrl(value: string) {
  const url = new URL(value);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || (['localhost','127.0.0.1','[::1]'].includes(url.hostname) && url.port === '11434')) throw new Error('Потрібна дозволена HTTP(S) адреса.');
  return url;
}

function cleanUrl(value: string) {
  try { const url = new URL(value); return url.origin + url.pathname; } catch { return ''; }
}

const emptyReport = (): BrowserReport => ({url:'',title:'',text:'',dom:'',accessibility:'',console:[],network:[],tabs:[]});

class BrowserService {
  private context?: BrowserContext;
  private page?: Page;
  private readonly tabs = new Map<Page,string>();
  private origins = new Set<string>();
  private readonly pageLogs = new WeakMap<Page,{errors:string[];network:string[]}>();
  private readonly lastInspections = new WeakMap<Page, Record<string, unknown>>();

  constructor(private readonly launch: () => Promise<Browser>,private readonly canRequest?: (url:URL) => boolean) {}

  snapshot(): BrowserSnapshot {
    return [...this.tabs].flatMap(([tab,id]) => {
      const url = tab.url();
      return url.length <= 3000 && cleanUrl(url) && /^https?:/iu.test(url) ? [{id,url,active:tab === this.page}] : [];
    }).slice(0,16);
  }

  async restore(tabs:BrowserSnapshot) {
    let active:Page | undefined;
    for (const saved of tabs) {
      if (this.canRequest && !this.canRequest(safeUrl(saved.url))) continue;
      const previous = this.page;
      try {
        await this.go(saved.url,true);
      } catch (error) {
        if (!this.context) throw error;
        if (this.page !== previous) await this.page?.close().catch(() => undefined);
        continue;
      }
      if (!this.page) continue;
      this.tabs.set(this.page,saved.id);
      if (saved.active) active = this.page;
    }
    if (active) this.page = active;
  }

  async close() {
    const context = this.context;
    await context?.close();
    if (this.context === context) {
      this.context = undefined;
      this.page = undefined;
      this.origins.clear();
      this.tabs.clear();
    }
  }

  async go(value: string, newTab = false) {
    const url = safeUrl(value);
    if (this.canRequest && !this.canRequest(url)) throw new Error('Адреса поза дозволеними сайтами цього чату.');
    if (newTab && this.tabs.size >= 16) throw new Error('Досягнуто межі відкритих вкладок.');
    this.origins.add(url.origin);
    try {
      if (!this.context) {
        const browser = await this.launch();
        this.context = await browser.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:800}});
        const context = this.context;
        context.on('close', () => {
          if (this.context !== context) return;
          this.context = undefined;
          this.page = undefined;
          this.tabs.clear();
          this.origins.clear();
        });
        this.context.setDefaultTimeout(5000);
        this.context.on('page',page => this.observe(page));
        await this.context.route('**/*', route => {
          const request = route.request();
          const url = new URL(request.url());
          return this.origins.has(url.origin) && (!this.canRequest || this.canRequest(url)) && ['GET','HEAD'].includes(request.method()) ? route.continue() : route.abort();
        });
        await this.context.routeWebSocket('**/*',route => route.close());
      }
      if (newTab || !this.page || this.page.isClosed()) this.page = await this.context.newPage();
      await this.page?.goto(url.href,{waitUntil:'domcontentloaded',timeout:12000});
    } catch (error) {
      if (!this.page || this.page.isClosed()) await this.close();
      throw error;
    }
    return this.report();
  }

  private observe(page: Page) {
    if (this.tabs.size >= 16) {
      void page.close().catch(() => undefined);
      return;
    }
    this.tabs.set(page, randomUUID());
    page.on('close', () => {
      this.tabs.delete(page);
      if (this.page === page) this.page = [...this.tabs.keys()].at(-1);
    });
    const logs = {errors:[] as string[],network:[] as string[]};
    this.pageLogs.set(page,logs);
    page.on('pageerror',error => logs.errors = [error.name + ': ' + error.message.slice(0,180),...logs.errors].slice(0,20));
    page.on('console',message => {
      if (message.type() === 'error') logs.errors = [message.text().slice(0,180),...logs.errors].slice(0,20);
    });
    page.on('response',response => {
      if (response.status() >= 400) logs.network = [response.status() + ' ' + cleanUrl(response.url()),...logs.network].slice(0,20);
    });
  }

  async report(screenshot = false, page = this.page): Promise<BrowserReport> {
    if (!page || page.isClosed()) return emptyReport();
    this.assertPageAllowed(page);
    const [title,text,dom,accessibility,layout,elements] = await Promise.all([
      page.title(),
      page.locator('body').innerText().then(text => text.slice(0,9000)),
      page.locator('body').evaluate(body => Array.from(body.querySelectorAll('main, section, article, h1, h2, h3, p, a, button, img, input, form')).slice(0,200).map(element => ({
        tag:element.tagName.toLowerCase(), id:element.id, class:element.getAttribute('class'), role:element.getAttribute('role'),
      }))).then(data => JSON.stringify(data,null,2)),
      page.locator('body').ariaSnapshot().then(value => value.slice(0,9000)),
      page.evaluate(() => ({
        viewportWidth:innerWidth,
        viewportHeight:innerHeight,
        documentWidth:document.documentElement.scrollWidth,
        horizontalOverflow:document.documentElement.scrollWidth > innerWidth,
      })),
      page.locator('body').evaluate(body => {
        if (typeof body?.querySelectorAll !== 'function' || typeof getComputedStyle !== 'function') return [];
        return Array.from(body.querySelectorAll('main, header, nav, section, article, aside, footer, form, h1, h2, h3, p, a, button, img, input'))
          .slice(0,30)
          .map(element => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            const styles: Record<string,string> = {
              display:style.display,
              position:style.position,
              width:style.width,
              height:style.height,
              backgroundColor:style.backgroundColor,
              color:style.color,
              overflowX:style.overflowX,
              visibility:style.visibility,
              opacity:style.opacity,
            };
            if (style.display.includes('flex')) {
              styles.flexDirection = style.flexDirection;
              styles.alignItems = style.alignItems;
              styles.justifyContent = style.justifyContent;
            }
            if (style.display.includes('grid')) {
              styles.gridTemplateColumns = style.gridTemplateColumns;
            }
            return {
              tag:element.tagName.toLowerCase(),
              id:element.id,
              class:element.getAttribute('class'),
              role:element.getAttribute('role'),
              parentTag:element.parentElement ? element.parentElement.tagName.toLowerCase() : null,
              bounds:{x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)},
              styles,
            };
          });
      }).then(data => (Array.isArray(data) ? data : []) as BrowserReportElement[]).catch(() => [] as BrowserReportElement[]),
    ]);
    this.assertPageAllowed(page);
    const tabs = await Promise.all([...this.tabs].filter(([tab]) => this.isPageAllowed(tab)).map(async ([tab,id]) => ({
      id, url:cleanUrl(tab.url()), title:await tab.title().catch(() => ''), active:tab === page,
    })));
    const logs = this.pageLogs.get(page);
    return {
      url:cleanUrl(page.url()),
      title,
      text,
      dom,
      accessibility,
      console:logs?.errors ?? [],
      network:logs?.network ?? [],
      tabs,
      layout,
      elements,
      lastInspection:this.lastInspections.get(page),
      screenshot:screenshot ? (await page.screenshot({type:'jpeg',quality:85})).toString('base64') : undefined,
    };
  }

  private isPageAllowed(page:Page) {
    if (!this.canRequest) return true;
    try { return this.canRequest(safeUrl(page.url())); } catch { return false; }
  }

  private assertPageAllowed(page:Page) {
    if (!this.isPageAllowed(page)) throw new Error('Доступ до сайту відкликано або сторінка недоступна.');
  }

  async action(action: string, value?: string, second?: string): Promise<BrowserReport> {
    if ((action === 'go' || action === 'new-tab') && value) return this.go(value, action === 'new-tab');
    if (action === 'close') {
      await this.close();
      return emptyReport();
    }
    if (action === 'report' || action === 'screenshot') return this.report(action === 'screenshot');
    if (action === 'inspect-view') {
      const tab = value ? [...this.tabs].find(([,id]) => id === value)?.[0] : this.page;
      if (!tab || tab.isClosed()) throw new Error('Вкладка цього чату недоступна.');
      return this.report(second === 'image',tab);
    }
    const page = this.page;
    if (!page || page.isClosed()) throw new Error('Відкрийте дозволену сторінку.');
    if (action !== 'switch' && action !== 'close-tab') this.assertPageAllowed(page);
    if (action === 'back') await page.goBack({waitUntil:'domcontentloaded',timeout:10000});
    if (action === 'forward') await page.goForward({waitUntil:'domcontentloaded',timeout:10000});
    if (action === 'reload') await page.reload({waitUntil:'domcontentloaded',timeout:10000});
    if (action === 'click' && value) {
      const target = page.locator(value).first();
      if (this.canRequest && await target.evaluate(element => Boolean(element.closest('form') || ('form' in element && element.form)))) {
        throw new Error('Агент не натискає елементи всередині форм.');
      }
      await target.click();
    }
    if (action === 'click-point' && value && second) {
      const viewport = page.viewportSize();
      const x = Number(value);
      const y = Number(second);
      if (!viewport || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) throw new Error('Координати поза сторінкою.');
      await page.mouse.click(x * viewport.width,y * viewport.height);
    }
    if (action === 'type' && value && second !== undefined) {
      const input = page.locator(value).first();
      if (await input.getAttribute('type') === 'password') throw new Error('Поле пароля недоступне.');
      await input.fill(second);
    }
    if (action === 'scroll') await page.mouse.wheel(0,Math.max(-2000,Math.min(2000,Number(value) || 500)));
    if (action === 'viewport') await page.setViewportSize({width:Math.max(320,Math.min(2400,Number(value)||1280)),height:Math.max(300,Math.min(1600,Number(second)||800))});
    if (action === 'switch') {
      const tab = [...this.tabs].find(([,id]) => id === value)?.[0];
      if (!tab) throw new Error('Вкладка недоступна.');
      this.assertPageAllowed(tab);
      this.page = tab;
    }
    if (action === 'close-tab') {
      const tab = value ? [...this.tabs].find(([,id]) => id === value)?.[0] : page;
      if (!tab) throw new Error('Вкладка недоступна.');
      await tab.close();
    }
    const report = await this.report(action === 'screenshot');
    if (action === 'tabs') report.text = (this.context?.pages() ?? []).map((tab,index) => index + '  ' + cleanUrl(tab.url())).join('\n');
    if (action === 'inspect' && value) {
      const locator = page.locator(value);
      const count = await locator.count();
      let inspected: Record<string, unknown>;
      if (count === 0) {
        inspected = {
          selector:value,
          found:false,
          count:0,
          bounds:null,
          styles:null,
          parent:null,
          layout:report.layout,
        };
      } else {
        const item = locator.first();
        const bounds = await item.boundingBox();
        const details = await item.evaluate(element => {
          const readStyles = (node: Element) => {
            const s = getComputedStyle(node);
            return {
              display:s.display,
              position:s.position,
              width:s.width,
              height:s.height,
              color:s.color,
              backgroundColor:s.backgroundColor,
              fontSize:s.fontSize,
              margin:s.margin,
              padding:s.padding,
              overflow:s.overflow,
              overflowX:s.overflowX,
              zIndex:s.zIndex,
              flexDirection:s.flexDirection,
              alignItems:s.alignItems,
              justifyContent:s.justifyContent,
              gridTemplateColumns:s.gridTemplateColumns,
              visibility:s.visibility,
              opacity:s.opacity,
            };
          };
          const parentEl = element.parentElement;
          const parentRect = parentEl ? parentEl.getBoundingClientRect() : null;
          const matchingSelectors: Array<{ source: string; selector: string; inline: boolean }> = [];
          let inspectedRules = 0;
          const inspectRules = (rules: CSSRuleList, source: string, inline: boolean, depth: number) => {
            for (const rule of Array.from(rules)) {
              if (inspectedRules++ >= 400 || matchingSelectors.length >= 8) break;
              if ('selectorText' in rule && typeof rule.selectorText === 'string') {
                try {
                  if (element.matches(rule.selectorText)) matchingSelectors.push({ source, selector: rule.selectorText.slice(0, 180), inline });
                } catch {}
              }
              if (depth < 3 && 'cssRules' in rule && rule.cssRules instanceof CSSRuleList) {
                inspectRules(rule.cssRules, source, inline, depth + 1);
              }
            }
          };
          for (const sheet of Array.from(document.styleSheets).slice(0, 24)) {
            if (sheet.disabled || inspectedRules >= 400 || matchingSelectors.length >= 8) continue;
            try {
              const url = new URL(sheet.href ?? document.URL);
              if (url.origin === location.origin) inspectRules(sheet.cssRules, url.pathname.slice(0, 240), sheet.href === null, 0);
            } catch {}
          }
          return {
            styles:readStyles(element),
            matchingSelectors,
            textSnippet:(element.textContent ?? '').trim().slice(0,140),
            parent:parentEl ? {
              tag:parentEl.tagName.toLowerCase(),
              id:parentEl.id,
              class:parentEl.getAttribute('class'),
              bounds:parentRect ? {x:Math.round(parentRect.x),y:Math.round(parentRect.y),width:Math.round(parentRect.width),height:Math.round(parentRect.height)} : null,
              styles:readStyles(parentEl),
            } : null,
          };
        });
        inspected = {
          selector:value,
          found:true,
          count,
          bounds,
          matchingSelectors:details.matchingSelectors,
          styles:details.styles,
          parent:details.parent,
          textSnippet:details.textSnippet,
          layout:report.layout,
        };
      }
      this.lastInspections.set(page, inspected);
      report.lastInspection = inspected;
      report.text = JSON.stringify(inspected,null,2);
    }
    return report;
  }
}

export class BrowserSessionManager {
  private browser?: Promise<Browser>;
  private closing?: Promise<void>;
  private readonly sessions = new Map<string,{service:BrowserService; pending:Promise<unknown>; restored:boolean; idle?:ReturnType<typeof setTimeout>}>();

  constructor(
    private readonly launchBrowser = () => chromium.launch({channel:'chromium',headless:true,chromiumSandbox:true,args:['--disable-background-networking']}),
    private readonly persistence?: {load(key:string):Promise<BrowserSnapshot>;save(key:string,tabs:BrowserSnapshot):Promise<void>},
  ) {}

  private launch() {
    if (!this.browser) {
      const browser = this.launchBrowser();
      this.browser = browser;
      const clear = () => {
        if (this.browser === browser) this.browser = undefined;
      };
      void browser.then(instance => instance.on('disconnected',clear),clear);
    }
    return this.browser;
  }

  action(chatId:string, action:string, value?:string, second?:string, scope?:{key:string;persistent?:boolean;canRequest?:(url:URL)=>boolean;authorize?:()=>void}) {
    if (this.closing) throw new Error('Браузерні сесії закриваються.');
    const key = scope?.key ?? chatId;
    const persistent = Boolean(scope && (scope.persistent ?? !scope.canRequest) && this.persistence);
    let session = this.sessions.get(key);
    if (!session) {
      if (!persistent && ['report','close','screenshot'].includes(action)) return Promise.resolve(emptyReport());
      session = {service:new BrowserService(() => this.launch(),scope?.canRequest),pending:Promise.resolve(),restored:false};
      this.sessions.set(key,session);
    }
    const current = session;
    const {service,pending} = current;
    clearTimeout(current.idle);
    const result = pending.then(async () => {
      if (this.sessions.get(key) !== current) throw new Error('Браузерну сесію закрито.');
      scope?.authorize?.();
      if (persistent && !current.restored && action !== 'close') {
        const tabs = await this.persistence!.load(key);
        scope?.authorize?.();
        if (this.sessions.get(key) !== current) throw new Error('Браузерну сесію закрито.');
        await service.restore(tabs);
        current.restored = true;
      }
      const report = await service.action(action,value,second);
      if (persistent && !['report','screenshot','inspect-view','inspect','tabs','viewport','scroll','type'].includes(action)) {
        await this.persistence!.save(key,service.snapshot());
      }
      return report;
    });
    session.pending = result.catch(() => undefined);
    if (scope?.canRequest || persistent) {
      const tail = session.pending;
      void tail.then(() => {
        if (this.sessions.get(key) !== current || current.pending !== tail) return;
        current.idle = setTimeout(() => {
          if (this.sessions.get(key) !== current) return;
          this.sessions.delete(key);
          void service.close().catch(() => undefined);
        },20 * 60_000).unref();
      });
    }
    return result;
  }

  async closeChat(key: string) {
    const sessions = [...this.sessions.entries()].filter(([id]) => id === key || id.startsWith(key + ':'));
    await Promise.all(sessions.map(async ([id, session]) => {
      clearTimeout(session.idle);
      await session.pending;
      clearTimeout(session.idle);
      await session.service.close();
      if (this.sessions.get(id) === session) this.sessions.delete(id);
    }));
  }

  hasSession(key: string) {
    return this.sessions.has(key);
  }

  async taskPreview(key:string,authorize:()=>void) {
    const session = this.sessions.get(key);
    if (!session) return emptyReport();
    await session.pending;
    authorize();
    if (this.sessions.get(key) !== session) return emptyReport();
    return session.service.report(true);
  }

  close() {
    if (this.closing) return this.closing;
    this.closing = (async () => {
      const browser = this.browser;
      const pending = [...this.sessions.values()].map(session => session.pending);
      for (const session of this.sessions.values()) clearTimeout(session.idle);
      this.sessions.clear();
      await Promise.allSettled([browser?.then(instance => instance.close()),...pending]);
      if (this.browser === browser) this.browser = undefined;
    })().finally(() => { this.closing = undefined; });
    return this.closing;
  }
}

const staticMimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const selector=z.string().trim().min(1).max(200);
export const previewSteps=z.array(z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('click'),selector}),
  z.strictObject({action:z.literal('fill'),selector,value:z.string().max(300)}),
  z.strictObject({action:z.literal('select'),selector,value:z.string().max(100)}),
  z.strictObject({action:z.literal('press'),selector,value:z.enum(['Enter','Escape','Space','Tab'])}),
  z.strictObject({action:z.literal('reload')}),
  z.strictObject({action:z.literal('visible'),selector}),
  z.strictObject({action:z.literal('hidden'),selector}),
])).max(24);

export async function inspectRenderedPage(options: {
  steps?:z.infer<typeof previewSteps>;
  authorize?:()=>void;
  url?: string;
  workspaceRoot?: string;
  entryFile?: string;
  selectors: string[];
  viewport?: { width: number; height: number };
  screenshot?: boolean;
}): Promise<BrowserInspectReport> {
  const steps=previewSteps.parse(options.steps??[]);
  if(steps.length && (!options.workspaceRoot || !options.entryFile || options.url || !options.authorize)) throw new Error('Дії доступні лише в ізольованому перегляді файлу проєкту.');
  options.authorize?.();
  const width = Math.max(320, Math.min(2400, options.viewport?.width ?? 1280));
  const height = Math.max(300, Math.min(1600, options.viewport?.height ?? 800));
  let server: ReturnType<typeof createServer> | undefined;
  let targetUrl = options.url ?? '';

  if (options.workspaceRoot && options.entryFile) {
    const realRoot = realpathSync.native(options.workspaceRoot);
    const cleanEntry = options.entryFile.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
    server = createServer((req, res) => {
      try {
        const reqPath = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname).replace(/^\/+/u, '') || cleanEntry;
        const parts = reqPath.split('/').filter(Boolean);
        if (!parts.length || parts.some(p => p === '.' || p === '..' || isBlockedSegment(p))) {
          res.writeHead(403).end();
          return;
        }
        const candidate = resolve(realRoot, ...parts);
        const rel = relative(realRoot, candidate);
        if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || !existsSync(candidate)) {
          res.writeHead(404).end();
          return;
        }
        const stat = lstatSync(candidate);
        if (!stat.isFile() || stat.isSymbolicLink()) {
          res.writeHead(403).end();
          return;
        }
        const realFile = realpathSync.native(candidate);
        const realRel = relative(realRoot, realFile);
        if (realRel === '..' || realRel.startsWith('..' + sep) || isAbsolute(realRel) || realRel.split(sep).some(isBlockedSegment)) {
          res.writeHead(403).end();
          return;
        }
        const mime = staticMimeTypes[extname(candidate).toLowerCase()] ?? 'application/octet-stream';
        res.writeHead(200, { 'Content-Type': mime }).end(readFileSync(candidate));
      } catch {
        res.writeHead(500).end();
      }
    });
    await new Promise<void>((res, rej) => {
      server!.once('error', rej);
      server!.listen(0, '127.0.0.1', () => {
        server!.off('error', rej);
        res();
      });
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Не вдалося запустити тимчасовий локальний сервер інспекції.');
    targetUrl = `http://127.0.0.1:${addr.port}/${cleanEntry}`;
  }

  const parsedUrl = safeUrl(targetUrl);
  const allowedOrigin = parsedUrl.origin;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      channel: 'chromium',
      headless: true,
      chromiumSandbox: true,
      args: ['--disable-background-networking'],
    });
    const context = await browser.newContext({
      viewport: { width, height },
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await context.routeWebSocket('**/*',route => route.close());
    await context.route('**/*', route => {
      const req = route.request();
      try {
        const origin = new URL(req.url()).origin;
        return origin === allowedOrigin && ['GET', 'HEAD'].includes(req.method()) ? route.continue() : route.abort();
      } catch {
        return route.abort();
      }
    });
    page.on('pageerror', err => {
      pageErrors.push(`${err.name}: ${err.message.slice(0, 200)}`);
    });
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200));
    });

    options.authorize?.();
    await page.goto(parsedUrl.href, { waitUntil: 'load', timeout: 10000 });
    await page.waitForTimeout(80);

    for(const [index,step] of steps.entries()){
      options.authorize?.();
      if(new URL(page.url()).origin!==allowedOrigin) throw new Error('Сторінка вийшла за межі перегляду.');
      try{
        if(step.action==='reload') await page.reload({waitUntil:'load'});
        else {
          const locator=page.locator(step.selector);
          if(step.action==='fill') await locator.fill(step.value);
          else if(step.action==='select') await locator.selectOption(step.value);
          else if(step.action==='press') await locator.press(step.value);
          else if(step.action==='click') await locator.click();
          else await locator.waitFor({state:step.action});
        }
      }catch{
        throw new Error('Не пройдено крок '+(index+1)+' ('+step.action+') у локальному перегляді.');
      }
    }
    options.authorize?.();
    const layout = await page.evaluate(() => ({
      collapsedLayout: Array.from(document.querySelectorAll('main,[role="main"]')).some(main=>{
        const rect=main.getBoundingClientRect();
        return window.innerWidth>=960 && rect.width>0 && rect.width<window.innerWidth*.3 &&
          Array.from(main.querySelectorAll('button')).some(button=>{
            const box=button.getBoundingClientRect();
            return box.width>0 && box.width<60 && box.height>Math.max(120,box.width*4) &&
              getComputedStyle(button).writingMode==='horizontal-tb' && (button.textContent??'').trim().length>=6;
          });
      }),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
    }));

    const elements: BrowserInspectElement[] = [];
    for (const selector of options.selectors.slice(0, 15)) {
      const locator = page.locator(selector);
      const count = await locator.count();
      if (count === 0) {
        elements.push({ selector, found: false, count: 0, boundingBox: null, computedStyles: {}, textSnippet: '' });
        continue;
      }
      const first = locator.first();
      const box = await first.boundingBox();
      const details = await first.evaluate(el => {
        const s = getComputedStyle(el);
        return {
          computedStyles: {
            display: s.display,
            position: s.position,
            width: s.width,
            height: s.height,
            margin: s.margin,
            padding: s.padding,
            color: s.color,
            backgroundColor: s.backgroundColor,
            fontSize: s.fontSize,
            overflow: s.overflow,
            overflowX: s.overflowX,
            zIndex: s.zIndex,
            flexDirection: s.flexDirection,
            alignItems: s.alignItems,
            justifyContent: s.justifyContent,
            gridTemplateColumns: s.gridTemplateColumns,
            visibility: s.visibility,
            opacity: s.opacity,
          },
          textSnippet: (el.textContent ?? '').trim().slice(0, 140),
        };
      });
      elements.push({
        selector,
        found: true,
        count,
        boundingBox: box ? { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } : null,
        computedStyles: details.computedStyles,
        textSnippet: details.textSnippet,
      });
    }

    return {
      url: options.entryFile ? options.entryFile : cleanUrl(page.url()),
      viewport: { width, height },
      consoleErrors: consoleErrors.slice(0, 10),
      pageErrors: pageErrors.slice(0, 10),
      collapsedLayout: layout.collapsedLayout,
      horizontalOverflow: layout.horizontalOverflow,
      documentWidth: layout.documentWidth,
      viewportWidth: layout.viewportWidth,
      elements,
      screenshot:options.screenshot ? (await page.screenshot({type:'jpeg',quality:85})).toString('base64') : undefined,
    };
  } finally {
    await browser?.close().catch(() => undefined);
    if (server) {
      server.closeAllConnections();
      await new Promise<void>(res => server!.close(() => res()));
    }
  }
}


