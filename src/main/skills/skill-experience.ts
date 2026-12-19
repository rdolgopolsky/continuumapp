import { randomUUID } from 'node:crypto';
import type { AgentRun, ExecutionPlan, SkillProposal } from '../../contracts';
import type { Store } from '../database';
import { normalizeSkillSlug, serializeSkillDocument } from './skill-parser';
import type { SkillEngine } from './skill-engine';

export function proposeSkillFromVerifiedRun(
  store: Store,
  engine: SkillEngine,
  input: {
    run: AgentRun;
    plan?: ExecutionPlan;
    prompt: string;
  },
): SkillProposal | null {
  if (input.run.status !== 'completed') return null;
  if (input.run.outcome && (!input.run.outcome.verified || !['action', 'plan'].includes(input.run.outcome.kind))) return null;
  if (input.plan && (!input.plan.finalVerification?.passed || input.plan.status !== 'completed')) {
    return null;
  }

  const completedOps = input.run.operations.filter(op => op.status === 'completed');
  if (completedOps.length < 3) return null;

  const verifiedFiles = [...new Set(input.run.changes.map(c => c.path))];
  const verifiedChecks = completedOps.filter(
    op => op.tool === 'terminal_run' || op.tool === 'npm_script' || op.tool === 'browser_inspect' || op.tool === 'git_status',
  );

  if (verifiedFiles.length === 0 && verifiedChecks.length === 0) return null;

  const existingProposals = store.list('skillProposals');
  const duplicate = existingProposals.find(
    p => p.status === 'pending' && p.experienceSources.some(s => s.id === input.run.id || (input.plan && s.id === input.plan.id)),
  );
  if (duplicate) return null;

  const hasCssOrHtml = verifiedFiles.some(f => /\.(?:scss|css|html)$/iu.test(f));
  const hasJs = verifiedFiles.some(f => /\.(?:js|mjs|ts|tsx)$/iu.test(f));
  const usedInspect = completedOps.some(op => op.tool === 'browser_inspect');
  const activated = input.run.activatedSkills ?? [];
  const target = activated[0];

  const now = new Date().toISOString();
  const verificationCriteria = [
    verifiedFiles.length ? `Перевірені змінені файли: ${verifiedFiles.slice(0, 6).join(', ')}` : 'Усі кроки інструментів завершено без помилок',
    verifiedChecks.length ? `Фактичні перевірки інструментами: ${verifiedChecks.map(v => v.label).slice(0, 4).join('; ')}` : 'Запуск завершено зі статусом completed',
  ];

  const sources = [
    {
      kind: 'run' as const,
      id: input.run.id,
      summary: `Завдання: ${input.prompt.slice(0, 140)} (${completedOps.length} кроків)`,
      verifiedFiles: verifiedFiles.slice(0, 10),
    },
  ];
  if (input.plan) {
    sources.push({
      kind: 'run' as const,
      id: input.plan.id,
      summary: `План: ${input.plan.stages.length} етапів, фінальна перевірка пройдена`,
      verifiedFiles: input.plan.modifiedFiles.slice(0, 10),
    });
  }

  if (target) {
    try {
      const detail = engine.detail(target.skillId);
      const addition = [
        '## Практичне уточнення з перевіреного досвіду',
        '',
        `- Сценарій: ${input.prompt.slice(0, 160)}`,
        `- Задіяні перевірки: ${verifiedChecks.map(v => v.tool).join(', ') || 'файлова перевірка'}`,
        hasCssOrHtml ? '- Дотримуйтесь плоского BEM/SCSS без коментарів та зайвої вкладеності.' : '',
        usedInspect ? '- Підтверджуйте виправлення через browser_inspect у реальному Chromium.' : '',
      ]
        .filter(Boolean)
        .join('\n');

      const nextMarkdown = serializeSkillDocument(
        detail.skill.frontmatter,
        detail.body.trim() + '\n\n' + addition,
      );

      const proposal: SkillProposal = {
        id: randomUUID(),
        kind: 'improve',
        targetSkillId: target.skillId,
        slug: detail.skill.slug,
        name: detail.skill.name,
        description: detail.skill.description,
        category: detail.skill.category,
        rationale: `Під час виконання завдання зафіксовано ${completedOps.length} перевірених кроків із навичкою $${target.slug}. Пропонується закріпити перевірений патерн у документації навички.`,
        verificationCriteria,
        experienceSources: sources,
        markdown: nextMarkdown,
        status: 'pending',
        createdAt: now,
      };
      store.put('skillProposals', proposal);
      return proposal;
    } catch {
      return null;
    }
  }

  const slug = normalizeSkillSlug('workflow-' + (hasCssOrHtml ? 'frontend' : hasJs ? 'javascript' : 'project')) || 'learned-workflow';
  const name = slug;
  const description = `Повторно використовувана інструкція на основі перевіреного виконання: ${input.prompt.slice(0, 120)}`;
  const markdown = serializeSkillDocument(
    {
      name,
      description,
      compatibility: 'Continuum Local Agent (потрібен схвалений користувачем робочий простір)',
      metadata: {
        category: 'З досвіду',
        origin: 'experience',
        version: '1',
      },
      allowedTools: ['workspace_read', 'workspace_write', 'workspace_apply_patch'],
    },
    [
      `# ${name}`,
      '',
      '## Походження',
      `Сформовано на основі перевіреного завдання: ${input.prompt.slice(0, 200)}`,
      '',
      '## Робочий порядок',
      '1. Спочатку прочитайте релевантні файли у робочому просторі через workspace_read.',
      '2. Вносьте мінімальні точкові зміни без коментарів у JS/TS/HTML/SCSS.',
      '3. Обов’язково перевіряйте результат інструментами збірки або browser_inspect.',
      '',
      '## Критерії перевірки',
      ...verificationCriteria.map(c => '- ' + c),
    ].join('\n'),
  );

  const proposal: SkillProposal = {
    id: randomUUID(),
    kind: 'create',
    slug,
    name,
    description,
    category: 'З досвіду',
    rationale: `Завдання виконано та підтверджено (${completedOps.length} кроків), проте жодна наявна навичка не була активована.`,
    verificationCriteria,
    experienceSources: sources,
    markdown,
    status: 'pending',
    createdAt: now,
  };
  store.put('skillProposals', proposal);
  return proposal;
}
