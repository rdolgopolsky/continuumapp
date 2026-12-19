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

export function wantsPageCode(text: string) {
  return /(?:назви|вкажи|повідом|поверни|який|report|return|give)\s+(?:мені |the )?(?:код|code)(?![\p{L}])/iu.test(text)
    && /натис|клік|click|browser_tab/iu.test(text);
}

export function revealedCode(before: string, after: string) {
  const codes = (text: string) => new Set(text.match(/\b(?:[A-Z]{2,15}-\d{2,12}|\d{4,10})\b/gu) ?? []);
  const old = codes(before);
  const added = [...codes(after)].filter(code => !old.has(code));
  return added.length === 1 ? added[0] : undefined;
}

export function pageCode(ops: AgentRun['operations'], origins: string[]) {
  const last = ops.findLast(op => op.tool === 'browser_tab' && ['click','go','new-tab','switch','reload','back','forward','close-tab'].includes(op.target ?? ''));
  return last?.status === 'completed' && last.target === 'click' && last.pageCode && origins.includes(last.pageCode.origin) ? last.pageCode.value : undefined;
}
