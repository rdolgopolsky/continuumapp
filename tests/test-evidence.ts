import { appendFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import type { AgentRun, ExecutionPlan } from '../src/contracts';
import { redactSecrets } from '../src/main/workspaces';

const clean = (value: string | undefined) => value === undefined ? undefined : redactSecrets(stripVTControlCharacters(value)).slice(0, 480);

export function recordTestEvidence(evidence: object) {
  const path = process.env.CONTINUUM_TEST_EVIDENCE;
  if (path) appendFileSync(path, JSON.stringify(evidence, (_key, value: unknown) =>
    typeof value === 'string' ? clean(value) : value) + '\n', 'utf8');
}

export function recordAgentEvidence(label: string, runs: AgentRun[], plans: ExecutionPlan[] = []) {
  const run = runs.at(-1);
  const plan = plans.at(-1);
  const activeCriteria = plan?.criteria?.length ? plan.criteria : run?.criteria;
  const criteriaSummary = activeCriteria?.length
    ? {
        total: activeCriteria.length,
        verified: activeCriteria.filter(c => c.status === 'verified').length,
        unmet: activeCriteria.filter(c => c.status !== 'verified').map(c => ({ id: c.id, status: c.status, reason: clean(c.failureReason) })),
      }
    : undefined;
  recordTestEvidence({
    label,
    run: run && {
      id: run.id, workspaceId: run.workspaceId, status: run.status, stopReason: run.stopReason, planStatus: run.planStatus, error: clean(run.error),
      iterations: run.iterations, tokens: run.tokens, modelCalls: run.modelCalls,
      profile: run.adaptive?.currentProfile, promptTokens: run.adaptive?.actualPromptTokens, outputTokens: run.adaptive?.actualOutputTokens, params: run.adaptive?.currentParams && {
        context: run.adaptive.currentParams.contextWindow, maxOutput: run.adaptive.currentParams.maxOutputTokens,
        temperature: run.adaptive.currentParams.temperature, thinking: run.adaptive.currentParams.thinking,
      },
      skills: run.activatedSkills?.map(skill => skill.slug),
      files: run.changes.slice(-20).map(change => clean(change.path)),
      operations: run.operations.slice(-15).map(op => ({
        tool: op.tool,
        target: op.tool === 'terminal_run' ? clean(op.target?.split(/\s+/u).slice(0, 2).join(' '))
          : op.tool === 'browser_tab' || op.change ? clean(op.change?.path ?? op.target) : undefined,
        status: op.status, command: op.command, error: clean(op.error), artifactId: op.imageAttachment?.artifactId,
        result: op.tool === 'terminal_run' && op.result?.startsWith('Git HEAD:') ? clean(op.result) : undefined,
      })),
    },
    plan: plan && {
      id: plan.id, status: plan.status, stopReason: plan.stopReason, error: clean(plan.error), currentStageId: plan.currentStageId,
      modelCalls: plan.metrics.modelCalls, toolCalls: plan.metrics.toolCalls, compactions: plan.metrics.compactions,
      promptTokens: plan.metrics.promptTokens, outputTokens: plan.metrics.outputTokens,
      lastCheckpoint: plan.checkpoints.at(-1)?.id,
      missing: plan.finalVerification?.missingRequirements.slice(0, 8).map(clean),
      stages: plan.stages.slice(0, 12).map(stage => ({
        id: stage.id, status: stage.status, attempts: stage.attempts,
        missing: stage.status === 'completed' ? undefined : stage.acceptanceCriteria.slice(0, 5).map(clean),
      })),
    },
    criteriaSummary,
  });
}
