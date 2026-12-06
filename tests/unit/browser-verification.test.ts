import { EventEmitter } from 'node:events';
import type { Browser } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import type { AgentOperation } from '../../src/contracts';
import { BrowserSessionManager } from '../../src/main/browser';
import { analyzeBrowserRequirements, verifyBrowserCompletion } from '../../src/main/browser-verification';
import { ContextBudgetManager } from '../../src/main/context-budget';
import { Store } from '../../src/main/database';
import { clearModelCapabilitiesCache } from '../../src/main/ollama';
import type { ChatInput } from '../../src/main/ollama';
import { verifyStageEvidence } from '../../src/main/plan-engine';
import { Runtime } from '../../src/main/runtime';
import { pickWorkspace } from '../../src/main/workspaces';

function op(partial: Partial<AgentOperation> & { tool: string }): AgentOperation {
  return {
    operationId: partial.operationId ?? partial.tool + '-' + Math.random().toString(16).slice(2, 6),
    taskId: 't1',
    messageId: 'm1',
    correlationId: 'c1',
    tool: partial.tool,
    label: partial.label ?? partial.tool,
    target: partial.target,
    status: partial.status ?? 'completed',
    startedAt: partial.startedAt ?? 100,
    finishedAt: partial.finishedAt ?? 150,
    result: partial.result,
    change: partial.change,
    imageAttachment: partial.imageAttachment,
  };
}

describe('Browser Tool Execution & Vision Grounding Verification', () => {
  it('зберігає системне повідомлення й активний запит користувача при обрізанні великих tool-результатів', () => {
    const store = new Store(':memory:');
    try {
      const budget = new ContextBudgetManager({ ...store.settings(), context: 2048, tokens: 512 }, false);
      const userPrompt = 'ANCHOR_USER_PROMPT: перевір viewport, inspect, click, scroll і screenshot.';
      const bigPayload = 'X'.repeat(3800);
      const messages: ChatInput[] = [
        { role: 'system', content: 'SYSTEM_HEADER' },
        { role: 'user', content: 'Дані попередніх розмов' },
        { role: 'user', content: userPrompt },
        { role: 'assistant', content: '', tool_calls: [{ function: { name: 'browser_tab', arguments: { action: 'go' } } }] },
        { role: 'tool', tool_name: 'browser_tab', content: bigPayload },
        { role: 'assistant', content: '', tool_calls: [{ function: { name: 'browser_tab', arguments: { action: 'new-tab' } } }] },
        { role: 'tool', tool_name: 'browser_tab', content: bigPayload },
        { role: 'assistant', content: '', tool_calls: [{ function: { name: 'browser_tab', arguments: { action: 'viewport' } } }] },
        { role: 'tool', tool_name: 'browser_tab', content: bigPayload.slice(0, 600) },
      ];
      const trimmed = budget.trimMessagesToBudget(messages);
      expect(trimmed[0]?.role).toBe('system');
      expect(trimmed.some(m => m.role === 'user' && m.content === userPrompt)).toBe(true);
    } finally {
      store.db.close();
    }
  });

  it('виявляє невиконані браузерні операції та переповнення, не блокуючи прості інформаційні запитання', () => {
    const simpleReq = analyzeBrowserRequirements('Що таке властивість align-items у Flexbox?');
    expect(simpleReq.needsOpen).toBe(false);
    const simpleCheck = verifyBrowserCompletion({
      text: 'Що таке властивість align-items у Flexbox?',
      operations: [],
      hasBrowserTab: true,
      hasBrowserInspect: true,
      supportsVision: true,
    });
    expect(simpleCheck.required).toBe(false);
    expect(simpleCheck.passed).toBe(true);

    const prompt = [
      'Використай browser_tab для відкриття сторінки, створи другу вкладку через new-tab, перемкнись (switch).',
      'Зміни viewport на 390x844, досліди DOM і computed styles через inspect.',
      'Натисни #probe (click), прокрути (scroll) і зроби screenshot.',
    ].join(' ');

    const partialCheck = verifyBrowserCompletion({
      text: prompt,
      operations: [
        op({ tool: 'browser_tab', target: 'go' }),
        op({ tool: 'browser_tab', target: 'new-tab' }),
        op({ tool: 'browser_tab', target: 'switch' }),
        op({ tool: 'browser_tab', target: 'viewport' }),
      ],
      hasBrowserTab: true,
      hasBrowserInspect: false,
      supportsVision: true,
    });
    expect(partialCheck.required).toBe(true);
    expect(partialCheck.passed).toBe(false);
    expect(partialCheck.missing.some(m => m.includes('inspect'))).toBe(true);
    expect(partialCheck.missing.some(m => m.includes('click'))).toBe(true);
    expect(partialCheck.missing.some(m => m.includes('scroll'))).toBe(true);
    expect(partialCheck.missing.some(m => m.includes('screenshot'))).toBe(true);

    const fixPrompt =
      'Відкрий сайт через browser_tab, перевір DOM і зроби скриншот. Усунь горизонтальне переповнення в style.css. Після правки онови сторінку і зроби новий скриншот.';
    const overflowStillPresent = verifyBrowserCompletion({
      text: fixPrompt,
      operations: [
        op({ tool: 'browser_tab', target: 'go', finishedAt: 100 }),
        op({ tool: 'browser_tab', target: 'inspect', finishedAt: 120, imageAttachment: undefined, result: 'Site · 390x844 · overflow' }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 130, imageAttachment: { attachmentId: 'a1', artifactId: 'r1' } }),
        op({ tool: 'workspace_apply_patch', target: 'style.css', change: { path: 'style.css', kind: 'edit', added: 1, removed: 1 }, finishedAt: 200 }),
        op({ tool: 'browser_tab', target: 'reload', finishedAt: 250, result: 'Site · 390x844 · overflow' }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 260, imageAttachment: { attachmentId: 'a2', artifactId: 'r2' }, result: 'Site · 390x844 · overflow' }),
      ],
      modifiedFiles: ['style.css'],
      hasBrowserTab: true,
      hasBrowserInspect: true,
      supportsVision: true,
    });
    expect(overflowStillPresent.passed).toBe(false);
    expect(overflowStillPresent.missing.some(m => m.includes('overflow'))).toBe(true);

    const fixedAll = verifyBrowserCompletion({
      text: fixPrompt,
      operations: [
        op({ tool: 'browser_tab', target: 'go', finishedAt: 100 }),
        op({ tool: 'browser_tab', target: 'inspect', finishedAt: 120, result: 'Site · 390x844 · overflow' }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 130, imageAttachment: { attachmentId: 'a1', artifactId: 'r1' } }),
        op({ tool: 'workspace_apply_patch', target: 'style.css', change: { path: 'style.css', kind: 'edit', added: 1, removed: 1 }, finishedAt: 200 }),
        op({ tool: 'browser_tab', target: 'reload', finishedAt: 250, result: 'Site · 390x844 · no-overflow' }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 260, imageAttachment: { attachmentId: 'a2', artifactId: 'r2' }, result: 'Site · 390x844 · no-overflow' }),
      ],
      modifiedFiles: ['style.css'],
      hasBrowserTab: true,
      hasBrowserInspect: true,
      supportsVision: true,
    });
    expect(fixedAll.passed).toBe(true);

    const wrongWidth = verifyBrowserCompletion({
      text: fixPrompt,
      operations: [
        op({ tool: 'browser_tab', target: 'go', finishedAt: 100 }),
        op({ tool: 'browser_tab', target: 'inspect', finishedAt: 120, result: 'Site · 390x844 · overflow' }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 130, imageAttachment: { attachmentId: 'a1', artifactId: 'r1' } }),
        op({ tool: 'workspace_apply_patch', target: 'style.css', change: { path: 'style.css', kind: 'edit', added: 1, removed: 1 }, finishedAt: 200 }),
        op({ tool: 'browser_tab', target: 'reload', finishedAt: 250, result: 'Site · 1280x844 · no-overflow' }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 260, imageAttachment: { attachmentId: 'a2', artifactId: 'r2' }, result: 'Site · 1280x844 · no-overflow' }),
      ],
      hasBrowserTab: true,
      hasBrowserInspect: true,
      supportsVision: true,
    });
    expect(wrongWidth.passed).toBe(false);
    expect(wrongWidth.missing.join(' ')).toContain('на ширині 390 px');
  });

  it('підтримує іменовані аргументи browser_tab і повертає структуровані дані елемента та батьківського контейнера', async () => {
    const model = 'browser-tab-args:latest';
    const requests: Array<{ messages: Array<{ role: string; content: string; tool_name?: string }> }> = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      switch (new URL(String(input)).pathname) {
        case '/api/tags':
          return Response.json({ models: [{ name: model, digest: model, capabilities: ['completion', 'tools', 'vision'] }] });
        case '/api/show':
          return Response.json({ capabilities: ['completion', 'tools', 'vision'] });
        case '/api/ps':
          return Response.json({ models: [] });
        case '/api/chat': {
          const parsed = JSON.parse(String(init?.body)) as typeof requests[number];
          requests.push(parsed);
          const count = requests.length;
          const message =
            count === 1
              ? { content: '', tool_calls: [{ function: { name: 'browser_tab', arguments: { action: 'go', url: 'https://example.test/start' } } }] }
              : count === 2
                ? { content: '', tool_calls: [{ function: { name: 'browser_tab', arguments: { action: 'viewport', width: 390, height: 844 } } }] }
                : count === 3
                  ? { content: 'Готово без перевірки.', tool_calls: [] }
                  : count === 4
                    ? {
                        content: '',
                        tool_calls: [
                          { function: { name: 'browser_tab', arguments: { action: 'inspect', selector: '#probe' } } },
                          { function: { name: 'browser_tab', arguments: { action: 'click', selector: '#probe' } } },
                          { function: { name: 'browser_tab', arguments: { action: 'scroll', deltaY: 300 } } },
                          { function: { name: 'browser_tab', arguments: { action: 'screenshot' } } },
                        ],
                      }
                    : { content: 'Код NOVEN-870 підтверджено.' };
          return new Response(JSON.stringify({ message, done: true }) + '\n');
        }
        default:
          return new Response(null, { status: 404 });
      }
    });

    const pages: EventEmitter[] = [];
    const manager = new BrowserSessionManager(async () =>
      Object.assign(new EventEmitter(), {
        newContext: async () =>
          Object.assign(new EventEmitter(), {
            setDefaultTimeout: vi.fn(),
            route: vi.fn(),
            routeWebSocket: vi.fn(),
            close: vi.fn(async () => undefined),
            newPage: async () => {
              let currentUrl = 'about:blank';
              let viewport = { width: 1280, height: 800 };
              const page = Object.assign(new EventEmitter(), {
                goto: async (u: string) => {
                  currentUrl = u;
                },
                url: () => currentUrl,
                title: async () => 'Fixture',
                isClosed: () => false,
                viewportSize: () => viewport,
                setViewportSize: async (size: { width: number; height: number }) => {
                  viewport = size;
                },
                mouse: { wheel: vi.fn(async () => undefined), click: vi.fn(async () => undefined) },
                screenshot: async () => Buffer.from('png'),
                evaluate: async () => ({
                  viewportWidth: viewport.width,
                  viewportHeight: viewport.height,
                  documentWidth: viewport.width,
                  horizontalOverflow: false,
                }),
                close: async () => undefined,
                locator: (selector: string) => ({
                  count: async () => (selector === 'body' || selector === '#probe' ? 1 : 0),
                  first: () => ({
                    innerText: async () => 'Text',
                    evaluate: async (fn: unknown) =>
                      String(fn).includes('closest')
                        ? false
                        : {
                            styles: { display: 'flex', alignItems: 'flex-end', justifyContent: 'center' },
                            textSnippet: 'Probe',
                            parent: { tag: 'main', id: '', class: null, bounds: { x: 0, y: 0, width: 390, height: 844 }, styles: { display: 'flex', alignItems: 'flex-end' } },
                          },
                    ariaSnapshot: async () => '- main',
                    boundingBox: async () => ({ x: 10, y: 20, width: 100, height: 40 }),
                    click: async () => undefined,
                  }),
                  innerText: async () => 'Text',
                  evaluate: async () => [],
                  ariaSnapshot: async () => '- main',
                }),
              });
              pages.push(page);
              return page;
            },
          }),
        close: vi.fn(async () => undefined),
      }) as unknown as Browser,
    );

    const store = new Store(':memory:');
    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined, undefined, undefined, undefined, undefined, undefined, undefined, manager);
    try {
      store.settings({ ...store.settings(), model, adaptiveMode: 'manual', context: 8192 });
      const chat = runtime.chat('', 'Тест браузера');
      store.put('chats', { ...chat, browserOrigins: ['https://example.test'] });
      await runtime.send(
        chat.id,
        'Відкрий https://example.test/start через browser_tab, зміни viewport на 390x844, досліди #probe через inspect, натисни #probe (click), прокрути (scroll) і зроби screenshot.',
        [],
      );
      const ops = runtime.runs(chat.id).flatMap(r => r.operations);
      for (const action of ['go', 'viewport', 'inspect', 'click', 'scroll', 'screenshot']) {
        expect(ops.some(o => o.tool === 'browser_tab' && o.target === action && o.status === 'completed')).toBe(true);
      }
      expect(runtime.messages(chat.id).at(-1)?.content).toContain('NOVEN-870');
      expect(requests.length).toBeGreaterThanOrEqual(5);
    } finally {
      runtime.shutdown();
      await runtime.idle();
      await manager.close();
      store.db.close();
      fetchMock.mockRestore();
      clearModelCapabilitiesCache();
    }
  });

  it('verifyStageEvidence вимагає початковий скриншот на етапі огляду, але не блокує етап запуску сервера', () => {
    const space = pickWorkspace(process.cwd());
    const originalPrompt =
      'Запусти сервер. Відкрий сайт через browser_tab, перевір DOM і зроби скриншот. Усунь переповнення в style.css, онови сторінку і зроби новий скриншот.';
    const startStage = {
      id: 'start_server',
      index: 0,
      title: 'Запуск сервера',
      objective: 'Створити процес сервера з використанням server.cjs',
      dependsOn: [],
      acceptanceCriteria: ['Процес process_start запущено успішно'],
      status: 'verifying' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: [],
      errors: [],
      decisions: [],
    };
    const startOps = [op({ tool: 'process_start', target: 'node server.cjs' })];
    const startRes = verifyStageEvidence(space, startStage, startOps, new Map(), {
      hasBrowserTab: true,
      supportsVision: true,
      checkBrowser: true,
      allOperations: startOps,
      originalPrompt,
    });
    expect(startRes.passed).toBe(true);
    const writeStage = {
      ...startStage,
      id: 'write_css',
      title: 'Аналіз стилів',
      objective: 'Аналіз style.css та запис змін після діагностики',
      acceptanceCriteria: ['Зміни внесені у style.css'],
    };
    const readOnly = verifyStageEvidence(space, writeStage, [op({ tool: 'workspace_read', target: 'style.css' })], new Map());
    expect(readOnly.passed).toBe(false);
    expect(readOnly.summary).toContain('зміну або створення файлів');

    const openTabStage = {
      id: 'open_tab',
      index: 1,
      title: 'Запуск сервера та перегляд',
      objective: 'Створити вкладку через browser_tab та відкрити URL сервера',
      dependsOn: ['start_server'],
      acceptanceCriteria: ['Відкрито вкладку браузера на http://127.0.0.1:57559'],
      status: 'verifying' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: [],
      errors: [],
      decisions: [],
    };
    const openTabOps = [
      ...startOps,
      op({ tool: 'browser_tab', target: 'go' }),
    ];
    expect(verifyStageEvidence(space, openTabStage, openTabOps.slice(1), new Map(), {
      hasBrowserTab: true,
      supportsVision: true,
      checkBrowser: true,
      allOperations: openTabOps,
      originalPrompt,
    }).passed).toBe(true);

    const reusedInspectStage = {
      id: 'check_390',
      index: 2,
      title: 'Перевірка на 390px',
      objective: 'Перевірка viewport 390x844, DOM і скріншот',
      dependsOn: ['open_tab'],
      acceptanceCriteria: ['Зроблено скріншот при ширині 390px'],
      status: 'verifying' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: [],
      errors: [],
      decisions: [],
    };
    const priorDoneOps = [
      ...openTabOps,
      op({ tool: 'browser_tab', target: 'viewport' }),
      op({ tool: 'browser_tab', target: 'inspect' }),
      op({ tool: 'browser_tab', target: 'screenshot', imageAttachment: { attachmentId: 'a0', artifactId: 'r0' } }),
    ];
    expect(verifyStageEvidence(space, reusedInspectStage, [], new Map(), {
      hasBrowserTab: true,
      supportsVision: true,
      checkBrowser: true,
      allOperations: priorDoneOps,
      originalPrompt,
    }).passed).toBe(true);

    const fileMutationStage = {
      id: 'create_css',
      index: 2,
      title: 'Створення стилів',
      objective: 'Створити файл style.css із адаптивною сіткою',
      dependsOn: ['open_tab'],
      acceptanceCriteria: ['Файл style.css створено'],
      status: 'verifying' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: [],
      errors: [],
      decisions: [],
    };
    expect(verifyStageEvidence(space, fileMutationStage, [op({ tool: 'workspace_read', target: 'index.html' })], new Map()).passed).toBe(false);

    const inspectStage = {
      id: 'verify_open',
      index: 1,
      title: 'Відкриття та перевірка DOM',
      objective: 'Відкрити сторінку через browser_tab і перевірити DOM',
      dependsOn: ['start_server'],
      acceptanceCriteria: ['Перевірити .card'],
      status: 'verifying' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: [],
      errors: [],
      decisions: [],
    };
    const inspectOpsWithoutShot = [
      ...startOps,
      op({ tool: 'browser_tab', target: 'go' }),
      op({ tool: 'browser_tab', target: 'viewport' }),
      op({ tool: 'browser_tab', target: 'inspect' }),
    ];
    const missingShotRes = verifyStageEvidence(space, inspectStage, inspectOpsWithoutShot.slice(1), new Map(), {
      hasBrowserTab: true,
      supportsVision: true,
      checkBrowser: true,
      allOperations: inspectOpsWithoutShot,
      originalPrompt,
    });
    expect(missingShotRes.passed).toBe(false);
    expect(missingShotRes.errors.some(e => e.includes('початковий скриншот'))).toBe(true);

    const inspectOpsWithShot = [
      ...inspectOpsWithoutShot,
      op({ tool: 'browser_tab', target: 'screenshot', imageAttachment: { attachmentId: 'a1', artifactId: 'r1' } }),
    ];
    const okShotRes = verifyStageEvidence(space, inspectStage, inspectOpsWithShot.slice(1), new Map(), {
      hasBrowserTab: true,
      supportsVision: true,
      checkBrowser: true,
      allOperations: inspectOpsWithShot,
      originalPrompt,
    });
    expect(okShotRes.passed).toBe(true);

    const stageWithoutLiteralTool = verifyBrowserCompletion({
      text: 'Перша перевірка скролу: відкрити URL, перевірити DOM і зробити скриншот',
      operations: [
        op({ tool: 'browser_tab', target: 'go', finishedAt: 100 }),
        op({ tool: 'browser_tab', target: 'inspect', finishedAt: 120 }),
      ],
      hasBrowserTab: true,
      hasBrowserInspect: true,
      supportsVision: true,
      isStage: true,
    });
    expect(stageWithoutLiteralTool.passed).toBe(false);
    expect(stageWithoutLiteralTool.missing.some(m => m.includes('browser_tab (action="screenshot")'))).toBe(true);

    const postEditMissingShot = verifyBrowserCompletion({
      text: 'Фінальна перевірка: оновити сторінку та зробити новий скриншот',
      operations: [
        op({ tool: 'browser_tab', target: 'go', finishedAt: 100 }),
        op({ tool: 'browser_tab', target: 'screenshot', finishedAt: 120, imageAttachment: { attachmentId: 'a1', artifactId: 'r1' } }),
        op({ tool: 'workspace_apply_patch', target: 'style.css', change: { path: 'style.css', kind: 'edit', added: 1, removed: 1 }, finishedAt: 200 }),
        op({ tool: 'browser_tab', target: 'reload', finishedAt: 250, result: 'Site · 390x844 · no-overflow' }),
      ],
      hasBrowserTab: true,
      hasBrowserInspect: true,
      supportsVision: true,
      isStage: true,
    });
    expect(postEditMissingShot.passed).toBe(false);
    expect(postEditMissingShot.missing.some(m => m.includes('новий скриншот після редагування') && m.includes('browser_tab (action="screenshot")'))).toBe(true);

    const inspectWithAdjectiveStage = {
      id: 'inspect_adj',
      index: 1,
      title: 'Перевірка та скриншот (390x844)',
      objective: 'Аналіз DOM, стилів .card та створення першого скриншоту на заданих координатах',
      dependsOn: [],
      acceptanceCriteria: ['Зроблено скриншот при ширині 390 та висоті 844'],
      status: 'verifying' as const,
      attempts: 1,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: [],
      errors: [],
      decisions: [],
    };
    const inspectAdjOps = [
      op({ tool: 'browser_tab', target: 'go' }),
      op({ tool: 'browser_tab', target: 'viewport' }),
      op({ tool: 'browser_tab', target: 'inspect' }),
      op({ tool: 'browser_tab', target: 'screenshot', imageAttachment: { attachmentId: 'a3', artifactId: 'r3' } }),
    ];
    expect(verifyStageEvidence(space, inspectWithAdjectiveStage, inspectAdjOps, new Map(), {
      hasBrowserTab: true,
      supportsVision: true,
      checkBrowser: true,
      allOperations: inspectAdjOps,
      originalPrompt,
    }).passed).toBe(true);

    const inheritedModifiedStage = {
      id: 'split_retry',
      index: 2,
      title: 'Тести та перевірка (частина 1)',
      objective: 'Створити файл package.json перевірки та запустити npm test',
      dependsOn: [],
      acceptanceCriteria: ['package.json перевірено'],
      status: 'verifying' as const,
      attempts: 2,
      maxAttempts: 3,
      verified: false,
      modifiedFiles: ['package.json'],
      errors: [],
      decisions: [],
    };
    expect(verifyStageEvidence(space, inheritedModifiedStage, [op({ tool: 'workspace_read', target: 'package.json' })], new Map()).passed).toBe(true);
  });
});
