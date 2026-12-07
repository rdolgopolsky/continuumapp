import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCore } from '../../src/main/core';
import type { Host } from '../../src/main/core';
import { Store } from '../../src/main/database';
import { addMemory, autonomousMemories } from '../../src/main/memory';
import { ProjectService } from '../../src/main/projects';
import { ResourceScheduler } from '../../src/main/resource-scheduler';
import { Runtime } from '../../src/main/runtime';

function tempDir(prefix: string): string {
  const root = resolve('continuum-test-data');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

function headlessHost(directory: string, filesToPick: string[] = []): Host {
  return {
    directory,
    publish: () => undefined,
    notify: () => undefined,
    clearNotifications: () => undefined,
    confirm: async () => true,
    pick: async () => filesToPick,
    exportFile: async () => true,
    directPaths: true,
  };
}

describe('Background Isolation — Deterministic', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('ResourceScheduler перериває background_autonomy на користь interactive_chat без overlap і записує телеметрію', async () => {
    const scheduler = new ResourceScheduler();
    const events: string[] = [];
    let bgAborted = false;
    let releaseBg: (() => void) | undefined;

    const bgTask = scheduler.schedule({
      kind: 'background_autonomy',
      label: 'autonomy:tick',
      model: 'mock-bg:latest',
      cancelPreemptible: () => {
        bgAborted = true;
        releaseBg?.();
      },
      run: () => new Promise<void>(resolveBg => {
        events.push('bg.start');
        releaseBg = () => {
          events.push('bg.end');
          resolveBg();
        };
      }),
    });

    await new Promise(resolveWait => setTimeout(resolveWait, 20));

    const interactiveTask = scheduler.schedule({
      kind: 'interactive_chat',
      label: 'chat:main',
      runId: 'run-1',
      model: 'mock-chat:latest',
      run: async () => {
        events.push('interactive.start');
        await new Promise(resolveWait => setTimeout(resolveWait, 10));
        events.push('interactive.end');
      },
    });

    await Promise.all([bgTask, interactiveTask]);

    expect(bgAborted).toBe(true);
    expect(events).toEqual(['bg.start', 'bg.end', 'interactive.start', 'interactive.end']);

    const telemetry = scheduler.telemetry();
    expect(telemetry.length).toBeGreaterThanOrEqual(2);
    expect(telemetry.some(e => e.overlapDetected)).toBe(false);
    const bgTelemetry = telemetry.find(e => e.kind === 'background_autonomy');
    const fgTelemetry = telemetry.find(e => e.kind === 'interactive_chat');
    expect(bgTelemetry?.cancelledReason).toContain('Витіснено вищим пріоритетом');
    expect(bgTelemetry?.model).toBe('mock-bg:latest');
    expect(fgTelemetry?.runId).toBe('run-1');
    expect(fgTelemetry?.waitMs).toBeGreaterThanOrEqual(0);
    expect(fgTelemetry?.finishedAt).toBeTypeOf('number');
  });

  it('consolidation планується через ResourceScheduler з нижчим пріоритетом за interactive_chat і записує recordDeferred при простої', async () => {
    const scheduler = new ResourceScheduler();
    const order: string[] = [];

    const blocker = scheduler.schedule({
      kind: 'plan_resume',
      label: 'plan:active',
      run: async () => {
        order.push('plan.run');
        await new Promise(resolveWait => setTimeout(resolveWait, 30));
      },
    });
    const consolidation = scheduler.schedule({
      kind: 'memory_consolidation',
      label: 'consolidate:c1',
      run: async () => {
        order.push('consolidation.run');
      },
    });
    const interactive = scheduler.schedule({
      kind: 'interactive_chat',
      label: 'chat:c2',
      run: async () => {
        order.push('interactive.run');
      },
    });

    scheduler.recordDeferred({ kind: 'background_autonomy', reason: 'interactive_active', model: 'mock:latest' });
    await Promise.all([blocker, consolidation, interactive]);

    expect(order[0]).toBe('plan.run');
    expect(order.indexOf('interactive.run')).toBeLessThan(order.indexOf('consolidation.run'));

    const deferred = scheduler.telemetry().find(e => e.status === 'deferred');
    expect(deferred?.deferredReason).toBe('interactive_active');
    expect(deferred?.model).toBe('mock:latest');
  });

  it('автономний цикл ізолює проєктну пам’ять, ігнорує архівні проєкти та не перетинається з інтерактивним запитом', async () => {
    const dir = tempDir('bg-iso-');
    const seenPrompts: string[] = [];
    const mockServer = createServer((req, res) => {
      const url = req.url ?? '/';
      if (url === '/api/version') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ version: '0.6.0-mock' }));
        return;
      }
      if (url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          models: [{ name: 'mock:latest', digest: 'd1', size: 1_000_000_000 }],
        }));
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', part => chunks.push(Buffer.from(part)));
      req.on('end', () => {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) as { messages?: Array<{ content: string }> } : {};
        if (url === '/api/show') {
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ capabilities: ['completion', 'tools'], model_info: { 'qwen.context_length': 16384 } }));
          return;
        }
        if (url === '/api/chat') {
          const joined = (body.messages ?? []).map(m => m.content).join('\n');
          seenPrompts.push(joined);
          const isDecision = joined.includes('action') || joined.includes('WAIT');
          const content = isDecision
            ? JSON.stringify({ action: 'WAIT', reason: 'Очікування активності', text: '', nextMinutes: 15 })
            : 'Інтерактивна відповідь завершена';
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            message: { content },
            done: true,
            eval_count: 15,
            prompt_eval_count: 30,
            eval_duration: 200_000_000,
          }) + '\n');
          return;
        }
        res.writeHead(404).end();
      });
    });

    await new Promise<void>(resolveReady => mockServer.listen(0, '127.0.0.1', resolveReady));
    const mockPort = (mockServer.address() as { port: number }).port;
    globalThis.fetch = async (input, init) => {
      const parsed = new URL(input instanceof Request ? input.url : input.toString());
      if (parsed.origin === 'http://127.0.0.1:11434') {
        parsed.port = String(mockPort);
        return originalFetch(parsed.toString(), init);
      }
      return originalFetch(input, init);
    };

    const core = createCore(headlessHost(dir));
    try {
      const stateBefore = core.invoke('state', undefined) as { settings: Record<string, unknown> };
      core.invoke('settings', { ...stateBefore.settings, model: 'mock:latest', autonomous: true, interval: 5 });

      const activeProj = core.invoke('create-project', { name: 'Активний секретний проєкт' }) as { id: string };
      const archivedProj = core.invoke('create-project', { name: 'Архівний проєкт' }) as { id: string };
      core.invoke('update-project', { id: archivedProj.id, archived: true });

      core.invoke('add-memory', { kind: 'Проєктна', text: 'PRIVATE_PROJECT_TOKEN_111', workspace: '', projectId: activeProj.id });
      core.invoke('add-memory', { kind: 'Проєктна', text: 'ARCHIVED_PROJECT_TOKEN_222', workspace: '', projectId: archivedProj.id });
      core.invoke('add-memory', { kind: 'Семантична', text: 'GLOBAL_PROFILE_TOKEN_333', workspace: '' });

      const storeForCheck = new Store(join(dir, 'continuum.sqlite'));
      try {
        const autoMems = await autonomousMemories(storeForCheck, 'TOKEN', new AbortController().signal);
        const texts = autoMems.map(m => m.text);
        expect(texts).toContain('GLOBAL_PROFILE_TOKEN_333');
        expect(texts).not.toContain('PRIVATE_PROJECT_TOKEN_111');
        expect(texts).not.toContain('ARCHIVED_PROJECT_TOKEN_222');
      } finally {
        storeForCheck.db.close();
      }

      const chat = core.invoke('new-chat', { projectId: activeProj.id }) as { id: string };
      await core.invoke('send', { chat: chat.id, text: 'Скажи привіт', attachments: [] });

      const metricsData = await (core.invoke('metrics', undefined) as Promise<{
        inferenceTelemetry?: Array<{ kind: string; overlapDetected: boolean }>;
      }>);
      expect(metricsData.inferenceTelemetry?.every(t => !t.overlapDetected)).toBe(true);
    } finally {
      await core.close();
      mockServer.close();
    }
  });

  it('негайне відкликання прав чату під час перевірки executeTool блокує інструмент і не змінює workspace', async () => {
    const dir = tempDir('bg-revoke-');
    const wsDir = join(dir, 'project-files');
    mkdirSync(wsDir, { recursive: true });
    writeFileSync(join(wsDir, 'note.txt'), 'initial');

    const store = new Store(join(dir, 'continuum.sqlite'));
    const ws = store.put('workspaces', {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'ws',
      root: wsDir,
      directory: 1,
      mode: 'full',
      background: 0,
    });
    const chat = store.put('chats', {
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Чат з правами',
      created: Date.now(),
      autonomous: 0,
      unread: 0,
      workspace: ws.id,
      permissionPolicy: { preset: 'full', updatedAt: Date.now() },
    });

    const scheduler = new ResourceScheduler();
    const projectService = new ProjectService(store, {
      begin: () => undefined,
      finish: () => undefined,
    } as never);
    const runtime = new Runtime(
      store,
      () => undefined,
      () => undefined,
      () => undefined,
      async () => true,
      () => undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { scheduler },
    );

    try {
      const readAllowed = await (runtime as unknown as {
        executeTool: (
          w: string,
          ctx: { chat: string },
          tool: { function: { name: string; arguments: Record<string, unknown> } },
          sig: AbortSignal,
          pol: { allowWrite: boolean; allowFull: boolean; confirmWrite: boolean },
        ) => Promise<{ ok: boolean; error?: string }>;
      }).executeTool(
        ws.id,
        { chat: chat.id },
        { function: { name: 'workspace_read', arguments: { path: 'note.txt' } } },
        new AbortController().signal,
        { allowWrite: true, allowFull: true, confirmWrite: false },
      );
      expect(readAllowed.ok).toBe(true);

      projectService.setChatPermissions({ chatId: chat.id, preset: 'none' });

      const afterRevoke = await (runtime as unknown as {
        executeTool: (
          w: string,
          ctx: { chat: string },
          tool: { function: { name: string; arguments: Record<string, unknown> } },
          sig: AbortSignal,
          pol: { allowWrite: boolean; allowFull: boolean; confirmWrite: boolean },
        ) => Promise<{ ok: boolean; error?: string }>;
      }).executeTool(
        ws.id,
        { chat: chat.id },
        { function: { name: 'workspace_read', arguments: { path: 'note.txt' } } },
        new AbortController().signal,
        { allowWrite: true, allowFull: true, confirmWrite: false },
      );
      expect(afterRevoke.ok).toBe(false);
      expect(afterRevoke.error).toContain('Немає дозволу');
      expect(store.item('workspaces', ws.id).mode).toBe('full');
    } finally {
      runtime.shutdown();
      store.db.close();
    }
  });
});
