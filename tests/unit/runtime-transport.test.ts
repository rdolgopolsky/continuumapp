import { afterEach, expect, it, vi } from 'vitest';
import { settingsSchema } from '../../src/contracts';
import { complete } from '../../src/main/ollama';

afterEach(() => vi.unstubAllGlobals());

function receive(last: string) {
  const first = JSON.stringify({ message: { content: 'Рядок обрива' }, done: false });
  vi.stubGlobal('fetch', async () => new Response(first + '\n' + last));
  return complete(settingsSchema.parse({}), [{ role: 'user', content: 'Опиши стан.' }], new AbortController().signal, vi.fn());
}

it('Адаптер передає причину length разом із неповним текстом', async () => {
  await expect(receive(JSON.stringify({ done: true, done_reason: 'length' })))
    .resolves.toMatchObject({ content: 'Рядок обрива', doneReason: 'length' });
});

it('Адаптер відрізняє втрату потоку без останньої події від ліміту генерації', async () => {
  await expect(receive('')).rejects.toThrow('Ollama перервала потік відповіді');
});
