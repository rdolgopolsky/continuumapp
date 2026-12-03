import type { ExecutionPlan, PlanCheckpoint, PlanStage, Settings } from '../contracts';
import type { ChatInput } from './ollama';

export interface BudgetSnapshot {
  contextWindow: number;
  maxOutputTokens: number;
  thinkingReserve: number;
  safetyMargin: number;
  availableInputTokens: number;
  systemTokens: number;
  toolsTokens: number;
  historyTokens: number;
  estimatedPromptTokens: number;
  actualPromptTokens: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  scale: number;
  utilizationRatio: number;
  needsCompaction: boolean;
}

export function estimateTokens(text: string, scale = 1): number {
  if (!text) return 0;
  let ascii = 0;
  let nonAscii = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) <= 0x7f) ascii++;
    else nonAscii++;
  }
  const base = ascii / 3.8 + nonAscii / 2.4;
  return Math.max(1, Math.ceil(base * scale));
}

export function estimateMessageTokens(message: ChatInput, scale = 1): number {
  let total = 8 + estimateTokens(message.content, scale);
  if (message.tool_name) total += estimateTokens(message.tool_name, scale);
  if (message.tool_calls?.length) {
    total += estimateTokens(JSON.stringify(message.tool_calls), scale);
  }
  if (message.images?.length) {
    total += message.images.length * 256;
  }
  return total;
}

export function estimateToolsTokens(tools?: object[], scale = 1): number {
  if (!tools?.length) return 0;
  return estimateTokens(JSON.stringify(tools), scale) + tools.length * 10;
}

export class ContextBudgetManager {
  readonly contextWindow: number;
  readonly maxOutputTokens: number;
  readonly thinkingReserve: number;
  readonly safetyMargin: number;
  readonly availableInputTokens: number;
  private scale = 1;
  private lastActualPromptTokens = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;

  constructor(settings: Settings, thinkingEnabled = false) {
    this.contextWindow = settings.context;
    this.maxOutputTokens = Math.min(settings.tokens, Math.max(128, Math.floor(settings.context * 0.45)));
    this.thinkingReserve = thinkingEnabled
      ? Math.min(Math.floor(settings.context * 0.2), Math.max(192, Math.floor(this.maxOutputTokens * 0.35)))
      : 0;
    this.safetyMargin = Math.max(192, Math.floor(settings.context * 0.08));
    this.availableInputTokens = Math.max(
      512,
      this.contextWindow - this.maxOutputTokens - this.thinkingReserve - this.safetyMargin,
    );
  }

  get currentScale(): number {
    return this.scale;
  }

  observeUsage(estimatedPromptTokens: number, actualPromptTokens: number, actualOutputTokens: number) {
    if (actualPromptTokens > 0) {
      this.lastActualPromptTokens = actualPromptTokens;
      this.totalInputTokens += actualPromptTokens;
    }
    if (actualOutputTokens > 0) {
      this.totalOutputTokens += actualOutputTokens;
    }
    if (estimatedPromptTokens > 40 && actualPromptTokens > 0) {
      const unscaledEstimate = estimatedPromptTokens / this.scale;
      if (unscaledEstimate > 20) {
        const observedRatio = actualPromptTokens / unscaledEstimate;
        this.scale = Math.max(0.6, Math.min(1.8, this.scale * 0.6 + observedRatio * 0.4));
      }
    }
  }

  snapshot(messages: ChatInput[], tools?: object[]): BudgetSnapshot {
    let systemTokens = 0;
    let historyTokens = 0;
    for (const msg of messages) {
      const count = estimateMessageTokens(msg, this.scale);
      if (msg.role === 'system') systemTokens += count;
      else historyTokens += count;
    }
    const toolsTokens = estimateToolsTokens(tools, this.scale);
    const estimatedPromptTokens = systemTokens + historyTokens + toolsTokens;
    const effectiveUsed = Math.max(estimatedPromptTokens, this.lastActualPromptTokens);
    const utilizationRatio = this.availableInputTokens > 0 ? effectiveUsed / this.availableInputTokens : 1;
    const needsCompaction =
      estimatedPromptTokens >= Math.floor(this.availableInputTokens * 0.78) ||
      this.lastActualPromptTokens >= Math.floor(this.availableInputTokens * 0.80);

    return {
      contextWindow: this.contextWindow,
      maxOutputTokens: this.maxOutputTokens,
      thinkingReserve: this.thinkingReserve,
      safetyMargin: this.safetyMargin,
      availableInputTokens: this.availableInputTokens,
      systemTokens,
      toolsTokens,
      historyTokens,
      estimatedPromptTokens,
      actualPromptTokens: this.lastActualPromptTokens,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      scale: this.scale,
      utilizationRatio,
      needsCompaction,
    };
  }

  shouldCompact(messages: ChatInput[], tools?: object[]): boolean {
    return this.snapshot(messages, tools).needsCompaction;
  }

  trimToolOutput(text: string, maxTokens?: number): string {
    const limit = maxTokens ?? Math.max(160, Math.floor(this.availableInputTokens * 0.28));
    if (estimateTokens(text, this.scale) <= limit) return text;
    const maxChars = Math.max(360, Math.floor((limit / this.scale) * 2.8));
    if (text.length <= maxChars) return text;
    const headLen = Math.floor(maxChars * 0.65);
    const tailLen = Math.max(120, maxChars - headLen);
    const skipped = Math.max(0, text.length - headLen - tailLen);
    return (
      text.slice(0, headLen) +
      '\n\n… [скорочено ' + skipped + ' символів для дотримання бюджету контексту] …\n\n' +
      text.slice(-tailLen)
    );
  }

  trimMessagesToBudget(messages: ChatInput[], tools?: object[]): ChatInput[] {
    if (messages.length <= 2) return messages;
    const copy = [...messages];
    const toolsTokens = estimateToolsTokens(tools, this.scale);
    const targetLimit = Math.max(384, Math.floor(this.availableInputTokens * 0.88) - toolsTokens);
    const hasAnchor = copy[0]?.role === 'system' && copy[1]?.role === 'user' && copy[1].content.includes('ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА');
    if (hasAnchor && copy.length <= 4) return copy;
    let total = copy.reduce((sum, item) => sum + estimateMessageTokens(item, this.scale), 0);
    while (total > targetLimit) {
      if (hasAnchor) {
        if (copy.length <= 4) break;
        const removed = copy.splice(2, 1)[0];
        if (removed) total -= estimateMessageTokens(removed, this.scale);
        while (copy.length > 4 && copy[2]?.role === 'tool') {
          const toolMsg = copy.splice(2, 1)[0];
          if (toolMsg) total -= estimateMessageTokens(toolMsg, this.scale);
        }
      } else {
        if (copy.length <= 2) break;
        const dropIndex = copy[0]?.role === 'system' ? 1 : 0;
        if (dropIndex >= copy.length - 1) break;
        const removed = copy.splice(dropIndex, 1)[0];
        if (removed) total -= estimateMessageTokens(removed, this.scale);
      }
    }
    return copy;
  }

  buildCompactedContext(input: {
    systemPrompt: string;
    originalPrompt: string;
    plan: ExecutionPlan;
    checkpoint: PlanCheckpoint;
    activeStage: PlanStage;
    recentNotes?: string[];
  }): ChatInput[] {
    const stageLines = input.plan.stages
      .map(s => `[${s.status}] ${s.id} (${s.index + 1}/${input.plan.stages.length}): ${s.title}`)
      .join('\n');

    const filesSummary = input.checkpoint.modifiedFiles.length
      ? input.checkpoint.modifiedFiles.slice(-12).map(f => f.path + (f.hash ? ' (' + f.hash.slice(0, 8) + ')' : '')).join(', ')
      : 'ще немає';

    const irreversibleList = input.plan.irreversibleActions.length
      ? input.plan.irreversibleActions
          .slice(-8)
          .map(a => a.tool + ': ' + a.target + ' (етап ' + a.stageId + ')')
          .join('; ')
      : '';

    const retryFeedback = input.activeStage.errors.length
      ? '\nПопередні помилки цього етапу (виправ їх):\n- ' + input.activeStage.errors.slice(-3).join('\n- ')
      : '';

    const notesBlock = input.recentNotes?.length
      ? '\nВИКОНАНІ КРОКИ ТА РЕЗУЛЬТАТИ (не повторюй без потреби):\n- ' + input.recentNotes.slice(-6).join('\n- ')
      : '';

    const coreSections = [
      'ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА (збережено повністю):\n' + input.originalPrompt,
      input.plan.requirements.length
        ? 'ОБОВ’ЯЗКОВІ ВИМОГИ:\n- ' + input.plan.requirements.join('\n- ')
        : '',
      'ПРОГРЕС ЕТАПІВ:\n' + stageLines,
      'ЗМІНЕНІ ФАЙЛИ: ' + filesSummary,
      irreversibleList
        ? 'ВЖЕ ВИКОНАНІ НЕЗВОРОТНІ ДІЇ (не повторюй без потреби): ' + irreversibleList
        : '',
      input.checkpoint.summary ? 'СТАН КОНТРОЛЬНОЇ ТОЧКИ:\n' + input.checkpoint.summary : '',
      notesBlock.trim(),
      [
        `ПОТОЧНИЙ ЕТАП (${input.activeStage.index + 1}/${input.plan.stages.length}): ${input.activeStage.title} [id=${input.activeStage.id}]`,
        'Ціль етапу: ' + input.activeStage.objective,
        input.activeStage.acceptanceCriteria.length
          ? 'Критерії перевірки етапу:\n- ' + input.activeStage.acceptanceCriteria.join('\n- ')
          : '',
        retryFeedback.trim(),
      ]
        .filter(Boolean)
        .join('\n'),
    ].filter(Boolean);

    let body = coreSections.join('\n\n');
    const maxUserTokens = Math.max(380, Math.floor(this.availableInputTokens * 0.72) - estimateTokens(input.systemPrompt, this.scale));
    if (estimateTokens(body, this.scale) > maxUserTokens) {
      const compactSections = [
        'ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА (збережено повністю):\n' + input.originalPrompt,
        'ЕТАПИ:\n' + stageLines,
        'ФАЙЛИ: ' + filesSummary,
        irreversibleList ? 'ВИКОНАНІ НЕЗВОРОТНІ ДІЇ: ' + irreversibleList : '',
        input.checkpoint.summary ? 'КОНТРОЛЬНА ТОЧКА: ' + input.checkpoint.summary.slice(0, 320) : '',
        notesBlock.trim(),
        `ПОТОЧНИЙ ЕТАП (${input.activeStage.index + 1}/${input.plan.stages.length}) [${input.activeStage.id}]: ${input.activeStage.title}\nЦіль: ${input.activeStage.objective}` +
          (input.activeStage.acceptanceCriteria.length ? '\nКритерії: ' + input.activeStage.acceptanceCriteria.join('; ') : '') +
          retryFeedback,
      ].filter(Boolean);
      body = compactSections.join('\n\n');
    }

    return [
      { role: 'system', content: input.systemPrompt },
      { role: 'user', content: body },
    ];
  }
}
