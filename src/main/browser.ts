import { chromium } from 'playwright';
import type { BrowserContext, Page } from 'playwright';
import type { BrowserReport } from '../contracts';

function safeUrl(value: string) {
  const url = new URL(value);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || (['localhost','127.0.0.1','[::1]'].includes(url.hostname) && url.port === '11434')) throw new Error('Потрібна дозволена HTTP(S) адреса.');
  return url;
}

function cleanUrl(value: string) {
  try { const url = new URL(value); return url.origin + url.pathname; } catch { return ''; }
}

export class BrowserService {
  context?: BrowserContext;
  page?: Page;
  origins = new Set<string>();
  errors: string[] = [];
  network: string[] = [];

  constructor(private readonly directory: string) {}

  async close() {
    const context = this.context;
    this.context = undefined;
    this.page = undefined;
    this.origins.clear();
    await context?.close();
  }

  async go(value: string) {
    const url = safeUrl(value);
    this.origins.add(url.origin);
    try {
      if (!this.context) {
        this.context = await chromium.launchPersistentContext(this.directory,{headless:false,chromiumSandbox:true,serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:800},args:['--disable-background-networking']});
        this.context.setDefaultTimeout(5000);
        this.context.on('page',page => this.observe(page));
        await this.context.route('**/*', route => {
          const request = route.request();
          const origin = new URL(request.url()).origin;
          return this.origins.has(origin) && ['GET','HEAD'].includes(request.method()) ? route.continue() : route.abort();
        });
        await this.context.routeWebSocket('**/*',route => route.close());
        this.page = this.context.pages()[0] ?? await this.context.newPage();
        this.observe(this.page);
      }
      await this.page?.goto(url.href,{waitUntil:'domcontentloaded',timeout:12000});
    } catch (error) {
      if (!this.page || this.page.isClosed()) await this.close();
      throw error;
    }
    return this.report();
  }

  private observe(page: Page) {
    page.on('pageerror',error => this.errors = [error.name + ': ' + error.message.slice(0,180),...this.errors].slice(0,20));
    page.on('response',response => {
      if (response.status() >= 400) this.network = [response.status() + ' ' + cleanUrl(response.url()),...this.network].slice(0,20);
    });
  }

  async report(screenshot = false): Promise<BrowserReport> {
    const page = this.page;
    if (!page || page.isClosed()) throw new Error('Спочатку відкрийте сторінку.');
    const [title,text,dom,accessibility] = await Promise.all([
      page.title(),
      page.locator('body').innerText().then(text => text.slice(0,9000)),
      page.locator('body').evaluate(body => Array.from(body.querySelectorAll('main, section, article, h1, h2, h3, p, a, button, img, input, form')).slice(0,200).map(element => ({
        tag:element.tagName.toLowerCase(), id:element.id, class:element.getAttribute('class'), role:element.getAttribute('role'),
      }))).then(data => JSON.stringify(data,null,2)),
      page.locator('body').ariaSnapshot().then(value => value.slice(0,9000)),
    ]);
    return {url:cleanUrl(page.url()),title,text,dom,accessibility,console:this.errors,network:this.network,screenshot:screenshot ? (await page.screenshot({type:'jpeg',quality:75})).toString('base64') : undefined};
  }

  async action(action: string, value?: string, second?: string): Promise<BrowserReport> {
    if (action === 'go' && value) return this.go(value);
    if (action === 'close') {
      await this.close();
      return {url:'',title:'',text:'',dom:'',accessibility:'',console:[],network:[]};
    }
    const page = this.page;
    if (!page || page.isClosed()) throw new Error('Відкрийте дозволену сторінку.');
    if (action === 'back') await page.goBack({waitUntil:'domcontentloaded',timeout:10000});
    if (action === 'click' && value) await page.locator(value).first().click();
    if (action === 'type' && value && second !== undefined) {
      const input = page.locator(value).first();
      if (await input.getAttribute('type') === 'password') throw new Error('Поле пароля недоступне.');
      await input.fill(second);
    }
    if (action === 'scroll') await page.mouse.wheel(0,Math.max(-2000,Math.min(2000,Number(value) || 500)));
    if (action === 'viewport') await page.setViewportSize({width:Math.max(320,Math.min(2400,Number(value)||1280)),height:Math.max(300,Math.min(1600,Number(second)||800))});
    if (action === 'switch') {
      const tab = this.context?.pages()[Number(value)];
      if (!tab) throw new Error('Вкладка недоступна.');
      this.page = tab;
      await tab.bringToFront();
    }
    if (action === 'close-tab') {
      if ((this.context?.pages().length ?? 0) < 2) return this.action('close');
      await page.close();
      this.page = this.context?.pages()[0];
    }
    const report = await this.report(action === 'screenshot');
    if (action === 'tabs') report.text = (this.context?.pages() ?? []).map((tab,index) => index + '  ' + cleanUrl(tab.url())).join('\n');
    if (action === 'inspect' && value) {
      const item = page.locator(value).first();
      report.text = JSON.stringify({bounds:await item.boundingBox(),styles:await item.evaluate(element => {
        const style = getComputedStyle(element);
        return {display:style.display,position:style.position,width:style.width,height:style.height,color:style.color,margin:style.margin,padding:style.padding,alignItems:style.alignItems,justifyContent:style.justifyContent};
      })},null,2);
    }
    return report;
  }
}


