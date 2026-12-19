import type { AgentRun } from '../contracts';

type Outcome = NonNullable<AgentRun['outcome']>;

export function assessOutcome(kind: Outcome['kind'], text: string, input: {
  reason?: string;
  finish?: string;
  unfinishedCalls?: boolean;
  evidence?: boolean;
  sources?: Outcome['sources'];
}): Outcome {
  const reason = input.reason ||
    (input.finish === 'length' ? 'Досягнуто ліміту генерації. Відповідь неповна.' :
      input.unfinishedCalls ? 'Модель запросила дії, які ще не виконано.' :
      kind !== 'delivery' && !text.trim() ? 'Відповідь порожня. Виконання не підтверджено.' :
      kind !== 'conversation' && !input.evidence ? 'Бракує підтвердження результату завдання.' : undefined);
  return { kind, verified: !reason, reason, sources: input.sources };
}

export function planVerdict(summary: string, passed: boolean, missing: string[], finish?: string) {
  const reason = missing.filter(value => value.trim()).join(' ');
  return assessOutcome('plan', summary, { reason, finish, evidence: passed });
}
