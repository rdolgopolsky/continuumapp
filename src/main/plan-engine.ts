import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import {
  subtaskAdaptiveProposalSchema,
  taskProfileKinds,
  type AgentOperation,
  type ExecutionPlan,
  type PlanCheckpoint,
  type PlanStage,
  type Settings,
  type Workspace,
} from '../contracts';
import { analyzeBrowserRequirements, verifyBrowserCompletion } from './browser-verification';
import { estimateTokens } from './context-budget';
import { extractStageRequiredFiles, probeLocalGitState } from './execution-criteria';
import { fileHash, hasPermission, projectPathFor, readText } from './workspaces';

export { extractStageRequiredFiles, probeLocalGitState };

export function orderedFileSteps(prompt: string) {
  const lines = prompt.trim().split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  if (lines[0]?.endsWith(':') && !/^\d/u.test(lines[0])) lines.shift();
  if (lines.length < 2 || lines.length > 8) return;
  const steps: Array<{path:string; objective:string}> = [];
  for (const line of lines) {
    const match = /^(\d+)[.)]\s+((?:створи(?: файл)?|онови(?: файл)?|create(?: file)?|update(?: file)?)\s+.+)$/iu.exec(line);
    if (!match || Number(match[1]) !== steps.length + 1 || line.length > 600) return;
    const paths = extractStageRequiredFiles(match[2]);
    if (paths.length !== 1 || /(?:^|\/)\.\.(?:\/|$)|^[/\\]/u.test(paths[0]) ||
        steps.some(item => item.path.toLowerCase() === paths[0].toLowerCase())) return;
    steps.push({path:paths[0],objective:match[2]});
  }
  return steps;
}

export const planGenerationJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    requirements: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: 12,
    },
    acceptanceCriteria: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: 10,
    },
    stages: {
      type: 'array',
      minItems: 2,
      maxItems: 8,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          objective: { type: 'string' },
          dependsOn: { type: 'array', items: { type: 'string' } },
          acceptanceCriteria: { type: 'array', items: { type: 'string' }, minItems: 1 },
          verificationHint: { type: 'string' },
          proposedParams: {
            type: 'object',
            additionalProperties: false,
            properties: {
              profile: { type: 'string', enum: [...taskProfileKinds] },
              contextWindow: { type: 'integer' },
              maxOutputTokens: { type: 'integer' },
              temperature: { type: 'number' },
              thinking: { type: 'boolean' },
              toolCallBudget: { type: 'integer' },
              maxIterations: { type: 'integer' },
              timeoutSeconds: { type: 'integer' },
              recommendedSkills: { type: 'array', items: { type: 'string' } },
              memoryLimit: { type: 'integer' },
              requiredFiles: { type: 'array', items: { type: 'string' } },
              reason: { type: 'string' },
            },
          },
        },
        required: ['id', 'title', 'objective', 'dependsOn', 'acceptanceCriteria'],
      },
    },
  },
  required: ['requirements', 'acceptanceCriteria', 'stages'],
};

export const generatedPlanSchema = z.object({
  requirements: z.array(z.string().trim().min(1).max(400)).min(1).max(12),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(400)).min(1).max(10),
  stages: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(60),
        title: z.string().trim().min(2).max(160),
        objective: z.string().trim().min(4).max(600),
        dependsOn: z.array(z.string().trim().max(60)).max(6).default([]),
        acceptanceCriteria: z.array(z.string().trim().min(2).max(300)).min(1).max(6),
        verificationHint: z.string().trim().max(240).optional(),
        proposedParams: subtaskAdaptiveProposalSchema.optional().catch(undefined),
      }),
    )
    .min(2)
    .max(8),
});

export const finalVerificationJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    passed: { type: 'boolean' },
    summary: { type: 'string' },
    missingRequirements: { type: 'array', items: { type: 'string' } },
    repairStageTitle: { type: 'string' },
    repairObjective: { type: 'string' },
  },
  required: ['passed', 'summary', 'missingRequirements'],
};

export const finalVerificationSchema = z.object({
  passed: z.boolean(),
  summary: z.string().trim().min(2).max(1200),
  missingRequirements: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  repairStageTitle: z.string().trim().max(160).optional(),
  repairObjective: z.string().trim().max(600).optional(),
});

export const toolPlanSplitStage = {
  type: 'function',
  function: {
    name: 'plan_split_stage',
    description: 'Розбити занадто складний поточний етап на 2–4 дрібні підетапи',
    parameters: {
      type: 'object',
      properties: {
        subtasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              objective: { type: 'string' },
              acceptanceCriteria: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'objective', 'acceptanceCriteria'],
          },
        },
      },
      required: ['subtasks'],
    },
  },
};

export const toolPlanReopenStage = {
  type: 'function',
  function: {
    name: 'plan_reopen_stage',
    description: 'Повернутися до попереднього етапу для виправлення виявленої проблеми',
    parameters: {
      type: 'object',
      properties: {
        stageId: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['stageId', 'reason'],
    },
  },
};

export function hasActionableWorkspaceTools(space: Workspace | undefined): boolean {
  if (!space) return false;
  return (
    hasPermission(space, 'read') &&
    (hasPermission(space, 'create') ||
      hasPermission(space, 'edit') ||
      hasPermission(space, 'terminal') ||
      hasPermission(space, 'git') ||
      hasPermission(space, 'testBuild'))
  );
}

export function shouldUseLongHorizonPlan(
  prompt: string,
  space: Workspace | undefined,
  settings: Settings,
  forcePlan?: boolean,
): boolean {
  if (!hasActionableWorkspaceTools(space)) return false;
  if (forcePlan === false) return false;
  if (forcePlan) return true;
  const clean = prompt.trim();
  const listItems = clean.match(/(?:^|\n)\s*(?:\d+[.)]|[-*•])\s+\S+/gu) ?? [];
  if (listItems.length >= 2) return true;
  if (estimateTokens(clean) > settings.context * 0.28) return true;
  if (clean.length >= 360) {
    const actionMatches = clean.match(/(?:створ|редаг|онови|додай|протест|запусти|тест|збірк|перевір|модул|файл|документ|readme|git|коміт)/giu) ?? [];
    if (actionMatches.length >= 3) return true;
  }
  return false;
}

export function nextReadyStage(plan: ExecutionPlan): PlanStage | undefined {
  const completed = new Set(plan.stages.filter(s => s.status === 'completed' || s.status === 'skipped').map(s => s.id));
  const candidates = plan.stages.filter(s => s.status === 'pending' && s.dependsOn.every(dep => completed.has(dep)));
  if (candidates.length) return candidates[0];
  return plan.stages.find(s => s.status === 'pending');
}

export function isIrreversibleTool(toolName: string, args: Record<string, unknown>): { irreversible: boolean; label: string } {
  if (toolName === 'workspace_delete') {
    const target = typeof args.path === 'string' ? args.path : '';
    return { irreversible: true, label: 'delete ' + target };
  }
  if (toolName === 'terminal_run') {
    const exec = typeof args.executable === 'string' ? args.executable.toLowerCase() : '';
    const cmdArgs = Array.isArray(args.args) ? args.args.filter((a): a is string => typeof a === 'string') : [];
    const sub = cmdArgs[0]?.toLowerCase() ?? '';
    if (exec.startsWith('git') && (sub === 'commit' || sub === 'push' || sub === 'reset' || sub === 'checkout')) {
      return { irreversible: true, label: [exec, ...cmdArgs].join(' ') };
    }
    if ((exec.startsWith('npm') || exec.startsWith('pnpm') || exec.startsWith('yarn')) && (sub === 'install' || sub === 'i' || sub === 'add' || sub === 'remove' || sub === 'uninstall')) {
      return { irreversible: true, label: [exec, ...cmdArgs].join(' ') };
    }
  }
  return { irreversible: false, label: '' };
}

export function stageExpectsFileMutation(stageText: string): boolean {
  const cleanedForMutation = stageText
    .replace(/створ[а-яіїєґ']*(?:\s+[а-яіїєґ'a-z0-9_-]+){0,2}\s+(?:процес|сервер|вкладк|таб|сесі|звіт|скриншот|скріншот|план|перевір)\S*/giu, '')
    .replace(/онови[а-яіїєґ']*(?:\s+[а-яіїєґ'a-z0-9_-]+){0,2}\s+(?:сторінк|вкладк|браузер|екран|вікн)\S*/giu, '');
  return /(?:створ|напиш|редаг|онови|додай[^\n]{0,30}(?:файл|модул|функц|тест|readme)|ініціалізуй|патч|запис\s+змін|зміни\s+внесен|файл\s+збережен)/iu.test(cleanedForMutation);
}

export function verifyStageEvidence(
  space: Workspace,
  stage: PlanStage,
  stageOps: AgentOperation[],
  readHashes: Map<string, string>,
  options: { hasBrowserTab?: boolean; supportsVision?: boolean; checkBrowser?: boolean; allOperations?: AgentOperation[]; originalPrompt?: string; planModifiedFiles?: string[] } = {},
): { passed: boolean; summary: string; errors: string[] } {
  const errors: string[] = [];
  const completedOps = stageOps.filter(op => op.status === 'completed');
  const fileWriteOps = completedOps.filter(op =>
    op.tool === 'workspace_create_file' ||
    op.tool === 'workspace_apply_patch' ||
    op.tool === 'workspace_write' ||
    op.tool === 'workspace_move' ||
    op.tool === 'workspace_rename' ||
    op.tool === 'workspace_restore_revision',
  );
  const terminalOkOps = completedOps.filter(op => op.tool === 'terminal_run');

  const deletedSet = new Set(
    completedOps
      .filter(op => op.tool === 'workspace_delete' && op.target)
      .map(op => op.target as string),
  );

  for (const rel of stage.modifiedFiles) {
    if (deletedSet.has(rel)) continue;
    try {
      const fullPath = projectPathFor(space, rel, 'read', true);
      if (!existsSync(fullPath)) {
        errors.push('Заявлений файл відсутній на диску: ' + rel);
        continue;
      }
      const text = readText(fullPath, 256 * 1024);
      readHashes.set(rel, fileHash(text));
    } catch (error) {
      errors.push('Не вдалося перевірити файл ' + rel + ': ' + (error instanceof Error ? error.message : String(error)));
    }
  }

  const stageRawText = stage.title + '\n' + stage.objective + '\n' + stage.acceptanceCriteria.join('\n');
  const requiredStageFiles = extractStageRequiredFiles(stageRawText);
  for (const rel of requiredStageFiles) {
    if (deletedSet.has(rel)) continue;
    try {
      const fullPath = projectPathFor(space, rel, 'read', true);
      if (!existsSync(fullPath)) {
        errors.push('Відсутній обов’язковий файл етапу: ' + rel);
        continue;
      }
      const text = readText(fullPath, 256 * 1024);
      readHashes.set(rel, fileHash(text));
    } catch (error) {
      errors.push('Не вдалося перевірити файл ' + rel + ': ' + (error instanceof Error ? error.message : String(error)));
    }
  }

  const stageText = (stage.title + ' ' + stage.objective + ' ' + stage.acceptanceCriteria.join(' ')).toLowerCase();
  const expectsTestRun = /(?:запусти[^\n]{0,30}(?:тест(?:и|ів|ування)?(?![\p{L}])|збірк|перевір|команд)|npm test|node --test|vitest|викона[^\n]{0,25}(?:тест(?:и|ів|ування)?(?![\p{L}])|команд)|пройшл[^\n]{0,20}тест|переконайся[^\n]{0,30}тест|git\s+(?:init|commit|status))/iu.test(stageText);
  const expectsFileMutation = stageExpectsFileMutation(stageText) || requiredStageFiles.length > 0;

  const opsPool = options.allOperations ?? stageOps;
  const browserCheck = options.checkBrowser
    ? verifyBrowserCompletion({
        text: stage.title + '\n' + stage.objective + '\n' + stage.acceptanceCriteria.join('\n'),
        operations: opsPool,
        modifiedFiles: stage.modifiedFiles,
        hasBrowserTab: Boolean(options.hasBrowserTab),
        hasBrowserInspect: hasPermission(space, 'read'),
        supportsVision: options.supportsVision ?? true,
        isStage: true,
      })
    : undefined;

  if (!completedOps.length && !(browserCheck?.required && browserCheck.passed && !expectsFileMutation && !expectsTestRun)) {
    errors.push('Жодної підтвердженої операції інструментами не виконано.');
  }

  const alreadyEditedTargetFile = Boolean(options.planModifiedFiles?.some(file => stageText.includes(file.toLowerCase()))) && requiredStageFiles.every(file => {
    try {
      return existsSync(projectPathFor(space, file, 'read', true));
    } catch {
      return false;
    }
  });
  if (expectsFileMutation && fileWriteOps.length === 0 && stage.modifiedFiles.length === 0 && !alreadyEditedTargetFile && (terminalOkOps.length === 0 || requiredStageFiles.length > 0)) {
    errors.push('Етап передбачає зміну або створення файлів, але інструменти запису/патчу не виконані.');
  }

  if (expectsTestRun && hasPermission(space, 'testBuild') && terminalOkOps.length === 0) {
    const failedTerm = stageOps.filter(op => op.tool === 'terminal_run' && op.status === 'failed');
    if (failedTerm.length) {
      errors.push('Команда перевірки завершилася з помилкою: ' + (failedTerm.at(-1)?.error ?? 'exit != 0'));
    } else {
      errors.push('Очікувався запуск перевірки через terminal_run, але команда не виконана успішно.');
    }
  }

  const unresolvedFailures = stageOps.filter(op => {
    if (op.status !== 'failed') return false;
    return !completedOps.some(ok => ok.tool === op.tool && ok.startedAt > op.startedAt && (ok.target ?? '') === (op.target ?? ''));
  });
  if (unresolvedFailures.length > 0 && !completedOps.length) {
    errors.push('Невиправлена помилка: ' + (unresolvedFailures.at(-1)?.error ?? unresolvedFailures.at(-1)?.tool));
  }

  if (browserCheck) {
    if (!browserCheck.passed) {
      errors.push(...browserCheck.missing);
    }
    if (options.originalPrompt && options.supportsVision !== false) {
      const globalReq = analyzeBrowserRequirements(options.originalPrompt);
      const stageBrowserReq = analyzeBrowserRequirements(stageText);
      const stageDidInspectOrViewport = completedOps.some(
        op => op.tool === 'browser_inspect' || (op.tool === 'browser_tab' && (op.target === 'inspect' || op.target === 'viewport')),
      );
      const stageDidShot = completedOps.some(op => op.tool === 'browser_tab' && op.target === 'screenshot');
      const stageExpectsInspectOrShot =
        stageBrowserReq.needsInspect || stageBrowserReq.needsViewport || stageBrowserReq.needsScreenshot || /\bdom\b/iu.test(stageText) || stageDidInspectOrViewport;
      const completedPool = opsPool.filter(op => op.status === 'completed');
      if (
        globalReq.needsInspect &&
        options.hasBrowserTab &&
        (stageDidInspectOrViewport || stageDidShot) &&
        !completedPool.some(op => op.tool === 'browser_tab' && op.target === 'inspect')
      ) {
        const inspectMsg = 'Дослідити DOM і computed styles через browser_tab (action="inspect", selector=...)';
        if (!errors.some(e => e.includes('inspect'))) errors.push(inspectMsg);
      }
      if (globalReq.expectsTwoScreenshots && stageExpectsInspectOrShot) {
        const hasBrowserOp = completedPool.some(op => op.tool === 'browser_tab' || op.tool === 'browser_inspect');
        const hasWriteOp = completedPool.some(
          op =>
            op.tool === 'workspace_apply_patch' ||
            op.tool === 'workspace_create_file' ||
            op.tool === 'workspace_write' ||
            op.tool === 'workspace_restore_revision',
        );
        const hasScreenshot = completedPool.some(op => Boolean(op.imageAttachment));
        if (hasBrowserOp && !hasWriteOp && !hasScreenshot) {
          errors.push(
            options.hasBrowserTab && globalReq.expectsBrowserTab
              ? 'Зробити початковий скриншот до редагування через browser_tab (action="screenshot")'
              : 'Зробити початковий скриншот до редагування',
          );
        }
      }
    }
  }

  if (errors.length) {
    return { passed: false, summary: errors.join('; '), errors };
  }

  const summaryParts = [
    'Операцій: ' + completedOps.length,
    stage.modifiedFiles.length ? 'файлів: ' + stage.modifiedFiles.length : '',
    terminalOkOps.length ? 'команд: ' + terminalOkOps.length : '',
  ].filter(Boolean);
  return {
    passed: true,
    summary: 'Перевірено (' + summaryParts.join(', ') + ')',
    errors: [],
  };
}

const testCommandPattern = /^(?:(?:npm|pnpm|yarn)(?:\.cmd)?\s+(?:run\s+)?test\b|node(?:\.exe)?\s+--test\b|vitest\b)/iu;

export function tapTestIssue(command:string,output:string) {
  if (!testCommandPattern.test(command) || !/^TAP version \d+/mu.test(output)) return undefined;
  if (output.split(/\r?\n/u).some(line => /^[ \t]*not ok \d+\b/u.test(line) && !/#\s*(?:TODO|SKIP)\b/iu.test(line))) {
    return 'У звіті TAP є невдалі тести або набори тестів.';
  }
  if (/^# tests 0\s*$/mu.test(output)) return 'Звіт TAP не підтвердив виконання жодного тесту.';
  return undefined;
}

export function planTestIssue(prompt:string,operations:AgentOperation[]) {
  const requested = /\b(?:npm|pnpm|yarn)\s+(?:run\s+)?test\b|\bnode\s+--test\b/iu.test(prompt);
  const lastTest = operations.findLastIndex(op => op.tool === 'terminal_run' && testCommandPattern.test(op.target ?? ''));
  const test = operations[lastTest];
  if (!test) return requested ? 'Потрібен підтверджений запуск тестової команди.' : undefined;
  if (test.status !== 'completed') return 'Тестова команда завершилася з помилкою. Виправ причину й повтори запуск: ' + test.target;
  const changedAfterTest = operations.slice(lastTest + 1).some(op => op.status === 'completed' &&
    op.change && !/\.(?:md|txt)$/iu.test(op.change.path));
  if (changedAfterTest) return 'Після запуску тестів код або конфігурацію змінено. Повтори запуск: ' + test.target;
  return undefined;
}

export function gitCommitIssue(prompt: string, operations: AgentOperation[]) {
  if (!/(?:(?:зроби|виконай|створи|потрібен|зробити|виконати|створити)\s+(?:(?:перший\s+)?коміт|git\s+commit)|(?:make|create|run)\s+(?:(?:the\s+)?(?:first\s+)?commit|git\s+commit))/iu.test(prompt)) return undefined;
  const commitIndex = operations.findLastIndex(op => op.tool === 'terminal_run' &&
    /^git(?:\.exe)?\s+commit(?:\s|$)/iu.test(op.target ?? '') &&
    !/(?:^|\s)(?:--(?:dry-run|help)|-h)(?:\s|$)/iu.test(op.target ?? ''));
  const commit = operations[commitIndex];
  if (commit?.status === 'completed') {
    const headEvidence = /^Git HEAD: [a-f0-9]{4,64}$/u;
    if (headEvidence.test(commit.result ?? '') || operations.slice(commitIndex + 1).some(op =>
      op.tool === 'terminal_run' && op.status === 'completed' && op.command?.cwd === commit.command?.cwd &&
      headEvidence.test(op.result ?? ''))) return undefined;
    return 'Команда коміту завершилася. Підтвердь новий HEAD командою git rev-parse --verify HEAD.';
  }
  const rootCommands = operations.filter(op => op.tool === 'terminal_run' && op.status === 'completed' && op.command?.cwd === '.');
  if (rootCommands.some(op => /^git(?:\.exe)?\s+init$/iu.test(op.target ?? ''))) {
    const staged = rootCommands.some(op => /^git(?:\.exe)?\s+add\s/iu.test(op.target ?? ''));
    return staged
      ? 'Потрібен Git-коміт. Репозиторій ініціалізовано, git add виконано. Перевір індекс і виконай git commit.'
      : 'Потрібен Git-коміт. Репозиторій уже ініціалізовано. Додай дозволені файли через git add після підготовки .gitignore, потім виконай git commit.';
  }
  return 'Потрібен успішний Git-коміт. Перевір індекс після git add, локальні user.name і user.email та результат git commit.';
}

export function gitHeadEvidence(command: string, output: string) {
  const hash = /^git\s+commit(?:\s|$)/iu.test(command)
    ? /^\[[^\]\r\n]+\s([a-f0-9]{4,64})\]/mu.exec(output)?.[1]
    : /^git\s+rev-parse\s+--verify\s+HEAD$/u.test(command) && /^[a-f0-9]{40,64}$/u.test(output.trim()) ? output.trim() : undefined;
  return hash ? 'Git HEAD: ' + hash : undefined;
}

export function requestedFileIssues(prompt: string, changedPaths: string[]) {
  const requested = new Set([...prompt.matchAll(/(?:створи|збережи|відредагуй|онови|create|save|edit|update)\s+(?:(?:a|the)\s+)?(?:файл|file)\s+`?([\w./-]*\.[a-z][\w-]*)`?(?=\s|[.,:;)]|$)/giu)].map(match => match[1]));
  if (/(?:створи|збережи|реалізуй|create|save)(?=\s|$)/iu.test(prompt)) {
    for (const match of prompt.matchAll(/^\s*[-*]\s+`?([\w./-]*\.[a-z][\w-]*)`?(?=\s|[:;,]|$)/gimu)) requested.add(match[1]);
  }
  const normalize = (path: string) => path.replace(/\\/gu, '/').replace(/^\.\//u, '').toLowerCase();
  const changed = changedPaths.map(normalize);
  return [...requested].filter(path => !changed.some(file => file === normalize(path) ||
    (!path.includes('/') && file.endsWith('/' + normalize(path)))))
    .map(path => 'Підтвердити створення або збереження файлу ' + path);
}

export function createCheckpoint(
  space: Workspace | undefined,
  plan: ExecutionPlan,
  stageId: string,
  reason: PlanCheckpoint['reason'],
  nextAction: string,
  openIssues: string[] = [],
): PlanCheckpoint {
  const modifiedFiles = plan.modifiedFiles.slice(-24).map(rel => {
    if (!space) return { path: rel, hash: null };
    try {
      const fullPath = projectPathFor(space, rel, 'read', true);
      if (!existsSync(fullPath)) return { path: rel, hash: null };
      const text = readText(fullPath, 256 * 1024);
      return { path: rel, hash: fileHash(text) };
    } catch {
      return { path: rel, hash: null };
    }
  });

  const completedStages = plan.stages.filter(s => s.status === 'completed');
  const stageSummaries = completedStages
    .slice(-6)
    .map(s => `${s.title}: ${s.resultSummary ?? 'виконано'}`)
    .join('; ');

  return {
    id: randomUUID(),
    createdAt: Date.now(),
    stageId,
    imageAttachments: plan.imageAttachments?.length || plan.browserImages?.length ? [...(plan.imageAttachments ?? []),...(plan.browserImages ?? [])] : undefined,
    reason,
    summary: stageSummaries || 'План запущено, триває робота над етапом ' + stageId,
    completedStageIds: completedStages.map(s => s.id),
    modifiedFiles,
    decisions: plan.decisions.slice(-10),
    openIssues: openIssues.slice(0, 6),
    nextAction,
    promptTokensAtCheckpoint: plan.metrics.lastPromptTokens,
    totalTokensAtCheckpoint: plan.metrics.totalTokens,
    criteria: plan.criteria?.map(item => ({ ...item })),
  };
}

export function checkStageDependencies(
  space: Workspace,
  plan: ExecutionPlan,
  stage: PlanStage,
): { ok: boolean; missing: Array<{ path: string; producerStageId?: string; reason: string }> } {
  const missing: Array<{ path: string; producerStageId?: string; reason: string }> = [];
  const checked = new Set<string>();
  const stageMap = new Map(plan.stages.map(item => [item.id, item]));
  const prerequisites = stage.dependsOn.length
    ? stage.dependsOn.map(id => stageMap.get(id)).filter((item): item is PlanStage => Boolean(item))
    : plan.stages.filter(item => item.index < stage.index && item.status === 'completed');

  for (const dep of prerequisites) {
    if (dep.status !== 'completed' && dep.status !== 'skipped') {
      missing.push({
        path: '',
        producerStageId: dep.id,
        reason: 'Попередній етап «' + dep.title + '» ще не завершено.',
      });
      continue;
    }
    const expectedPaths = new Set([
      ...dep.modifiedFiles,
      ...extractStageRequiredFiles([dep.title, dep.objective, ...dep.acceptanceCriteria].join('\n')),
    ]);
    for (const rel of expectedPaths) {
      const norm = rel.replace(/\\/gu, '/').replace(/^\.\//u, '');
      if (!norm || checked.has(norm)) continue;
      checked.add(norm);
      try {
        const fullPath = projectPathFor(space, norm, 'read', true);
        if (!existsSync(fullPath)) {
          missing.push({
            path: norm,
            producerStageId: dep.id,
            reason: 'Відсутній обов’язковий результат попереднього етапу «' + dep.title + '»: ' + norm,
          });
        }
      } catch {
        missing.push({
          path: norm,
          producerStageId: dep.id,
          reason: 'Недоступний результат попереднього етапу «' + dep.title + '»: ' + norm,
        });
      }
    }
  }
  return { ok: missing.length === 0, missing };
}

export function findProducerStageForMissingFile(
  plan: ExecutionPlan,
  currentStageId: string,
  missingPath: string,
): PlanStage | undefined {
  const norm = missingPath.replace(/\\/gu, '/').replace(/^\.\//u, '').toLowerCase();
  const current = plan.stages.find(item => item.id === currentStageId);
  const currentIndex = current?.index ?? plan.stages.length;
  return plan.stages.find(item => {
    if (item.id === currentStageId || item.index >= currentIndex) return false;
    const files = new Set([
      ...item.modifiedFiles.map(p => p.replace(/\\/gu, '/').replace(/^\.\//u, '').toLowerCase()),
      ...extractStageRequiredFiles([item.title, item.objective, ...item.acceptanceCriteria].join('\n')).map(p => p.toLowerCase()),
    ]);
    return files.has(norm);
  });
}

export function reopenOrInsertRepairStage(
  plan: ExecutionPlan,
  currentStage: PlanStage,
  targetStage: PlanStage | undefined,
  missingPath: string,
  reason: string,
): { action: 'reopened' | 'inserted_repair' | 'blocked'; stageId?: string; message: string } {
  if (plan.criteria?.length && missingPath) {
    const norm = missingPath.toLowerCase();
    for (const criterion of plan.criteria) {
      if (criterion.evidenceType === 'file' && criterion.target?.toLowerCase() === norm) {
        criterion.status = 'failed';
        criterion.failureReason = reason;
        criterion.evidenceRef = undefined;
      }
    }
  }
  if (currentStage.status === 'running' || currentStage.status === 'verifying') {
    currentStage.status = 'pending';
    currentStage.attempts = Math.max(0, currentStage.attempts - 1);
  }
  if (targetStage && targetStage.attempts < targetStage.maxAttempts) {
    targetStage.status = 'pending';
    targetStage.verified = false;
    targetStage.errors.push(reason);
    plan.metrics.retries++;
    plan.currentStageId = targetStage.id;
    plan.decisions.push('Повторно відкрито етап «' + targetStage.title + '»: ' + reason);
    return { action: 'reopened', stageId: targetStage.id, message: reason };
  }
  const alreadyRepaired = plan.stages.some(
    s => s.id.startsWith('stage_dep_repair_') && s.errors.some(err => err.includes(missingPath || reason)),
  );
  if (!alreadyRepaired && plan.stages.length < 12) {
    const repairId = 'stage_dep_repair_' + (plan.stages.length + 1);
    const insertAt = Math.max(0, plan.stages.findIndex(s => s.id === currentStage.id));
    const repairStage: PlanStage = {
      id: repairId,
      index: insertAt,
      title: missingPath ? 'Створення відсутнього результату: ' + missingPath : 'Відновлення передумови етапу',
      objective: missingPath
        ? 'Створити або відновити відсутній обов’язковий файл ' + missingPath + ' відповідно до початкового запиту користувача.'
        : reason,
      dependsOn: targetStage ? [...targetStage.dependsOn] : [],
      acceptanceCriteria: [missingPath ? 'Файл ' + missingPath + ' створено та перевірено на диску.' : reason],
      status: 'pending',
      attempts: 0,
      maxAttempts: 1 + plan.budgets.maxStageRetries,
      verified: false,
      modifiedFiles: [],
      errors: [reason],
      decisions: [],
    };
    if (!currentStage.dependsOn.includes(repairId)) {
      currentStage.dependsOn.push(repairId);
    }
    plan.stages.splice(insertAt, 0, repairStage);
    plan.stages.forEach((item, idx) => {
      item.index = idx;
    });
    plan.currentStageId = repairId;
    plan.decisions.push('Додано контрольований ремонтний етап перед «' + currentStage.title + '»: ' + reason);
    return { action: 'inserted_repair', stageId: repairId, message: reason };
  }
  return { action: 'blocked', message: reason };
}

export function inspectRecoveryState(
  space: Workspace | undefined,
  plan: ExecutionPlan,
): { missingFiles: string[]; changedFiles: string[]; summary: string } {
  const missingFiles: string[] = [];
  const changedFiles: string[] = [];
  const latest = plan.checkpoints.at(-1);
  if (!space || !latest) {
    return { missingFiles, changedFiles, summary: 'Контрольні файли для звірки відсутні.' };
  }
  for (const item of latest.modifiedFiles) {
    try {
      const fullPath = projectPathFor(space, item.path, 'read', true);
      if (!existsSync(fullPath)) {
        if (item.hash !== null) missingFiles.push(item.path);
        continue;
      }
      if (item.hash) {
        const currentHash = fileHash(readText(fullPath, 256 * 1024));
        if (currentHash !== item.hash) changedFiles.push(item.path);
      }
    } catch {
      missingFiles.push(item.path);
    }
  }
  const parts = [
    'Перевірено файлів із контрольної точки: ' + latest.modifiedFiles.length,
    missingFiles.length ? 'відсутні: ' + missingFiles.join(', ') : '',
    changedFiles.length ? 'змінені зовні: ' + changedFiles.join(', ') : '',
  ].filter(Boolean);
  return { missingFiles, changedFiles, summary: parts.join(' · ') };
}

export function autoSplitStageAtMaxContext(
  plan: ExecutionPlan,
  stageId: string,
): { split: boolean; firstStageId: string; secondStageId?: string } {
  const index = plan.stages.findIndex(item => item.id === stageId);
  if (index < 0 || plan.stages.length >= 12) {
    return { split: false, firstStageId: stageId };
  }
  const original = plan.stages[index];
  if (original.id.includes('-part-') && plan.stages.filter(s => s.id.startsWith(original.id.split('-part-')[0])).length >= 3) {
    return { split: false, firstStageId: stageId };
  }
  const suffix = plan.stages.length + 1;
  const partOneId = `${original.id}-part-a-${suffix}`;
  const partTwoId = `${original.id}-part-b-${suffix}`;
  const midCriteria = Math.max(1, Math.ceil(original.acceptanceCriteria.length / 2));
  const firstCriteria = original.acceptanceCriteria.slice(0, midCriteria);
  const secondCriteria = original.acceptanceCriteria.slice(midCriteria);
  const splitObjective = (criteria: string[]) => !criteria.length
    ? original.objective
    : (stageExpectsFileMutation(original.objective) ? 'Відредагуй або створи файли для критеріїв цієї частини. ' : '') + criteria.join(' ');
  const partOne: PlanStage = {
    id: partOneId,
    index: original.index,
    title: `${original.title} (частина 1)`,
    objective: splitObjective(firstCriteria),
    dependsOn: [...original.dependsOn],
    acceptanceCriteria: firstCriteria.length ? firstCriteria : original.acceptanceCriteria,
    verificationHint: original.verificationHint,
    status: 'pending',
    attempts: 0,
    maxAttempts: original.maxAttempts,
    verified: false,
    modifiedFiles: [...original.modifiedFiles],
    errors: [],
    decisions: ['Етап автоматично розбито через ліміт контексту/пам’яті'],
    activatedSkills: original.activatedSkills,
    profile: original.profile,
    proposedParams: original.proposedParams,
  };
  const partTwo: PlanStage = {
    id: partTwoId,
    index: original.index + 1,
    title: `${original.title} (частина 2)`,
    objective: splitObjective(secondCriteria),
    dependsOn: [partOneId],
    acceptanceCriteria: secondCriteria.length ? secondCriteria : original.acceptanceCriteria,
    verificationHint: original.verificationHint,
    status: 'pending',
    attempts: 0,
    maxAttempts: original.maxAttempts,
    verified: false,
    modifiedFiles: [],
    errors: [],
    decisions: ['Очікує завершення частини 1'],
    activatedSkills: original.activatedSkills,
    profile: original.profile,
    proposedParams: original.proposedParams,
  };
  for (const stage of plan.stages) {
    if (stage.id !== original.id && stage.dependsOn.includes(original.id)) {
      stage.dependsOn = stage.dependsOn.map(dep => (dep === original.id ? partTwoId : dep));
    }
  }
  for (const criterion of plan.criteria ?? []) {
    if (criterion.stageId === original.id) criterion.stageId = firstCriteria.includes(criterion.description) ? partOneId : partTwoId;
  }
  original.status = 'skipped';
  original.resultSummary = 'Автоматично розбито на частини через межу контексту або VRAM';
  plan.stages.splice(index + 1, 0, partOne, partTwo);
  plan.stages.forEach((stage, idx) => {
    stage.index = idx;
  });
  plan.currentStageId = partOneId;
  return { split: true, firstStageId: partOneId, secondStageId: partTwoId };
}
