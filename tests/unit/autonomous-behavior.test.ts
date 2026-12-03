import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Store } from '../../src/main/database';
import { addMemory } from '../../src/main/memory';
import * as ollama from '../../src/main/ollama';
import { isGenericGreeting, Runtime, similarText } from '../../src/main/runtime';
import { pickWorkspace } from '../../src/main/workspaces';
import type { Decision, StreamEvent } from '../../src/contracts';

function tempDir(prefix: string) {
  const parent = resolve('continuum-test-data');
  mkdirSync(parent, { recursive: true });
  return mkdtempSync(join(parent, prefix));
}

describe('Автономна поведінка, семантика рішень, доставка та захист від повторів', () => {
  it('Визначає семантично схожі українські причини WAIT та шаблонні вітання', () => {
    expect(similarText(
      'Завдання не визначено. Очікую на новий запит або завдання від користувача.',
      'Нових завдань немає, очікую запиту від користувача.',
      0.45,
    )).toBe(true);
    expect(similarText(
      'Користувач ще не відповів на запитання щодо архітектури рендерингу.',
      'Зберігаю підсумок про вподобання користувача щодо темної теми.',
      0.45,
    )).toBe(false);
    expect(isGenericGreeting('Я готовий допомогти. Чим можу бути корисним зараз?')).toBe(true);
    expect(isGenericGreeting('Привіт! Чим можу допомогти?')).toBe(true);
    expect(isGenericGreeting('У проєкті chrome_game залишилось узгодити структуру ігрового циклу.')).toBe(false);
  });

  it('Передає в автономний цикл історію розмов, спогади різних просторів і завершені завдання', async () => {
    const dir = tempDir('auto-ctx-');
    const store = new Store(join(dir, 'test.sqlite'));
    store.settings({ ...store.settings(), autonomous: true, interval: 5, quietStart: 0, quietEnd: 0 });
    const space = store.put('workspaces', { ...pickWorkspace(dir), mode: 'read', background: 1 });
    const chat = store.put('chats', { id: randomUUID(), workspace: space.id, title: 'Обговорення рушія гри', autonomous: 0, unread: 0, created: Date.now() - 20000 });
    store.put('messages', { id: randomUUID(), chat: chat.id, role: 'user', content: 'Хочу відокремити фізику від рендерингу без сторонніх ігрових рушіїв.', created: Date.now() - 19000 });
    store.put('messages', { id: randomUUID(), chat: chat.id, role: 'assistant', content: 'Можемо винести фіксований крок симуляції в окремий модуль.', created: Date.now() - 18000 });
    addMemory(store, 'Епізодична', 'Обговорювали фіксований крок симуляції для проєкту гри.', 'Попередня розмова', space.id, chat.id);
    addMemory(store, 'Уподобання користувача', 'Користувач віддає перевагу TypeScript strict без зайвих залежностей.', 'Користувач');
    store.put('tasks', { id: randomUUID(), title: 'Перевірити tsconfig', status: 'done', created: Date.now() - 30000, result: { text: 'Перевірено tsconfig.json: strict увімкнено.', files: ['tsconfig.json'], finished: Date.now() - 10000 } });

    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture' }]);
    const embedSpy = vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    let capturedSystem = '';
    let capturedPayload: Record<string, unknown> = {};
    const completeSpy = vi.spyOn(ollama, 'complete').mockImplementation(async (_settings, messages) => {
      capturedSystem = messages[0].content;
      capturedPayload = JSON.parse(messages[1].content) as Record<string, unknown>;
      return { content: JSON.stringify({ action: 'WAIT', reason: 'Очікую зручного моменту після перегляду контексту.' }), calls: [], tokens: 18, promptTokens: 310, duration: 120 };
    });

    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
    try {
      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => store.journal().some(item => item.kind === 'cycle.report'), { timeout: 6000 }).toBe(true);
      expect(capturedSystem).toContain('фоновому автономному режимі');
      expect(capturedSystem).not.toContain('Ти Continuum, локальний помічник. Відповідай мовою користувача.');
      const convs = capturedPayload.recentConversations as Array<{ chatId: string; recentMessages: Array<{ content: string }> }>;
      expect(convs.length).toBeGreaterThanOrEqual(1);
      expect(convs[0].recentMessages.some(m => m.content.includes('відокремити фізику'))).toBe(true);
      const mems = capturedPayload.memories as Array<{ kind: string; text: string }>;
      expect(mems.length).toBe(2);
      expect(mems.some(m => m.text.includes('фіксований крок симуляції'))).toBe(true);
      expect(mems.some(m => m.kind === 'Уподобання користувача')).toBe(true);
      const completed = capturedPayload.recentCompletedTasks as Array<{ title: string }>;
      expect(completed[0].title).toBe('Перевірити tsconfig');
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      modelsSpy.mockRestore();
      embedSpy.mockRestore();
      completeSpy.mockRestore();
    }
  });

  it('Дотримується семантики WAIT, REFLECT, REVIEW_MEMORY та CREATE_PROPOSAL і не перетворює WAIT на SEND_MESSAGE', async () => {
    const store = new Store(':memory:');
    store.settings({ ...store.settings(), autonomous: true, interval: 2, quietStart: 0, quietEnd: 0 });
    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture' }]);
    const embedSpy = vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    const notices: string[] = [];
    const sequence: Decision[] = [
      { action: 'WAIT', reason: 'Контекст порожній, дій не потрібно.', text: 'Я готовий допомогти. Чим можу бути корисним зараз?' },
      { action: 'REFLECT', reason: 'Варто зафіксувати спостереження про архітектурні вимоги.', text: 'Користувач послідовно розділяє логіку симуляції та рендеринг.' },
      { action: 'REVIEW_MEMORY', reason: 'Узагальнення знань про середовище.', text: 'Основне середовище проєктів користувача: Windows 11, TypeScript strict і Vite.' },
      { action: 'CREATE_PROPOSAL', reason: 'Логічний наступний крок.', text: 'Підготувати модульні тести для фіксованого кроку симуляції' },
    ];
    let idx = 0;
    const completeSpy = vi.spyOn(ollama, 'complete').mockImplementation(async () => {
      const next = sequence[idx++];
      return { content: JSON.stringify(next), calls: [], tokens: 22, promptTokens: 150, duration: 90 };
    });

    const runtime = new Runtime(store, () => undefined, () => undefined, text => notices.push(text));
    try {
      for (let step = 0; step < sequence.length; step++) {
        store.set('next:' + store.profile, Date.now() + 1000);
        runtime.schedule();
        await expect.poll(() => store.journal().filter(item => item.kind === 'cycle.report').length, { timeout: 6000 }).toBe(step + 1);
      }
      expect(notices).toHaveLength(0);
      expect(store.list('chats')).toHaveLength(0);
      expect(store.list('messages')).toHaveLength(0);
      const waitDecision = store.journal().filter(item => item.kind === 'cycle.decision').at(-1)!;
      expect(JSON.parse(waitDecision.body).text).toBe('');
      const memories = store.list('memory');
      expect(memories.some(item => item.kind === 'Рефлексивна' && item.text.includes('розділяє логіку'))).toBe(true);
      expect(memories.some(item => item.kind === 'Семантична' && item.text.includes('Windows 11'))).toBe(true);
      const tasks = store.list('tasks');
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({ title: 'Підготувати модульні тести для фіксованого кроку симуляції', status: 'open' });
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      modelsSpy.mockRestore();
      embedSpy.mockRestore();
      completeSpy.mockRestore();
    }
  }, 15000);

  it('Доставляє SEND_MESSAGE у наявний і новий чати, логує причини блокування та керує сповіщеннями', async () => {
    const dir = tempDir('auto-msg-');
    const store = new Store(join(dir, 'test.sqlite'));
    const streams: StreamEvent[] = [];
    const notices: string[] = [];
    let stateUpdates = 0;
    const runtime = new Runtime(
      store,
      event => streams.push(event),
      () => { stateUpdates++; },
      text => {
        const s = store.settings();
        if (s.notifications && !s.gameMode) notices.push(text);
      },
    );

    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: 'qwen3.5:9b', digest: 'fixture' }]);
    const embedSpy = vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    const existingChat = runtime.chat('', 'Існуючий чат', false);
    const decisions: Array<Partial<Decision>> = [
      { action: 'SEND_MESSAGE', reason: 'Нова думка щодо попереднього чату.', text: 'Пропоную розглянути патерн команд для ігрового циклу.', chatId: existingChat.id },
      { action: 'SEND_MESSAGE', reason: 'Повтор того самого повідомлення.', text: 'Пропоную розглянути патерн команд для ігрового циклу.' },
      { action: 'SEND_MESSAGE', reason: 'Окреме нагадування без сповіщення ОС.', text: 'Зверніть увагу на розділ пам’яті проєкту.' },
      { action: 'SEND_MESSAGE', reason: 'Перевищення денного ліміту.', text: 'Третє повідомлення понад ліміт 2 на добу.' },
    ];
    let callIndex = 0;
    const completeSpy = vi.spyOn(ollama, 'complete').mockImplementation(async () => ({
      content: JSON.stringify(decisions[callIndex++]),
      calls: [],
      tokens: 30,
      promptTokens: 200,
      duration: 110,
    }));

    try {
      store.settings({ ...store.settings(), autonomous: true, interval: 1, dailyLimit: 2, notifications: true, quietStart: 0, quietEnd: 0 });
      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => notices.length, { timeout: 6000 }).toBe(1);
      expect(notices[0]).toContain('патерн команд');
      expect(stateUpdates).toBeGreaterThan(0);
      expect(streams.some(event => event.chat === existingChat.id && event.message?.autonomous === true && event.message.created > 0)).toBe(true);
      const updatedExisting = store.item('chats', existingChat.id);
      expect(updatedExisting.unread).toBe(1);
      expect(updatedExisting.autonomousAt).toBeGreaterThan(0);

      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => store.journal().filter(row => row.kind === 'cycle.report').length, { timeout: 6000 }).toBe(2);
      const dupReport = JSON.parse(store.journal().find(row => row.kind === 'cycle.report')!.body) as { blockedReason: string | null; outcome: string };
      expect(dupReport.blockedReason).toContain('повторює');
      expect(dupReport.outcome).toBe('Повідомлення заблоковано');

      store.settings({ ...store.settings(), notifications: false });
      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => store.journal().filter(row => row.kind === 'cycle.message').length, { timeout: 6000 }).toBe(2);
      expect(notices).toHaveLength(1);
      expect(store.journal().some(row => row.kind === 'notification.skipped')).toBe(true);
      const totalUnread = store.list('chats').reduce((sum, item) => sum + item.unread, 0);
      expect(totalUnread).toBe(2);

      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => store.journal().filter(row => row.kind === 'cycle.report').length, { timeout: 6000 }).toBe(4);
      const limitReport = JSON.parse(store.journal().find(row => row.kind === 'cycle.report')!.body) as { blockedReason: string | null };
      expect(limitReport.blockedReason).toContain('денний ліміт');
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      modelsSpy.mockRestore();
      embedSpy.mockRestore();
      completeSpy.mockRestore();
    }
  }, 15000);

  it('Збільшує інтервал при серії схожих WAIT, пропускає зайві виклики моделі та скидає інтервал при новій події', async () => {
    const dir = tempDir('auto-backoff-');
    const store = new Store(join(dir, 'test.sqlite'));
    store.settings({ ...store.settings(), autonomous: true, interval: 1, quietStart: 0, quietEnd: 0 });
    const modelsSpy = vi.spyOn(ollama, 'models').mockResolvedValue([{ name: store.settings().model, digest: 'fixture' }]);
    const embedSpy = vi.spyOn(ollama, 'embeddingAvailable').mockResolvedValue(false);
    const reasons = [
      'Завдання не визначено. Очікую на новий запит або завдання від користувача.',
      'Нових завдань не визначено, очікую на запит від користувача.',
      'Очікую на нове завдання або запит користувача.',
      'Зʼявилося нове завдання у списку, аналізую його.',
    ];
    let calls = 0;
    const completeSpy = vi.spyOn(ollama, 'complete').mockImplementation(async () => ({
      content: JSON.stringify({ action: 'WAIT', reason: reasons[Math.min(calls++, reasons.length - 1)] }),
      calls: [],
      tokens: 20,
      promptTokens: 120,
      duration: 80,
    }));

    const runtime = new Runtime(store, () => undefined, () => undefined, () => undefined);
    try {
      const delays: number[] = [];
      for (let i = 0; i < 4; i++) {
        store.set('next:' + store.profile, Date.now() + 1000);
        runtime.schedule();
        await expect.poll(() => store.journal().filter(row => row.kind === 'cycle.report').length, { timeout: 6000 }).toBe(i + 1);
        const latest = JSON.parse(store.journal().find(row => row.kind === 'cycle.report')!.body) as { nextActivation: number; action: string; tokens: number };
        delays.push(Math.round((latest.nextActivation - Date.now()) / 60000));
      }
      expect(completeSpy).toHaveBeenCalledTimes(3);
      expect(delays[0]).toBe(1);
      expect(delays[1]).toBeGreaterThanOrEqual(2);
      expect(delays[2]).toBeGreaterThanOrEqual(4);
      const fourthReport = JSON.parse(store.journal().find(row => row.kind === 'cycle.report')!.body) as { action: string; tokens: number; reason: string };
      expect(fourthReport.action).toBe('DEFERRED');
      expect(fourthReport.tokens).toBe(0);
      expect(runtime.next! - Date.now()).toBeGreaterThan(3 * 60000);

      store.put('tasks', { id: randomUUID(), title: 'Нова задача від користувача', status: 'open', created: Date.now() });
      runtime.notifyActivity('нове завдання');
      expect(runtime.next! - Date.now()).toBeLessThanOrEqual(65000);

      store.set('next:' + store.profile, Date.now() + 1000);
      runtime.schedule();
      await expect.poll(() => store.journal().filter(row => row.kind === 'cycle.report').length, { timeout: 6000 }).toBe(5);
      expect(completeSpy).toHaveBeenCalledTimes(4);
    } finally {
      runtime.shutdown();
      await runtime.idle();
      store.db.close();
      modelsSpy.mockRestore();
      embedSpy.mockRestore();
      completeSpy.mockRestore();
    }
  }, 15000);

  describe.runIf(process.env.CONTINUUM_LIVE_TESTS === '1')('Реальна автономна робота Qwen3.5 без примусового вибору дії', () => {
    it('На порожньому профілі свідомо обирає WAIT без тексту для користувача', async () => {
      const store = new Store(':memory:');
      store.settings({ ...store.settings(), autonomous: true, interval: 5, quietStart: 0, quietEnd: 0, temperature: 0.2 });
      const notices: string[] = [];
      const runtime = new Runtime(store, () => undefined, () => undefined, text => notices.push(text));
      try {
        store.set('next:' + store.profile, Date.now() + 1000);
        runtime.schedule();
        await expect.poll(() => store.journal().some(row => row.kind === 'cycle.report'), { timeout: 65000, interval: 400 }).toBe(true);
        const decision = JSON.parse(store.journal().find(row => row.kind === 'cycle.decision')!.body) as Decision;
        const report = JSON.parse(store.journal().find(row => row.kind === 'cycle.report')!.body) as { action: string; tokens: number; contextChars: number; promptTokens: number };
        expect(decision.action).toBe('WAIT');
        expect(decision.text).toBe('');
        expect(notices).toHaveLength(0);
        expect(store.list('chats')).toHaveLength(0);
        expect(report.tokens).toBeGreaterThan(0);
        expect(report.contextChars).toBeGreaterThan(100);
        expect(report.promptTokens).toBeGreaterThan(0);
      } finally {
        runtime.shutdown();
        await runtime.idle();
        store.db.close();
      }
    }, 80000);

    it('За наявності попередніх розмов і пам’яті формує семантично коректне автономне рішення без шаблонного WAIT+text', async () => {
      const dir = tempDir('qwen-spontaneous-');
      const store = new Store(join(dir, 'live.sqlite'));
      store.settings({ ...store.settings(), autonomous: true, interval: 5, quietStart: 0, quietEnd: 0, temperature: 0.55 });
      const chat = store.put('chats', { id: randomUUID(), workspace: '', title: 'Архітектура гри без рушія', autonomous: 0, unread: 0, created: Date.now() - 180000 });
      store.put('messages', { id: randomUUID(), chat: chat.id, role: 'user', content: 'Розробляю 2D-гру на TypeScript і Canvas без сторонніх рушіїв. Ще не вирішив, як краще організувати збереження стану між рівнями та колізії.', created: Date.now() - 170000 });
      store.put('messages', { id: randomUUID(), chat: chat.id, role: 'assistant', content: 'Для колізій варто розглянути просторову сітку, а для стану — серіалізований знімок даних рівня.', created: Date.now() - 160000 });
      store.put('messages', { id: randomUUID(), chat: chat.id, role: 'user', content: 'Цікаво, повернемося до цього трохи згодом, бо треба продумати формат рівнів.', created: Date.now() - 150000 });
      addMemory(store, 'Епізодична', 'Користувач розробляє 2D-гру на TypeScript/Canvas без сторонніх рушіїв; відкрите питання: формат опису рівнів і збереження стану між рівнями.', 'Попередня розмова', '', chat.id);
      addMemory(store, 'Уподобання користувача', 'Віддає перевагу лаконічним технічним ідеям українською мовою та чистому TypeScript strict.', 'Користувач');
      addMemory(store, 'Перспективна', 'Обговорити структуру JSON-схеми рівня та детерміноване збереження прогресу у 2D-грі.', 'Користувач');

      const notices: string[] = [];
      const runtime = new Runtime(store, () => undefined, () => undefined, text => notices.push(text));
      try {
        store.set('next:' + store.profile, Date.now() + 1000);
        runtime.schedule();
        await expect.poll(() => store.journal().some(row => row.kind === 'cycle.report'), { timeout: 85000, interval: 400 }).toBe(true);
        const decision = JSON.parse(store.journal().find(row => row.kind === 'cycle.decision')!.body) as Decision;
        const report = JSON.parse(store.journal().find(row => row.kind === 'cycle.report')!.body) as {
          action: Decision['action'];
          memoriesLoaded: number;
          conversationsLoaded: number;
          contextChars: number;
          promptTokens: number;
          tokens: number;
          blockedReason: string | null;
          outcome: string;
        };
        expect(report.memoriesLoaded).toBe(3);
        expect(report.conversationsLoaded).toBe(1);
        expect(report.contextChars).toBeGreaterThan(800);
        expect(report.promptTokens).toBeGreaterThan(100);
        expect(report.blockedReason).toBeNull();

        if (decision.action === 'WAIT') {
          expect(decision.text).toBe('');
          expect(decision.reason).not.toContain('Завдання не визначено');
        } else if (decision.action === 'SEND_MESSAGE' || decision.action === 'REQUEST_USER_INPUT') {
          expect(decision.text.length).toBeGreaterThan(15);
          expect(isGenericGreeting(decision.text)).toBe(false);
          expect(notices).toHaveLength(1);
          expect(store.list('chats').some(c => c.unread > 0)).toBe(true);
        } else if (decision.action === 'REFLECT' || decision.action === 'REVIEW_MEMORY') {
          expect(decision.text.length).toBeGreaterThan(15);
          expect(store.list('memory').length).toBe(4);
        } else if (decision.action === 'CREATE_PROPOSAL') {
          expect(decision.text.length).toBeGreaterThan(10);
          expect(store.list('tasks').some(t => t.status === 'open')).toBe(true);
        }
      } finally {
        runtime.shutdown();
        await runtime.idle();
        store.db.close();
      }
    }, 95000);
  });
});
