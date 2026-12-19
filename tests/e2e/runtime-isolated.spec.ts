import { _electron, expect, test } from '@playwright/test';
import { isolatedWorkspace } from '../isolated-workspace';

test('Ізольований Electron перевіряє джерела в чаті після перезапуску з локальною моделлю', async () => {
  test.setTimeout(600_000);
  const fixture = isolatedWorkspace(process.env.CONTINUUM_TEST_MODEL || 'qwen3.5:9b');
  const launch = async () => {
    const app = await _electron.launch({
      args: ['.', '--user-data-dir=' + fixture.profile],
      env: { ...process.env, CONTINUUM_DATA_DIR: fixture.profile }, timeout: 35000,
    });
    try {
      expect(await app.evaluate(({ app }) => app.getPath('userData'))).toBe(fixture.profile);
      const page = await app.firstWindow();
      await page.getByTestId('sidebar').getByRole('button', { name: fixture.title, exact: true }).click();
      const state = await page.evaluate(() => window.continuum.state());
      expect(state.settings.autonomous).toBe(false);
      expect(state.workspaces.map(w => w.root)).toEqual([fixture.files]);
      const messages = () => page.evaluate(id => window.continuum.messages(id), fixture.chat);
      const send = async (prompt: string, expected: string, kind: 'analysis' | 'delivery' | 'conversation' | 'insufficient' | 'choice') => {
        const count = (await messages()).length;
        await page.getByLabel('Повідомлення', { exact: true }).fill(prompt);
        await page.getByRole('button', { name: 'Надіслати', exact: true }).click();
        await expect.poll(async () => {
          const items = await messages();
          return items.length === count + 2 && items.at(-1)?.status === 'sent';
        }, { timeout: 120000 }).toBe(true);
        const saved = (await messages()).at(-1)!;
        const run = await page.evaluate(async ({ id, runId }) =>
          (await window.continuum.runs(id)).find(item => item.id === runId), { id: fixture.chat, runId: saved.runId });
        if (kind === 'choice') {
          expect(saved).toMatchObject({ sourceQuestion: true, partial: false });
          expect(run?.status).toBe('awaiting_input');
          expect(saved.content).toContain(expected);
          return;
        }
        if (kind === 'insufficient') {
          expect(run, saved.content.slice(0, 250)).toMatchObject({ status: 'failed', outcome: { kind: 'analysis', verified: false } });
          expect(saved.partial).toBe(true);
          await expect(page.locator('article').last()).toContainText(expected);
          return;
        }
        expect(run, saved.content.slice(0, 250)).toMatchObject({ status: 'completed', outcome: { kind, verified: true } });
        expect(saved.content.trim()).not.toBe('');
        expect(saved.content).toContain(expected);
        if (kind === 'delivery') expect(run?.modelCalls ?? 0).toBe(0);
        if (kind === 'conversation') expect(run?.operations.every(op => op.tool === 'agent_analyze')).toBe(true);
        if (kind === 'analysis') {
          expect(run?.outcome?.sources?.length).toBeGreaterThan(0);
          await expect(page.locator('article').last()).toContainText(expected);
        }
      };
      return { app, page, send };
    } catch (error) {
      await app.close();
      throw error;
    }
  };
  const first = await launch();
  try {
    expect(fixture.story.length).toBe(27828);
    expect(fixture.story.split('\n')).toHaveLength(372);
    await first.send('Знайди український переклад історії і дай мені його прочитати', 'stories/TDR-003/STORY_UA.md', 'choice');
    await first.send('003', fixture.story, 'delivery');
    await first.page.getByRole('button', { name: 'Перегляд Markdown', exact: true }).click();
    await first.page.getByRole('button', { name: 'Оригінал', exact: true }).click();
    expect(await first.page.getByTestId('document-original').textContent()).toBe(fixture.story);
    await first.send('Як так швидко?', '', 'conversation');
  } finally {
    await first.app.close();
  }
  const second = await launch();
  try {
    expect(await second.page.getByTestId('document-original').textContent()).toBe(fixture.story);
    await second.send('Хто керівниця експедиції в цій історії?', 'Леся', 'analysis');
    await second.send('Знайди Україномовний переклад історії 003 і дай мені його прочитати тут в чаті.', fixture.story, 'delivery');
    await second.send('Покажи report.md', fixture.code, 'delivery');
    await second.send('Який код рейсу у звіті?', fixture.code, 'analysis');
    await second.send('Покажи route.ts', 'SkyHarbor', 'delivery');
    await second.send('Яке значення stationName?', 'SkyHarbor', 'analysis');
    await second.send('Покажи events.log', 'COOLING_LOSS', 'delivery');
    await second.send('Яка помилка записана о 09:17?', 'COOLING_LOSS', 'analysis');
    await second.send('Покажи narrative.md', 'Назаре', 'delivery');
    await second.send('Хто головний герой цієї історії?', 'Назар', 'analysis');
    await second.send('Скільки років головному герою цієї історії?', 'Не вдалося підтвердити', 'insufficient');
  } finally {
    await second.app.close();
  }
});
