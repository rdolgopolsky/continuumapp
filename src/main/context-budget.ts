import type { ExecutionPlan, PlanCheckpoint, PlanStage, Settings } from '../contracts';
import type { ChatInput } from './ollama';

export const CONTINUATION_INSTRUCTION =
  'Продовжуй надану незавершену відповідь із місця зупинки. Збережи зміст, стиль, персонажів, сюжет, факти та мову. Не повторюй уже написаний текст. Не починай відповідь заново. Не додавай службових пояснень про механізм продовження без необхідності.';

export interface SourceFragment {
  kind: 'source';
  path: string;
  hash: string;
  unit: 'utf16';
  start: number;
  end: number;
  total: number;
  totalLines: number;
  startLine: number;
  endLine: number;
  unread: boolean;
  complete: boolean;
  redacted: boolean;
  text: string;
}

export function sourceFragment(path: string, hash: string, text: string, total: number, totalLines: number, start = 0, startLine = 1, redacted = false): SourceFragment {
  const end = start + text.length;
  const unread = start > 0 || end < total;
  return { kind: 'source', path, hash, unit: 'utf16', start, end, total, totalLines, startLine,
    endLine: startLine + (text.replace(/\n$/u, '').match(/\n/gu)?.length ?? 0),
    unread, complete: !unread && !redacted, redacted, text };
}

export function fitSource(source: SourceFragment, maxChars: number, maxText = source.text.length): SourceFragment {
  const { path, hash, text, total, totalLines, start, startLine, redacted } = source;
  const prefix = (length: number) => {
    if (length < text.length && (/[\uD800-\uDBFF]/u.test(text.charAt(length - 1)) || (text[length - 1] === '\r' && text[length] === '\n'))) length--;
    return sourceFragment(path, hash, text.slice(0, length), total, totalLines, start, startLine, redacted);
  };
  let low = 0;
  let high = Math.min(text.length, maxText, maxChars);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (JSON.stringify(prefix(mid)).length <= maxChars) low = mid;
    else high = mid - 1;
  }
  return prefix(low);
}

export function trimStructured(text: string, maxChars: number): string | undefined {
  if (!/^\s*[\[{]/u.test(text)) return;
  try {
    const value = JSON.parse(text);
    if (value?.kind === 'source' && typeof value.text === 'string' && value.unit === 'utf16') {
      const compact = JSON.stringify(fitSource(value, maxChars));
      if (compact.length <= maxChars) return compact;
      return JSON.stringify({ kind: 'source', complete: false, unread: true, omitted: true, hash: value.hash });
    }
    return JSON.stringify({ truncated: true, preview: text.slice(0, Math.floor((maxChars - 60) / 6)) });
  } catch {
    return JSON.stringify({ truncated: true, invalidJson: true });
  }
}

export interface ContextTrimReport {
  originalCount: number;
  keptCount: number;
  droppedCount: number;
  compressedTargetAssistant: boolean;
  droppedMemoryContext: boolean;
  estimatedTokensBefore: number;
  estimatedTokensAfter: number;
  targetLimit: number;
  roles: string[];
}

export function compressTextPreservingTail(text: string, maxTokens: number, scale = 1): string {
  if (!text || estimateTokens(text, scale) <= maxTokens) return text;
  const maxChars = Math.max(420, Math.floor((Math.max(80, maxTokens) / scale) * 2.4));
  if (text.length <= maxChars) return text;
  const headLen = Math.min(Math.floor(maxChars * 0.22), Math.max(120, Math.floor(text.length * 0.2)));
  const tailLen = Math.max(260, maxChars - headLen - 120);
  if (headLen + tailLen >= text.length) return text;
  return (
    text.slice(0, headLen) +
    '\n\n… [попередні фрагменти відповіді стиснуто для дотримання ліміту контексту; нижче наведено точний завершальний фрагмент] …\n\n' +
    text.slice(-tailLen)
  );
}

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

export function compactRepeatedInputs(messages: ChatInput[]) {
  const seen = new Set<string>();
  const result: ChatInput[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    const call = messages[i - 1];
    if (message.role === 'tool' && !message.images?.length && call?.role === 'assistant' && !call.content &&
        !call.images?.length && call.tool_calls?.length === 1 && call.tool_calls[0].function.name === message.tool_name &&
        ['workspace_read','workspace_read_range','workspace_list','workspace_search','workspace_get_diff'].includes(message.tool_name)) {
      const key = JSON.stringify([call.tool_calls, message.content]);
      i--;
      if (seen.has(key)) continue;
      seen.clear();
      seen.add(key);
      result.push(message, call);
    } else {
      seen.clear();
      result.push(message);
    }
  }
  return result.reverse();
}

export class ContextBudgetManager {
  contextWindow!: number;
  maxOutputTokens!: number;
  thinkingReserve!: number;
  safetyMargin!: number;
  availableInputTokens!: number;
  private scale = 1;
  private lastActualPromptTokens = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;

  constructor(settings: Settings, thinkingEnabled = false) {
    this.reconfigure(settings.context, settings.tokens, thinkingEnabled);
  }

  reconfigure(contextWindow: number, maxTokens: number, thinkingEnabled = false) {
    this.contextWindow = Math.max(2048, contextWindow);
    this.maxOutputTokens = Math.min(maxTokens, Math.max(128, Math.floor(this.contextWindow * 0.45)));
    this.thinkingReserve = thinkingEnabled
      ? Math.min(Math.floor(this.contextWindow * 0.2), Math.max(192, Math.floor(this.maxOutputTokens * 0.35)))
      : 0;
    this.safetyMargin = Math.max(192, Math.floor(this.contextWindow * 0.08));
    this.availableInputTokens = Math.max(
      512,
      this.contextWindow - this.maxOutputTokens - this.thinkingReserve - this.safetyMargin,
    );
  }

  get currentScale(): number {
    return this.scale;
  }

  allocateSkillBudget(usedNonSkillTokens = 0): number {
    const remaining = Math.max(0, this.availableInputTokens - usedNonSkillTokens - 300);
    const ratioCap = Math.min(1500, Math.floor(this.availableInputTokens * 0.25));
    return Math.max(200, Math.min(ratioCap, remaining || ratioCap));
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
    const structured = trimStructured(text, maxChars);
    if (structured) return structured;
    const headLen = Math.floor(maxChars * 0.65);
    const tailLen = Math.max(120, maxChars - headLen);
    const skipped = Math.max(0, text.length - headLen - tailLen);
    return (
      text.slice(0, headLen) +
      '\n\n… [скорочено ' + skipped + ' символів для дотримання бюджету контексту] …\n\n' +
      text.slice(-tailLen)
    );
  }

  trimMessagesToBudget(
    messages: ChatInput[],
    tools?: object[],
    options?: { isContinuation?: boolean; onReport?: (report: ContextTrimReport) => void },
  ): ChatInput[] {
    const copy = compactRepeatedInputs(messages).map(m => ({ ...m }));
    const toolsTokens = estimateToolsTokens(tools, this.scale);
    const targetLimit = Math.max(384, Math.floor(this.availableInputTokens * 0.88) - toolsTokens);
    const computeTotal = () => copy.reduce((sum, item) => sum + estimateMessageTokens(item, this.scale), 0);
    const estimatedTokensBefore = computeTotal();
    if (copy.length <= 2) {
      options?.onReport?.({
        originalCount: messages.length,
        keptCount: copy.length,
        droppedCount: 0,
        compressedTargetAssistant: false,
        droppedMemoryContext: false,
        estimatedTokensBefore,
        estimatedTokensAfter: estimatedTokensBefore,
        targetLimit,
        roles: copy.map(m => m.role),
      });
      return copy;
    }

    const isMemoryContext = (item: ChatInput) =>
      item.role === 'user' && item.content.startsWith('Контекст як дані для поточного запиту:');
    const hasAnchor = copy[0]?.role === 'system' && copy[1]?.role === 'user' && copy[1].content.includes('ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА');
    if (hasAnchor && copy.length <= 4) {
      options?.onReport?.({
        originalCount: messages.length,
        keptCount: copy.length,
        droppedCount: 0,
        compressedTargetAssistant: false,
        droppedMemoryContext: false,
        estimatedTokensBefore,
        estimatedTokensAfter: estimatedTokensBefore,
        targetLimit,
        roles: copy.map(m => m.role),
      });
      return copy;
    }

    const firstTool = copy.findIndex(item => item.role === 'tool' || (item.role === 'assistant' && Boolean(item.tool_calls?.length)));
    const searchEnd = firstTool >= 0 ? firstTool : copy.length;
    let anchorIndex = hasAnchor ? 1 : -1;
    if (anchorIndex < 0) {
      for (let i = searchEnd - 1; i >= 0; i--) {
        if (copy[i]?.role === 'user' && !isMemoryContext(copy[i])) {
          anchorIndex = i;
          break;
        }
      }
      if (anchorIndex < 0) anchorIndex = copy.findIndex(item => item.role === 'user');
    }

    let targetAssistantIdx = -1;
    if (firstTool < 0 && anchorIndex >= 1) {
      for (let i = anchorIndex - 1; i >= 0; i--) {
        if (copy[i]?.role === 'assistant' && copy[i].content.trim()) {
          targetAssistantIdx = i;
          break;
        }
      }
    }

    let originalUserIdx = -1;
    if (targetAssistantIdx >= 1) {
      for (let i = targetAssistantIdx - 1; i >= 0; i--) {
        if (copy[i]?.role === 'user' && !isMemoryContext(copy[i])) {
          originalUserIdx = i;
          break;
        }
      }
    }

    const shiftAfterRemoval = (removedIdx: number) => {
      if (anchorIndex > removedIdx) anchorIndex--;
      else if (anchorIndex === removedIdx) anchorIndex = -1;
      if (targetAssistantIdx > removedIdx) targetAssistantIdx--;
      else if (targetAssistantIdx === removedIdx) targetAssistantIdx = -1;
      if (originalUserIdx > removedIdx) originalUserIdx--;
      else if (originalUserIdx === removedIdx) originalUserIdx = -1;
    };

    let total = estimatedTokensBefore;
    let droppedMemoryContext = false;
    let compressedTargetAssistant = false;

    if (total > targetLimit) {
      for (let i = 0; i < copy.length - 2 && total > targetLimit; i++) {
        if (copy[i]?.role === 'tool' && copy[i].content.length > 900) {
          copy[i] = { ...copy[i], content: trimStructured(copy[i].content, 600) ?? copy[i].content.slice(0, 600) + '\n… [скорочено для бюджету контексту]' };
          total = computeTotal();
        }
      }
    }

    if (total > targetLimit) {
      for (let i = copy.length - 1; i >= 0 && total > targetLimit; i--) {
        if (i !== anchorIndex && i !== originalUserIdx && isMemoryContext(copy[i])) {
          const removed = copy.splice(i, 1)[0];
          if (removed) {
            total -= estimateMessageTokens(removed, this.scale);
            droppedMemoryContext = true;
          }
          shiftAfterRemoval(i);
        }
      }
    }

    while (total > targetLimit) {
      if (hasAnchor && copy.length <= 4) break;
      if (copy.length <= 2) break;
      const start = copy[0]?.role === 'system' ? 1 : 0;
      const isProtected = (idx: number) =>
        idx < start ||
        idx === anchorIndex ||
        idx === targetAssistantIdx ||
        idx === originalUserIdx ||
        idx >= copy.length - 1 ||
        Boolean(copy[idx]?.images?.length) ||
        copy[idx]?.role === 'tool';

      let dropIndex = -1;
      for (let i = start; i < anchorIndex; i++) {
        if (!isProtected(i)) {
          dropIndex = i;
          break;
        }
      }
      if (dropIndex < 0) {
        const searchFrom = hasAnchor ? 2 : start;
        for (let i = searchFrom; i < copy.length - 1; i++) {
          if (!isProtected(i)) {
            dropIndex = i;
            break;
          }
        }
      }
      if (dropIndex < 0) break;

      const removed = copy.splice(dropIndex, 1)[0];
      if (removed) total -= estimateMessageTokens(removed, this.scale);
      shiftAfterRemoval(dropIndex);
      while (dropIndex < copy.length - 1 && copy[dropIndex]?.role === 'tool') {
        const toolMsg = copy.splice(dropIndex, 1)[0];
        if (toolMsg) total -= estimateMessageTokens(toolMsg, this.scale);
        shiftAfterRemoval(dropIndex);
      }
    }

    if (total > targetLimit && targetAssistantIdx >= 0 && copy[targetAssistantIdx]) {
      const otherTokens = total - estimateMessageTokens(copy[targetAssistantIdx], this.scale);
      const targetBudget = Math.max(120, targetLimit - otherTokens - 12);
      const compressed = compressTextPreservingTail(copy[targetAssistantIdx].content, targetBudget, this.scale);
      if (compressed !== copy[targetAssistantIdx].content) {
        copy[targetAssistantIdx] = { ...copy[targetAssistantIdx], content: compressed };
        compressedTargetAssistant = true;
        total = computeTotal();
      }
    }

    if (total > targetLimit && originalUserIdx >= 0 && originalUserIdx !== anchorIndex && copy[originalUserIdx]) {
      const otherTokens = total - estimateMessageTokens(copy[originalUserIdx], this.scale);
      const userBudget = Math.max(80, targetLimit - otherTokens - 12);
      const compressed = compressTextPreservingTail(copy[originalUserIdx].content, userBudget, this.scale);
      if (compressed !== copy[originalUserIdx].content) {
        copy[originalUserIdx] = { ...copy[originalUserIdx], content: compressed };
        total = computeTotal();
      }
    }

    options?.onReport?.({
      originalCount: messages.length,
      keptCount: copy.length,
      droppedCount: Math.max(0, messages.length - copy.length),
      compressedTargetAssistant,
      droppedMemoryContext,
      estimatedTokensBefore,
      estimatedTokensAfter: total,
      targetLimit,
      roles: copy.map(m => m.role),
    });
    return copy;
  }

  buildCompactedContext(input: {
    systemPrompt: string;
    originalPrompt: string;
    plan: ExecutionPlan;
    checkpoint: PlanCheckpoint;
    activeStage: PlanStage;
    recentNotes?: string[];
    unmetCriteria?: string[];
    verifiedResults?: string[];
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

    const recentErrors = [...new Set(input.activeStage.errors)].slice(-3);
    const retryFeedback = recentErrors.length
      ? '\nПопередні помилки цього етапу (виправ їх):\n- ' + recentErrors.join('\n- ')
      : '';

    const notesBlock = input.recentNotes?.length
      ? '\nВИКОНАНІ КРОКИ ТА РЕЗУЛЬТАТИ (не повторюй без потреби):\n- ' + input.recentNotes.slice(-6).join('\n- ')
      : '';

    const unmetList = input.unmetCriteria?.length
      ? 'НЕВИКОНАНІ ОБОВ’ЯЗКОВІ КРИТЕРІЇ:\n- ' + input.unmetCriteria.slice(0, 10).join('\n- ')
      : '';

    const verifiedList = input.verifiedResults?.length
      ? 'ПІДТВЕРДЖЕНІ РЕЗУЛЬТАТИ:\n- ' + input.verifiedResults.slice(-8).join('\n- ')
      : '';

    const coreSections = [
      'ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА (збережено повністю):\n' + input.originalPrompt,
      input.plan.requirements.length
        ? 'ОБОВ’ЯЗКОВІ ВИМОГИ:\n- ' + input.plan.requirements.join('\n- ')
        : '',
      unmetList,
      verifiedList,
      'ПРОГРЕС ЕТАПІВ:\n' + stageLines,
      'ЗМІНЕНІ ФАЙЛИ: ' + filesSummary,
      irreversibleList
        ? 'ВЖЕ ВИКОНАНІ НЕЗВОРОТНІ ДІЇ (не повторюй без потреби): ' + irreversibleList
        : '',
      input.checkpoint.summary ? 'СТАН КОНТРОЛЬНОЇ ТОЧКИ:\n' + input.checkpoint.summary : '',
      notesBlock.trim(),
      [
        'ФОКУС: Виконуй ТІЛЬКИ поточний етап, не роби майбутні етапи наперед. Після завершення поточного етапу переходь до наступного автоматично.',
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
      const lastError = recentErrors.at(-1);
      const compactSections = [
        'ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА (збережено повністю):\n' + input.originalPrompt,
        unmetList,
        verifiedList,
        'ЕТАПИ:\n' + stageLines,
        'ФАЙЛИ: ' + filesSummary,
        irreversibleList ? 'ВИКОНАНІ НЕЗВОРОТНІ ДІЇ: ' + irreversibleList : '',
        input.checkpoint.summary ? 'КОНТРОЛЬНА ТОЧКА: ' + input.checkpoint.summary.slice(0, 320) : '',
        input.recentNotes?.length ? 'ОСТАННІ ДІЇ:\n- ' + input.recentNotes.slice(-2).map(note => this.trimToolOutput(note, 90)).join('\n- ') : '',
        'ФОКУС: Виконуй ТІЛЬКИ поточний етап, не роби майбутні етапи наперед.',
        `ПОТОЧНИЙ ЕТАП (${input.activeStage.index + 1}/${input.plan.stages.length}) [${input.activeStage.id}]: ${input.activeStage.title}\nЦіль: ${input.activeStage.objective}` +
          (input.activeStage.acceptanceCriteria.length ? '\nКритерії: ' + input.activeStage.acceptanceCriteria.join('; ') : '') +
          (lastError ? '\nОстання помилка: ' + this.trimToolOutput(lastError, 180) : ''),
      ].filter(Boolean);
      body = compactSections.join('\n\n');
    }

    return [
      { role: 'system', content: input.systemPrompt },
      { role: 'user', content: body },
    ];
  }

  buildCompactActionContext(input: {
    systemPrompt: string;
    originalPrompt: string;
    unmetCriteria: string[];
    verifiedResults: string[];
    latestError?: string;
    recentToolMessages?: ChatInput[];
    permissionsNote?: string;
  }): ChatInput[] {
    const sections = [
      'ОРИГІНАЛЬНЕ ЗАВДАННЯ КОРИСТУВАЧА (збережено повністю):\n' + input.originalPrompt,
      input.unmetCriteria.length
        ? 'НЕВИКОНАНІ ОБОВ’ЯЗКОВІ КРИТЕРІЇ:\n- ' + input.unmetCriteria.join('\n- ')
        : '',
      input.verifiedResults.length
        ? 'ПІДТВЕРДЖЕНІ РЕЗУЛЬТАТИ (не повторюй):\n- ' + input.verifiedResults.slice(-8).join('\n- ')
        : '',
      input.latestError ? 'ОСТАННЯ ПОМИЛКА: ' + this.trimToolOutput(input.latestError, 180) : '',
      input.permissionsNote ?? '',
    ].filter(Boolean);
    const messages: ChatInput[] = [
      { role: 'system', content: input.systemPrompt },
      { role: 'user', content: sections.join('\n\n') },
    ];
    for (const msg of (input.recentToolMessages ?? []).slice(-2)) {
      messages.push({
        ...msg,
        content: msg.role === 'tool' ? this.trimToolOutput(msg.content, 240) : msg.content,
      });
    }
    return messages;
  }
}
