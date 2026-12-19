import { expect, it } from 'vitest';
import { assessOutcome, planVerdict } from '../../src/main/outcome';
import { finalVerificationSchema } from '../../src/main/plan-engine';
import { prepareAnalysis, verifiedAnalysis } from '../../src/main/source-analysis';

it('Суперечливий або обірваний вердикт плану не дозволяє завершення', () => {
  expect(planVerdict('Успіх', true, ['Немає підтвердження запису']).verified).toBe(false);
  expect(planVerdict('Успіх', true, [], 'length').verified).toBe(false);
  expect(planVerdict('Успіх', true, [], 'stop').verified).toBe(true);
  expect(finalVerificationSchema.safeParse({ passed: true }).success).toBe(false);
});

it('Відсутність доказів має різні наслідки для розмови та дії', () => {
  expect(assessOutcome('conversation', 'Дякую!', {}).verified).toBe(true);
  expect(assessOutcome('action', 'Зроблено', {}).verified).toBe(false);
  expect(assessOutcome('analysis', 'Твердження', {}).verified).toBe(false);
  expect(assessOutcome('action', 'Готово', { evidence: true, unfinishedCalls: true }).verified).toBe(false);
});

it('За недостатнього бюджету або відсутності цитати доказ не підміняється метаданими', () => {
  const material = { path: 'item.txt', hash: 'fixture', text: 'Результат ALPHA' };
  expect(() => prepareAnalysis([material], 'Що відомо?', 30)).toThrow();
  const parts = prepareAnalysis([material], 'Що відомо?', 1200).passages;
  expect(verifiedAnalysis('{"id":0,"answer":""}', parts, [material])).toBeUndefined();
  expect(verifiedAnalysis('{"id":1,"answer":"ALP"}', parts, [material])).toBeUndefined();
  expect(verifiedAnalysis('{"id":1,"answer":"ALPHA"}', parts, [material])?.text).toContain('ALPHA');
});
