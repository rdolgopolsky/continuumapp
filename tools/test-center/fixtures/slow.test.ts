import { expect, test } from 'vitest';

test('fixture slow test', async () => {
  await new Promise((resolve) => setTimeout(resolve, 15_000));
  expect(1).toBe(1);
});
