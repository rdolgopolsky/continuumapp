import { expect, test } from 'vitest';

test('fixture passing test', () => {
  expect(2 + 2).toBe(4);
});

test('fixture failing test', () => {
  const token = 'Bearer super_secret_token_value_12345';
  expect(token).toBe('not-matching');
});

test.skip('fixture skipped test', () => {
  expect(true).toBe(true);
});
