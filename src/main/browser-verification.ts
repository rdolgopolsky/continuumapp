import type { AgentOperation } from '../contracts';

export interface BrowserRequirements {
  expectsBrowserTab: boolean;
  needsOpen: boolean;
  needsNewTab: boolean;
  needsSwitch: boolean;
  needsViewport: boolean;
  needsInspect: boolean;
  needsClick: boolean;
  needsScroll: boolean;
  needsScreenshot: boolean;
  expectsTwoScreenshots: boolean;
  needsFileEdit: boolean;
  needsPostEditRecheck: boolean;
  expectsNoOverflow: boolean;
}

export interface BrowserVerificationInput {
  text: string;
  operations: AgentOperation[];
  modifiedFiles?: string[];
  hasBrowserTab: boolean;
  hasBrowserInspect: boolean;
  supportsVision: boolean;
  isStage?: boolean;
}

export interface BrowserVerificationResult {
  required: boolean;
  passed: boolean;
  missing: string[];
  summary: string;
  completedActions: string[];
  screenshotsCount: number;
  postEditRechecked: boolean;
  latestOverflow: boolean | null;
}

const writeToolNames = new Set([
  'workspace_apply_patch',
  'workspace_create_file',
  'workspace_write',
  'workspace_restore_revision',
]);

export function analyzeBrowserRequirements(text: string): BrowserRequirements {
  const src = text.trim();
  const expectsBrowserTab =
    /\bbrowser_tab\b/iu.test(src) ||
    /(?:нов[ауі]й?\s+вкладк|друг[ауої]й?\s+вкладк|tabid)/iu.test(src) ||
    (/https?:\/\/(?:127\.0\.0\.1|localhost)/iu.test(src) && /(?:відкрий|перевір|вклад|скриншот|скріншот)/iu.test(src));

  const needsNewTab = /(?:\bnew-tab\b|друг[ау]\s+вкладк|нов[уі]\s+вкладк)/iu.test(src);
  const needsSwitch = /(?:\bswitch\b|перемкн(?:ись|утися)|переключ(?:ись|итися))/iu.test(src);
  const needsViewport = /(?:на ширинах\s+\d{3,4}|at widths?\s+\d{3,4}|\bviewport\b|розмір(?:ів|і|ах)?\s+(?:вікна|екрана)|ширин[іау]\s+\d{3,4}|перевір[^\n]{0,40}\d{3,4}\s*(?:та|і|x|×)\s*\d{3,4})/iu.test(src);
  const needsInspect = /(?:\binspect\b|browser_inspect|computed\s*styles?|дослід(?:и|ити|ь)\s+dom|перевір(?:ити|ка)?\s+(?:dom|стил[іи]?)|dom\s*(?:\/|і|та)\s*стил[іи]?)/iu.test(src);
  const needsClick = /(?:\bclick\b|натисн(?:и|ути)\s+(?:на\s+)?[#.\w_-]+|клікн(?:и|ути))/iu.test(src);
  const needsScroll = /(?:\bscroll\b|прокрут(?:и|ити))/iu.test(src);
  const needsScreenshot = /(?:\bscreenshot\b|скриншот|скріншот)/iu.test(src);
  const expectsTwoScreenshots = /(?:два\s+скриншот|два\s+скріншот|новий\s+скриншот|новий\s+скріншот|до\s+та\s+після[^\n]{0,40}скр|скриншот[\s\S]{0,180}(?:новий\s+скриншот|після\s+правки))/iu.test(src);
  const needsFileEdit = /(?:усун[ь]?\s+[^\n]{0,40}переповнен|виправ\s+[^\n]{0,40}(?:css|style|стил|верстк|макет|помилк)|редагуй\s+[^\n]{0,40}css)/iu.test(src);
  const needsPostEditRecheck =
    needsFileEdit &&
    /(?:після\s+(?:правки|змін|редагування)|повторно|онови\s+сторінку|перезавантаж)/iu.test(src);
  const expectsNoOverflow = /(?:переповнен|overflow|scrollwidth)/iu.test(src);
  const needsOpen =
    expectsBrowserTab ||
    needsNewTab ||
    needsSwitch ||
    needsViewport ||
    needsInspect ||
    needsClick ||
    needsScroll ||
    needsScreenshot ||
    /(?:\bgo\b|відкрий\s+https?:)/iu.test(src);

  return {
    expectsBrowserTab,
    needsOpen,
    needsNewTab,
    needsSwitch,
    needsViewport,
    needsInspect,
    needsClick,
    needsScroll,
    needsScreenshot,
    expectsTwoScreenshots,
    needsFileEdit,
    needsPostEditRecheck,
    expectsNoOverflow,
  };
}

function opTimestamp(op: AgentOperation): number {
  return op.finishedAt ?? op.startedAt;
}

export function requestedWidths(text:string){
  const widths=new Set<number>();
  for(const match of text.matchAll(/(?:на ширин[іах]+|at widths?)\s+(\d{3,4}(?:\s*(?:,|та|і|and)\s*\d{3,4})+)/giu)){
    for(const value of match[1].match(/\d{3,4}/gu)??[]) widths.add(Number(value));
  }
  return widths;
}

export function affectsPage(op:AgentOperation){
  return Boolean(op.change) && !/\.(?:md|txt)$/iu.test(op.change?.path??'');
}

export function verifyBrowserCompletion(input: BrowserVerificationInput): BrowserVerificationResult {
  const req = analyzeBrowserRequirements(input.text);
  const completed = input.operations.filter(op => op.status === 'completed');
  const browserTabOps = completed.filter(op => op.tool === 'browser_tab');
  const browserInspectOps = completed.filter(op => op.tool === 'browser_inspect');
  const allBrowserOps = [...browserTabOps, ...browserInspectOps];
  const completedActions = allBrowserOps.map(op => `${op.tool}:${op.target ?? ''}`);
  const measurements = allBrowserOps.flatMap(op => {
    const match = / · (\d+)x\d+ · (no-overflow|overflow)$/u.exec(op.result ?? '');
    if (!match) return [];
    return [{ at: opTimestamp(op), collapsed:op.result?.includes('collapsed-layout'), width: Number(match[1]), overflow: match[2] === 'overflow' }];
  }).sort((a, b) => a.at - b.at);

  const latestOverflow = measurements.at(-1)?.overflow ?? null;

  const screenshotOps = completed.filter(op => Boolean(op.imageAttachment));
  const screenshotsCount = screenshotOps.length;
  const writeOps = completed.filter(op => writeToolNames.has(op.tool) && Boolean(op.change));
  const pageWrites = writeOps.filter(affectsPage);
  const lastEditAt = pageWrites.length ? Math.max(...pageWrites.map(opTimestamp)) : 0;

  let postEditRechecked = false;
  if (lastEditAt > 0) {
    postEditRechecked = allBrowserOps.some(
      op =>
        opTimestamp(op) >= lastEditAt &&
        (op.tool === 'browser_inspect' ||
          (op.tool === 'browser_tab' && ['reload', 'go', 'new-tab', 'inspect', 'screenshot', 'viewport'].includes(op.target ?? ''))),
    );
  }

  const actionRequest = req.expectsBrowserTab || /(?:відкри|оглянь|дослід|натисн|прокрут|зроби|змін|перевір|виправ|\b(?:open|inspect|click|scroll|resize|capture)\b)/iu.test(input.text);
  const expectsInteraction=/(?:перевір|протесту|test|verify|check)[^\n.]{0,120}(?:кноп|взаємод|створення|редагування|таймер|перемикання|натискан|button|interaction|timer|click)/iu.test(input.text) &&
    /браузер|сайт|веб|сторінк|browser|website|web app|html/iu.test(input.text);
  const unresolved=new Set<string>();
  for(const op of input.operations){
    if(op.tool!=='browser_inspect'||!op.browserScenario) continue;
    if(op.status==='failed' || (op.status==='completed' && opTimestamp(op)<lastEditAt)) unresolved.add(op.browserScenario);
    else if(op.status==='completed' && opTimestamp(op)>=lastEditAt) unresolved.delete(op.browserScenario);
  }
  const required = expectsInteraction || unresolved.size>0 || (
    !input.isStage
      ? req.needsOpen && actionRequest && (input.hasBrowserTab || input.hasBrowserInspect)
      : req.needsOpen && (req.expectsBrowserTab ? input.hasBrowserTab : input.hasBrowserInspect || input.hasBrowserTab));

  if (!required) {
    return {
      required: false,
      passed: true,
      missing: [],
      summary: 'Браузерні критерії не потрібні для цього запиту.',
      completedActions,
      screenshotsCount,
      postEditRechecked,
      latestOverflow,
    };
  }

  const missing: string[] = [];
  if(expectsInteraction && !allBrowserOps.some(op=>opTimestamp(op)>=lastEditAt &&
    (op.browserSteps?.some(s=>/^(click|fill|select|press)\b/u.test(s)) || (op.tool==='browser_tab' && op.target==='click'))))
    missing.push('Виконай інтерактивну перевірку після останньої зміни сторінки.');
  if(unresolved.size) missing.push('Не пройдено інтерактивних перевірок: '+unresolved.size+'. Повтори невдалі послідовності дій після виправлення.');

  if(!input.isStage && !req.expectsBrowserTab && input.hasBrowserInspect){
    const widths=requestedWidths(input.text);
    for(const width of widths){
      const latest=measurements.findLast(item=>item.width===width && item.at>=lastEditAt);
      if(!latest) missing.push('Перевірити ширину '+width+' після останньої зміни сторінки.');
      else if(latest.collapsed) missing.push('Виправити стиснуту основну колонку та кнопки на ширині '+width+'.');
      else if(latest.overflow && /адаптив|responsive/iu.test(input.text)) missing.push('Усунути горизонтальне переповнення на ширині '+width+'.');
    }
    if(/консол|console/iu.test(input.text) && /виправ|усун|fix/iu.test(input.text)){
      const errors=new Map<string,number>();
      for(const op of browserInspectOps){
        const match=/Помилок: (\d+) · (\d+)x/u.exec(op.result??'');
        if(match && opTimestamp(op)>=lastEditAt) errors.set(op.target+':'+match[2],Number(match[1]));
      }
      for(const [view,count] of errors) if(count) missing.push('Усунути помилки браузера ('+count+') і перевірити повторно '+view+'.');
    }
  }
  if (req.expectsBrowserTab && input.hasBrowserTab) {
    const explicitGo = /(?:\bgo\b|відкри[йт][^.!?\n]*https?:)/iu.test(input.text);
    if (!browserTabOps.some(op => op.target === 'go' || (!explicitGo && op.target === 'new-tab'))) {
      missing.push('Відкрити сторінку через browser_tab (action="go")');
    }
  } else if (req.needsOpen && !allBrowserOps.length) {
    missing.push('Відкрити або оглянути цільову сторінку');
  }

  if (req.needsNewTab && input.hasBrowserTab && !browserTabOps.some(op => op.target === 'new-tab')) {
    missing.push('Створити нову вкладку через browser_tab (action="new-tab")');
  }
  if (req.needsSwitch && input.hasBrowserTab && !browserTabOps.some(op => op.target === 'switch')) {
    missing.push('Перемкнутися між вкладками через browser_tab (action="switch")');
  }
  if (req.needsViewport) {
    const okViewport =
      browserTabOps.some(op => op.target === 'viewport') ||
      (!req.expectsBrowserTab && browserInspectOps.length > 0);
    if (!okViewport) {
      missing.push('Змінити розмір вікна через browser_tab (action="viewport")');
    }
  }
  if (req.needsInspect) {
    const okInspect =
      req.expectsBrowserTab && input.hasBrowserTab
        ? browserTabOps.some(op => op.target === 'inspect')
        : browserInspectOps.length > 0 || browserTabOps.some(op => op.target === 'inspect');
    if (!okInspect) {
      missing.push(
        req.expectsBrowserTab && input.hasBrowserTab
          ? 'Дослідити DOM і computed styles через browser_tab (action="inspect", selector=...)'
          : 'Дослідити DOM і computed styles (inspect / browser_inspect)',
      );
    }
  }
  if (req.needsClick && input.hasBrowserTab && !browserTabOps.some(op => op.target === 'click')) {
    missing.push('Натиснути елемент через browser_tab (action="click")');
  }
  if (req.needsScroll && input.hasBrowserTab && !browserTabOps.some(op => op.target === 'scroll')) {
    missing.push('Прокрутити сторінку через browser_tab (action="scroll")');
  }

  if (req.needsScreenshot && !input.supportsVision && req.expectsBrowserTab) {
    missing.push('Для підтвердження скриншота потрібна модель із підтримкою Vision.');
  } else if (req.needsScreenshot && input.supportsVision) {
    const hasTabShot = browserTabOps.some(op => op.target === 'screenshot' && Boolean(op.imageAttachment));
    if (req.expectsTwoScreenshots && !input.isStage) {
      const beforeAndAfter = lastEditAt > 0 && screenshotOps.some(op => opTimestamp(op) <= lastEditAt) &&
        screenshotOps.some(op => opTimestamp(op) >= lastEditAt) &&
        screenshotOps.filter(op => opTimestamp(op) >= lastEditAt).some(after =>
          screenshotOps.some(before => before !== after && opTimestamp(before) <= lastEditAt));
      if (screenshotsCount < 2 || (req.needsFileEdit && !beforeAndAfter)) {
        missing.push(
          input.hasBrowserTab
            ? 'Зробити скриншоти до та після редагування через browser_tab (action="screenshot")'
            : 'Зробити скриншоти до та після редагування',
        );
      }
    } else if (lastEditAt > 0 && !screenshotOps.some(op => opTimestamp(op) >= lastEditAt)) {
      missing.push(
        input.hasBrowserTab
          ? 'Зробити новий скриншот після редагування через browser_tab (action="screenshot")'
          : 'Зробити новий скриншот після редагування',
      );
    } else if (input.hasBrowserTab) {
      if (req.expectsBrowserTab ? !hasTabShot : screenshotsCount < 1) {
        missing.push('Зробити скриншот через browser_tab (action="screenshot")');
      }
    } else if (screenshotsCount < 1) {
      missing.push('Отримати скриншот для моделі Vision');
    }
  }

  if (req.needsFileEdit && !input.isStage) {
    const editedCount = writeOps.length + (input.modifiedFiles?.length ?? 0);
    if (editedCount === 0) {
      missing.push('Внести фактичні правки у файли через інструмент запису/патчу');
    }
  }

  if (req.needsPostEditRecheck && lastEditAt > 0) {
    const refreshAt = Math.min(...allBrowserOps.filter(
      op =>
        opTimestamp(op) >= lastEditAt &&
        ((op.tool === 'browser_inspect' && op.target !== 'currentTab') ||
          (op.tool === 'browser_tab' && ['reload', 'go', 'new-tab'].includes(op.target ?? ''))),
    ).map(opTimestamp));
    const inspectedAfterEdit = allBrowserOps.some(
      op =>
        opTimestamp(op) >= refreshAt &&
        (op.tool === 'browser_inspect' ||
          (op.tool === 'browser_tab' && ['inspect', 'screenshot', 'viewport'].includes(op.target ?? ''))),
    );
    if (!inspectedAfterEdit) {
      missing.push('Після редагування файлу оновити сторінку та повторно перевірити верстку/скриншот');
    }
    if (req.expectsNoOverflow) {
      const priorWidths = new Set(measurements.filter(item => item.overflow && item.at <= lastEditAt).map(item => item.width));
      if (!input.isStage) {
        for (const match of input.text.matchAll(/(?:на ширин[іах]+|at widths?)\s+(\d{3,4})(?:\s*(?:,|та|і|and)\s*(\d{3,4}))?/giu)) {
          priorWidths.add(Number(match[1]));
          if (match[2]) priorWidths.add(Number(match[2]));
        }
      }
      const after = measurements.filter(item => item.at >= refreshAt);
      const unchecked = [...priorWidths].filter(width => after.findLast(item => item.width === width)?.overflow !== false);
      if (after.at(-1)?.overflow || unchecked.length ||
          (!input.isStage && !after.length)) {
        missing.push(unchecked.length
          ? 'Після правок підтвердити відсутність горизонтального переповнення (overflow) на ширині ' + unchecked.join(', ') + ' px.'
          : 'Після правок підтвердити відсутність горизонтального переповнення (overflow).');
      }
    }
  }

  const passed = missing.length === 0;
  const summary = passed
    ? `Браузерні перевірки підтверджено (${allBrowserOps.length} дій, скриншотів: ${screenshotsCount}${latestOverflow === false ? ', overflow відсутній' : ''}).`
    : 'Не виконано браузерні критерії: ' + missing.join('; ');

  return {
    required: true,
    passed,
    missing,
    summary,
    completedActions,
    screenshotsCount,
    postEditRechecked,
    latestOverflow,
  };
}
