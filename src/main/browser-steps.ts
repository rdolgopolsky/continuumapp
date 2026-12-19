import type { Tool } from './ollama';
import { analyzeBrowserRequirements } from './browser-verification';

function action(action: string, args: Record<string, unknown> = {}): Tool {
  return { function: { name: 'browser_tab', arguments: { action, ...args } } };
}

function viewport(text: string) {
  const match = /(?:viewport(?: на)?|ширині)\s+(\d{3,4})(?:\s*[x×х]\s*|\s+(?:і|та) висоті )(\d{3,4})/iu.exec(text);
  return match && { width: Number(match[1]), height: Number(match[2]) };
}

export function tabSequence(text: string) {
  const urls = text.match(/https?:\/\/[^\s,]+/gu)?.map(url => url.replace(/[.]$/u, ''));
  if (urls?.length !== 2 || !/(?:new-tab|другу вкладку|нову вкладку)/iu.test(text) ||
      /(?:^|\s)(?:не|якщо|if|not|або|чи)\s|[?]/iu.test(text)) return;
  const switching = /(?:перемкнись|переключись|switch)\s+(?:на |to )?(?:першу|first).{0,40}?(?:назад|повернись|back)\s+(?:на |to )?(?:другу|second)/iu.exec(text);
  if (!switching || switching.index < text.indexOf(urls[1])) return;
  const tail = text.slice(switching.index + switching[0].length);
  const click = /(?:натисни|click)\s+(?:на )?(#[\w-]+)(?=\s|,|$)/iu.exec(tail);
  if (!click || tail.match(/#[\w-]+/gu)?.some(id => id !== click[1])) return;
  const ordered = [{index:click.index,call:action('click',{selector:click[1]})}];
  const size = viewport(tail);
  const req = analyzeBrowserRequirements(tail);
  if (req.needsViewport && !size) return;
  if (size) ordered.push({index:tail.search(/viewport|ширині/iu),call:action('viewport',size)});
  if (req.needsInspect) ordered.push({index:tail.search(/inspect|dom|computed styles/iu),call:action('inspect',{selector:click[1]})});
  if (req.needsScroll) ordered.push({index:tail.search(/scroll|прокрут/iu),call:action('scroll',{deltaY:500})});
  if (req.needsScreenshot) ordered.push({index:tail.search(/screenshot|скр[іи]ншот/iu),call:action('screenshot')});
  if (ordered.some(step => step.index < 0)) return;
  return [
    action('go',{url:urls[0]}), action('new-tab',{url:urls[1]}),
    action('switch'), action('switch'), ...ordered.sort((a,b) => a.index - b.index).map(step => step.call),
  ];
}

export function layoutChecks(text: string, after: boolean) {
  const requirements = analyzeBrowserRequirements(text);
  const size = viewport(text);
  const urls = text.match(/https?:\/\/[^\s,]+/gu);
  if (!size || urls?.length !== 1 || !requirements.needsPostEditRecheck || !requirements.expectsTwoScreenshots ||
      !requirements.expectsNoOverflow || requirements.needsClick || requirements.needsNewTab) return [];
  const url = urls[0].replace(/[.]$/u, '');
  if (!URL.canParse(url)) return [];
  const selector = /стилі\s+([.#][\w-]+)/iu.exec(text)?.[1];
  const checks = [action('go',{url}), action('viewport',size)];
  if (requirements.needsInspect) checks.push(action('inspect',{selector:selector ?? 'body'}));
  checks.push(action('screenshot'));
  if (after) {
    const widths = new Set([size.width]);
    for (const m of text.matchAll(/на ширин[іах]+\s+(\d{3,4})(?:\s*(?:,|та|і)\s*(\d{3,4}))?/giu)) {
      for (const width of m.slice(1).map(Number)) {
        if (!width || widths.has(width)) continue;
        widths.add(width);
        checks.push(action('viewport',{width,height:size.height}),action('screenshot'));
      }
    }
  }
  return checks;
}
