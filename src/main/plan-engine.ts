import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import type {
  AgentOperation,
  ExecutionPlan,
  PlanCheckpoint,
  PlanStage,
  Settings,
  Workspace,
} from '../contracts';
import { estimateTokens } from './context-budget';
import { fileHash, hasPermission, projectPathFor, readText } from './workspaces';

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

export function verifyStageEvidence(
  space: Workspace,
  stage: PlanStage,
  stageOps: AgentOperation[],
  readHashes: Map<string, string>,
): { passed: boolean; summary: string; errors: string[] } {
  const errors: string[] = [];
  const completedOps = stageOps.filter(op => op.status === 'completed');
  const writeOps = completedOps.filter(op =>
    op.tool === 'workspace_create_file' ||
    op.tool === 'workspace_apply_patch' ||
    op.tool === 'workspace_write' ||
    op.tool === 'workspace_create_directory' ||
    op.tool === 'workspace_mkdir' ||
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

  const stageText = (stage.title + ' ' + stage.objective + ' ' + stage.acceptanceCriteria.join(' ')).toLowerCase();
  const expectsTestRun = /(?:тест|npm test|node --test|vitest|збірк|build|перевір.*команд|git\s+(?:init|commit|status))/iu.test(stageText);
  const expectsFileMutation = /(?:створ|напиш|редаг|онови|додай.*(?:файл|модул|функц|тест|readme)|ініціалізуй|патч)/iu.test(stageText);

  if (!completedOps.length) {
    errors.push('Жодної підтвердженої операції інструментами не виконано.');
  }

  if (expectsFileMutation && writeOps.length === 0 && terminalOkOps.length === 0) {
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
    reason,
    summary: stageSummaries || 'План запущено, триває робота над етапом ' + stageId,
    completedStageIds: completedStages.map(s => s.id),
    modifiedFiles,
    decisions: plan.decisions.slice(-10),
    openIssues: openIssues.slice(0, 6),
    nextAction,
    promptTokensAtCheckpoint: plan.metrics.lastPromptTokens,
    totalTokensAtCheckpoint: plan.metrics.totalTokens,
  };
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
