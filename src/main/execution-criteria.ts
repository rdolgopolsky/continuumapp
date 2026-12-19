import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type {
  AgentOperation,
  CriterionEvidenceType,
  ExecutionCriterion,
  ImageAttachment,
  PlanStage,
  Workspace,
} from '../contracts';
import { affectsPage, analyzeBrowserRequirements, verifyBrowserCompletion } from './browser-verification';
import { fileHash, hasPermission, isBlockedSegment, projectPathFor, readText } from './workspaces';

export interface LocalGitState {
  hasRepo: boolean;
  localUserName: string | null;
  localUserEmail: string | null;
  headHash: string | null;
  indexVerified?: boolean;
  trackedFiles: string[];
  statusLines: string[];
}

export interface CriteriaEvaluationContext {
  space?: Workspace;
  operations: AgentOperation[];
  modifiedFiles: string[];
  originalPrompt: string;
  hasBrowserTab: boolean;
  hasBrowserInspect: boolean;
  supportsVision: boolean;
  stages?: PlanStage[];
  verifyAttachment?: (ref: ImageAttachment) => boolean;
}

export interface CriteriaEvaluationResult {
  criteria: ExecutionCriterion[];
  allMandatoryVerified: boolean;
  unmetMandatory: ExecutionCriterion[];
  hasBlocked: boolean;
  hasLlmOnlyUnverified: boolean;
}

const writeToolNames = new Set([
  'workspace_create_file',
  'workspace_apply_patch',
  'workspace_write',
  'workspace_restore_revision',
]);

const testCommandPattern = /^(?:(?:npm|pnpm|yarn)(?:\.cmd)?\s+(?:run\s+)?test\b|node(?:\.exe)?\s+--test\b|vitest\b)/iu;

function normalizeRelPath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/^\.\//u, '').trim();
}

function safeGitExec(root: string, args: string[]): { ok: boolean; stdout: string } {
  try {
    const ceiling = dirname(realpathSync.native(root));
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (ceiling && ceiling !== root) env.GIT_CEILING_DIRECTORIES = ceiling;
    const stdout = execFileSync(
      'git.exe',
      ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=NUL', ...args],
      { cwd: root, env, encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { ok: true, stdout: stdout.trim() };
  } catch {
    return { ok: false, stdout: '' };
  }
}

export function gitWriteGuard(args: Record<string, unknown>, criteria: () => ExecutionCriterion[]) {
  if (typeof args.executable !== 'string' || !/^git(?:\.exe)?$/iu.test(args.executable) ||
      !Array.isArray(args.args) || !args.args.some(arg => ['add','commit','stage'].includes(arg))) return;
  const missing = criteria().find(item => item.mandatory && item.status !== 'verified' &&
    (item.id === 'file:.gitignore' || item.id === 'git:gitignore-entries'));
  if (missing) return 'Перед індексацією та комітом перевір .gitignore в корені робочого простору. ' +
    (missing.failureReason || missing.description);
}

export function probeLocalGitState(space: Workspace | undefined): LocalGitState {
  if (!space || !space.directory || !existsSync(join(space.root, '.git'))) {
    return { hasRepo: false, localUserName: null, localUserEmail: null, headHash: null, trackedFiles: [], statusLines: [] };
  }
  const config = safeGitExec(space.root, ['config', '--local', '--null', '--get-regexp', '^user[.](name|email)$']);
  const local = (key:string) => config.stdout.split('\0').findLast(line => line.startsWith(key + '\n'))?.slice(key.length + 1).trim() || null;
  const headRes = safeGitExec(space.root, ['rev-parse', '--verify', 'HEAD']);
  const lsRes = safeGitExec(space.root, ['ls-files', '-z']);
  const statusRes = safeGitExec(space.root, ['status', '--short']);
  return {
    hasRepo: true,
    localUserName: local('user.name'),
    localUserEmail: local('user.email'),
    headHash: headRes.ok && /^[a-f0-9]{4,64}$/iu.test(headRes.stdout) ? headRes.stdout : null,
    indexVerified: lsRes.ok && statusRes.ok,
    trackedFiles: lsRes.ok ? lsRes.stdout.split('\0').filter(Boolean) : [],
    statusLines: statusRes.ok && statusRes.stdout ? statusRes.stdout.split(/\r?\n/u).map(s => s.trim()).filter(Boolean) : [],
  };
}

export function extractStageRequiredFiles(text: string): string[] {
  const found = new Set<string>();
  const addCandidate = (raw: string | undefined) => {
    if (!raw) return;
    const cleaned = normalizeRelPath(raw).replace(/[.,;:!?)'"`]+$/u, '');
    if (!cleaned || cleaned.includes('://') || /^\d+(?:\.\d+)+$/u.test(cleaned)) return;
    if (cleaned === '.env' || cleaned === 'node_modules' || cleaned.startsWith('node:')) return;
    if (!/^(?:\.gitignore|\.gitattributes|\.editorconfig|[\w./-]*\.[a-z][a-z0-9_-]*)$/iu.test(cleaned)) return;
    found.add(cleaned);
  };

  for (const match of text.matchAll(/(?:створи(?:ти)?|збере(?:жи|гти)|відредагу(?:й|вати)|онови(?:ти)?|реалізу(?:й|вати)|напиш(?:и|ати)|create|save|edit|update|write)\s+(?:(?:a|the)\s+)?(?:файл(?:и)?|file)?\s*`?((?:\.gitignore|\.gitattributes|[\w./-]+\.[a-z][\w-]*))`?(?=\s|[.,:;)]|$)/giu)) {
    addCandidate(match[1]);
  }
  for (const match of text.matchAll(/(?:створ|редагу|онови|збере|реалізу|create|save|edit|update)[^\n.]{0,50}?(?:файл(?:і|ах|у)?|file)\s+`?([\w./-]+\.[a-z][\w-]*)`?/giu)) {
    addCandidate(match[1]);
  }
  if (/(?:створи|збережи|реалізуй|create|save)(?=\s|$)/iu.test(text)) {
    for (const match of text.matchAll(/^\s*[-*]\s+`?([\w./-]*\.[a-z][\w-]*)`?(?=\s|[:;,]|$)/gimu)) {
      addCandidate(match[1]);
    }
  }
  for (const match of text.matchAll(/^\s*\d+[.)]\s+(?:створи|збережи|онови|реалізуй|напиши|create|save|edit|update)[^\n`]*?`?([\w./-]+\.[a-z][\w-]*)`?(?=\s|[.,:;)]|$)/gimu)) {
    addCandidate(match[1]);
  }
  const declared = /^\s*(?:файл\s+|file\s+)?`?([\w./-]+)`?\s+(?:створено|збережено|існує|наявний|exists|(?:was |is )?(?:created|saved))\s*[.!]?\s*$/iu.exec(text);
  if (declared) addCandidate(declared[1]);
  return [...found];
}

function extractGitignoreEntries(prompt: string): string[] {
  if (!/\.gitignore/iu.test(prompt)) return [];
  const entries = new Set<string>();
  const matches = prompt.match(/(?:\.env\b|node_modules\b|dist\b|coverage\b|\.cache\b)/giu) ?? [];
  for (const entry of matches) {
    entries.add(entry.trim());
  }
  return [...entries];
}

function isActionablePrompt(prompt: string, hasWorkspace: boolean, hasBrowser: boolean): boolean {
  const clean = prompt.trim();
  if (!clean) return false;
  const questionOnly = /^(?:що\s+робить|як\s+працює|поясни|розкажи|чим\s+відрізняється|what\s+does|how\s+does|explain|why\s+does)\b/iu.test(clean) &&
    !/(?:створ|редагу|онови|виправ|додай|запусти|виконай|ініціалізу|зроби\s+(?:коміт|файл|тест|скриншот)|відкрий|натисн|прокрут|create|edit|update|fix|run|init|commit|open|click|screenshot)/iu.test(clean);
  if (questionOnly) return false;
  if (hasBrowser && analyzeBrowserRequirements(clean).needsOpen) return true;
  if (!hasWorkspace) return false;
  if (extractStageRequiredFiles(clean).length > 0) return true;
  if (/(?:git\s+(?:init|commit|add|status|config)|ініціалізу[^\n]{0,20}git|перш[^\n]{0,20}коміт|npm\s+(?:run\s+)?test|node\s+--test|\bvitest\b|створи|відредагу|редагу|онови|виправ|додай|видали|перейменуй|запусти|протестуй|create|write|edit|patch|update|fix|refactor|test|commit)/iu.test(clean)) {
    return true;
  }
  return false;
}

function inferStageCriterionType(text: string): { evidenceType: CriterionEvidenceType; target?: string } {
  const files = extractStageRequiredFiles(text);
  if (files.length === 1 && !/\b(?:test|тест|npm|node\s+--test|git|скриншот|скріншот|screenshot|browser|overflow)\b/iu.test(text)) {
    return { evidenceType: 'file', target: files[0] };
  }
  if (/(?:\b(?:npm|pnpm|yarn)\s+(?:run\s+)?test\b|\bnode\s+--test\b|\bvitest\b|запусти[^\n]{0,25}тест|тести\s+проход)/iu.test(text)) {
    return { evidenceType: 'test' };
  }
  if (/(?:\bgit\s+(?:init|commit|add|status|config)\b|перш[^\n]{0,20}коміт|user\.name|user\.email)/iu.test(text)) {
    return { evidenceType: 'git' };
  }
  if (/(?:скриншот|скріншот|screenshot)/iu.test(text)) {
    return { evidenceType: 'screenshot' };
  }
  if (/(?:browser_tab|browser_inspect|overflow|переповнен|viewport|computed\s*styles?|\bdom\b)/iu.test(text)) {
    return { evidenceType: 'browser' };
  }
  if (files.length > 0) {
    return { evidenceType: 'file', target: files[0] };
  }
  return { evidenceType: 'llm' };
}

export function extractExecutionCriteria(input: {
  prompt: string;
  hasWorkspace: boolean;
  hasBrowser: boolean;
  stages?: PlanStage[];
}): ExecutionCriterion[] {
  const prompt = input.prompt.trim();
  const criteria: ExecutionCriterion[] = [];
  const hasBrowserReq = input.hasBrowser && analyzeBrowserRequirements(prompt).needsOpen;
  if (!isActionablePrompt(prompt, input.hasWorkspace, hasBrowserReq) && !input.stages?.length) {
    return [];
  }

  const pushCriterion = (criterion: ExecutionCriterion) => {
    if (!criteria.some(item => item.id === criterion.id)) {
      criteria.push(criterion);
    }
  };

  if (input.hasWorkspace) {
    const requestedFiles = extractStageRequiredFiles(prompt);
    for (const filePath of requestedFiles) {
      pushCriterion({
        id: 'file:' + filePath.toLowerCase(),
        description: 'Створити або зберегти файл ' + filePath,
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: [],
        evidenceType: 'file',
        target: filePath,
      });
    }

    const gitignoreEntries = extractGitignoreEntries(prompt);
    if (gitignoreEntries.length > 0) {
      pushCriterion({
        id: 'git:gitignore-entries',
        description: 'Файл .gitignore виключає: ' + gitignoreEntries.join(', '),
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: criteria.some(c => c.id === 'file:.gitignore') ? ['file:.gitignore'] : [],
        evidenceType: 'file',
        target: '.gitignore',
      });
    }

    const asksGitInit = /(?:ініціалізу(?:й|вати)|init)\s+git|\bgit\s+init\b/iu.test(prompt);
    const asksLocalName = /локальн[^\n]{0,50}user\.name|user\.name[^\n]{0,50}локальн|user\.name/iu.test(prompt) && /локальн|репозитор|git/iu.test(prompt);
    const asksLocalEmail = /локальн[^\n]{0,50}user\.email|user\.email[^\n]{0,50}локальн|user\.email/iu.test(prompt) && /локальн|репозитор|git/iu.test(prompt);
    const asksCommit = /(?:(?:зроби|виконай|створи|потрібен|зробити|виконати|створити)\s+(?:(?:перший\s+)?коміт|git\s+commit)|(?:make|create|run)\s+(?:(?:the\s+)?(?:first\s+)?commit|git\s+commit))/iu.test(prompt);
    const asksGitStatus = /git\s+status/iu.test(prompt) && /перевір|переконайся|статус|не\s+потрапили/iu.test(prompt);

    if (asksGitInit) {
      pushCriterion({
        id: 'git:init',
        description: 'Ініціалізувати локальний Git-репозиторій (.git)',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: [],
        evidenceType: 'git',
        target: 'git init',
      });
    }
    if (asksLocalName) {
      pushCriterion({
        id: 'git:local-user-name',
        description: 'Налаштувати локальний git config user.name у репозиторії',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: asksGitInit ? ['git:init'] : [],
        evidenceType: 'git',
        target: 'user.name',
      });
    }
    if (asksLocalEmail) {
      pushCriterion({
        id: 'git:local-user-email',
        description: 'Налаштувати локальний git config user.email у репозиторії',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: asksGitInit ? ['git:init'] : [],
        evidenceType: 'git',
        target: 'user.email',
      });
    }
    if (asksCommit) {
      const commitDeps = ['git:init', 'file:.gitignore', 'git:gitignore-entries', 'git:local-user-name', 'git:local-user-email']
        .filter(depId => criteria.some(c => c.id === depId));
      pushCriterion({
        id: 'git:commit',
        description: 'Створити підтверджений Git-коміт із валідним HEAD',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: commitDeps,
        evidenceType: 'git',
        target: 'git commit',
      });
    }
    if (asksGitStatus) {
      pushCriterion({
        id: 'git:status',
        description: 'Перевірити стан репозиторію через git status',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: asksCommit ? ['git:commit'] : asksGitInit ? ['git:init'] : [],
        evidenceType: 'git',
        target: 'git status',
      });
    }

    const asksTestRun = /(?:запусти|виконай|прожени|run|execute)[^\n]{0,40}(?:\b(?:npm|pnpm|yarn)\s+(?:run\s+)?test\b|\bnode\s+--test\b|\bvitest\b|тест(?:и|ів|ування)?(?![\p{L}]))/iu.test(prompt) ||
      /\b(?:npm|pnpm|yarn)\s+(?:run\s+)?test\b|\bnode\s+--test\b/iu.test(prompt);
    if (asksTestRun) {
      const fileDeps = criteria.filter(c => c.evidenceType === 'file').map(c => c.id);
      pushCriterion({
        id: 'test:run',
        description: 'Запустити тестову команду та отримати код завершення 0 після останніх змін',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: fileDeps,
        evidenceType: 'test',
        target: 'test',
      });
    }
  }

  if (hasBrowserReq) {
    const req = analyzeBrowserRequirements(prompt);
    if (req.needsOpen) {
      pushCriterion({
        id: 'browser:open',
        description: 'Відкрити або оглянути цільову сторінку',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: [],
        evidenceType: 'browser',
        target: 'go',
      });
    }
    if (req.needsNewTab) {
      pushCriterion({
        id: 'browser:new-tab',
        description: 'Створити нову вкладку через browser_tab (new-tab)',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: ['browser:open'],
        evidenceType: 'browser',
        target: 'new-tab',
      });
    }
    if (req.needsSwitch) {
      pushCriterion({
        id: 'browser:switch',
        description: 'Перемкнутися між вкладками через browser_tab (switch)',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: req.needsNewTab ? ['browser:new-tab'] : ['browser:open'],
        evidenceType: 'browser',
        target: 'switch',
      });
    }
    if (req.needsViewport) {
      pushCriterion({
        id: 'browser:viewport',
        description: 'Змінити розмір viewport у браузері',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: ['browser:open'],
        evidenceType: 'browser',
        target: 'viewport',
      });
    }
    if (req.needsInspect) {
      pushCriterion({
        id: 'browser:inspect',
        description: 'Дослідити DOM і computed styles сторінки',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: ['browser:open'],
        evidenceType: 'browser',
        target: 'inspect',
      });
    }
    if (req.needsClick) {
      pushCriterion({
        id: 'browser:click',
        description: 'Натиснути цільовий елемент через browser_tab (click)',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: ['browser:open'],
        evidenceType: 'browser',
        target: 'click',
      });
    }
    if (req.needsScroll) {
      pushCriterion({
        id: 'browser:scroll',
        description: 'Прокрутити сторінку через browser_tab (scroll)',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: ['browser:open'],
        evidenceType: 'browser',
        target: 'scroll',
      });
    }
    if (req.needsFileEdit) {
      pushCriterion({
        id: 'browser:file-edit',
        description: 'Внести фактичні правки у вихідний файл (CSS/HTML/JS)',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: req.needsInspect ? ['browser:inspect'] : ['browser:open'],
        evidenceType: 'file',
        target: 'browser_edit',
      });
    }
    if (req.needsPostEditRecheck) {
      pushCriterion({
        id: 'browser:post-edit-recheck',
        description: 'Оновити сторінку й повторно перевірити верстку після правок',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: req.needsFileEdit ? ['browser:file-edit'] : ['browser:open'],
        evidenceType: 'browser',
        target: 'recheck',
      });
    }
    if (req.expectsNoOverflow) {
      pushCriterion({
        id: 'browser:no-overflow',
        description: 'Підтвердити відсутність горизонтального переповнення (overflow) на цільових ширинах',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: req.needsPostEditRecheck ? ['browser:post-edit-recheck'] : ['browser:open'],
        evidenceType: 'browser',
        target: 'no-overflow',
      });
    }
    if (req.needsScreenshot) {
      pushCriterion({
        id: 'browser:screenshot',
        description: req.expectsTwoScreenshots
          ? 'Зробити скриншоти до та після редагування сторінки'
          : 'Зробити скриншот сторінки та зберегти артефакт',
        source: 'user_prompt',
        mandatory: true,
        status: 'pending',
        dependsOn: req.needsPostEditRecheck ? ['browser:post-edit-recheck'] : ['browser:open'],
        evidenceType: 'screenshot',
        target: req.expectsTwoScreenshots ? '2' : '1',
      });
    }
  }

  if (input.stages?.length) {
    const lastCriterionByStage = new Map<string, string>();
    for (const stage of input.stages) {
      const stageText = [stage.title, stage.objective, ...stage.acceptanceCriteria].join('\n');
      for (const filePath of extractStageRequiredFiles(stageText)) {
        pushCriterion({
          id: 'file:' + filePath.toLowerCase(),
          description: 'Створити або зберегти файл ' + filePath,
          source: 'plan_stage',
          mandatory: true,
          status: 'pending',
          dependsOn: stage.dependsOn.map(dep => lastCriterionByStage.get(dep)).filter((v): v is string => Boolean(v)),
          evidenceType: 'file',
          stageId: stage.id,
          target: filePath,
        });
      }
      stage.acceptanceCriteria.forEach((text, idx) => {
        const inferred = inferStageCriterionType(text);
        if (inferred.evidenceType === 'file' && inferred.target && criteria.some(c => c.id === 'file:' + inferred.target!.toLowerCase())) {
          const existing = criteria.find(c => c.id === 'file:' + inferred.target!.toLowerCase());
          if (existing && !existing.stageId) existing.stageId = stage.id;
          lastCriterionByStage.set(stage.id, 'file:' + inferred.target.toLowerCase());
          return;
        }
        const id = `stage:${stage.id}:${idx}`;
        const deps = stage.dependsOn.map(dep => lastCriterionByStage.get(dep)).filter((v): v is string => Boolean(v));
        pushCriterion({
          id,
          description: text,
          source: 'plan_stage',
          mandatory: true,
          status: 'pending',
          dependsOn: deps,
          evidenceType: inferred.evidenceType,
          stageId: stage.id,
          target: inferred.target,
        });
        lastCriterionByStage.set(stage.id, id);
      });
    }
  }

  return criteria;
}

export function mergeCriteria(existing: ExecutionCriterion[], incoming: ExecutionCriterion[]): ExecutionCriterion[] {
  const byId = new Map<string, ExecutionCriterion>();
  for (const item of existing) {
    byId.set(item.id, { ...item });
  }
  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, {
        ...item,
        status: item.status === 'verified' ? 'pending' : item.status,
        evidenceRef: undefined,
      });
      continue;
    }
    if (prev.mandatory) {
      byId.set(item.id, {
        ...prev,
        dependsOn: [...new Set([...prev.dependsOn, ...item.dependsOn])],
        stageId: prev.stageId ?? item.stageId,
      });
    }
  }
  return [...byId.values()];
}

export function evaluateExecutionCriteria(
  rawCriteria: ExecutionCriterion[],
  ctx: CriteriaEvaluationContext,
): CriteriaEvaluationResult {
  const criteria = rawCriteria.map(item => ({ ...item }));
  if (!criteria.length) {
    return { criteria, allMandatoryVerified: true, unmetMandatory: [], hasBlocked: false, hasLlmOnlyUnverified: false };
  }

  const completedOps = ctx.operations.filter(op => op.status === 'completed');
  const gitState = probeLocalGitState(criteria.some(c => c.id.startsWith('git:')) && ctx.space && hasPermission(ctx.space, 'git') ? ctx.space : undefined);
  const browserCheck = verifyBrowserCompletion({
    text: ctx.originalPrompt,
    operations: ctx.operations,
    modifiedFiles: ctx.modifiedFiles,
    hasBrowserTab: ctx.hasBrowserTab,
    hasBrowserInspect: ctx.hasBrowserInspect,
    supportsVision: ctx.supportsVision,
  });

  const validScreenshots = completedOps.filter(
    op => Boolean(op.imageAttachment) && (!ctx.verifyAttachment || ctx.verifyAttachment(op.imageAttachment!)),
  );
  const hasPermissionOrBlocked = (perm: Parameters<typeof hasPermission>[1]) => Boolean(ctx.space && hasPermission(ctx.space, perm));
  const stageMap = new Map((ctx.stages ?? []).map(s => [s.id, s]));

  for (const item of criteria) {
    const stage = item.stageId ? stageMap.get(item.stageId) : undefined;
    if (stage?.status === 'blocked') {
      item.status = 'blocked';
      item.failureReason = stage.errors.at(-1) ?? 'Етап заблоковано.';
      continue;
    }

    if (item.id === 'git:gitignore-entries' && ctx.space) {
      if (!hasPermissionOrBlocked('read')) {
        item.status = 'blocked';
        item.failureReason = 'Відсутній дозвіл read для перевірки .gitignore.';
        continue;
      }
      try {
        const fullPath = projectPathFor(ctx.space, '.gitignore', 'read', true);
        if (!existsSync(fullPath)) {
          item.status = 'pending';
          item.failureReason = 'Файл .gitignore ще не створено.';
          item.evidenceRef = undefined;
          continue;
        }
        const content = readText(fullPath, 64 * 1024);
        const requiredEntries = extractGitignoreEntries(ctx.originalPrompt);
        const patterns = content.split(/\r?\n/u).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
        const missingEntries = requiredEntries.filter(entry => {
          const literal = entry === 'node_modules' || entry === 'coverage' || entry === 'dist' || entry === '.cache' ? entry + '/' : entry;
          if (!patterns.some(pattern => [entry,literal].includes(pattern.replace(/^\//u,'')))) return true;
          if (!gitState.hasRepo || !ctx.space) return false;
          return !safeGitExec(ctx.space.root,['check-ignore','--no-index','--',literal]).ok ||
            gitState.trackedFiles.some(file => file === entry || file.startsWith(entry + '/'));
        });
        if (missingEntries.length) {
          item.status = 'failed';
          item.failureReason = 'У .gitignore відсутні обов’язкові записи: ' + missingEntries.join(', ');
          item.evidenceRef = undefined;
        } else {
          item.status = 'verified';
          item.evidenceRef = '.gitignore:' + fileHash(content).slice(0, 12);
          item.failureReason = undefined;
        }
      } catch (err) {
        item.status = 'failed';
        item.failureReason = err instanceof Error ? err.message : String(err);
      }
      continue;
    }

    if (item.evidenceType === 'file') {
      if (item.target === 'browser_edit') {
        const editOps = completedOps.filter(op => writeToolNames.has(op.tool) && Boolean(op.change));
        if (editOps.length > 0 || ctx.modifiedFiles.length > 0) {
          item.status = 'verified';
          item.evidenceRef = editOps.at(-1)?.change?.path ?? ctx.modifiedFiles.at(-1);
          item.failureReason = undefined;
        } else if (ctx.space && !hasPermissionOrBlocked('edit') && !hasPermissionOrBlocked('create')) {
          item.status = 'blocked';
          item.failureReason = 'Відсутній дозвіл на створення або редагування файлів.';
        } else {
          item.status = 'pending';
          item.failureReason = 'Файлові правки ще не виконано.';
          item.evidenceRef = undefined;
        }
        continue;
      }
      if (!ctx.space) {
        item.status = 'blocked';
        item.failureReason = 'Робочий простір відсутній для файлової вимоги.';
        continue;
      }
      const target = item.target ?? '';
      if (!target) continue;
      if (!hasPermissionOrBlocked('create') && !hasPermissionOrBlocked('edit') && !existsSync(projectPathFor(ctx.space, target, 'read', true))) {
        item.status = 'blocked';
        item.failureReason = 'Відсутній дозвіл на створення/редагування для ' + target;
        continue;
      }
      try {
        const fullPath = projectPathFor(ctx.space, target, 'read', true);
        if (!existsSync(fullPath)) {
          item.status = 'pending';
          item.failureReason = 'Файл відсутній на диску: ' + target;
          item.evidenceRef = undefined;
        } else {
          const text = readText(fullPath, 256 * 1024);
          const update = [...ctx.originalPrompt.matchAll(/(?:онови|відредагуй|update|edit)\s+(?:(?:файл|file)\s+)?[\x60]?([\w./-]+\.[\w-]+)/giu)]
            .some(match => normalizeRelPath(match[1]).toLowerCase() === target.toLowerCase());
          if (update && !ctx.modifiedFiles.some(path => normalizeRelPath(path).toLowerCase() === target.toLowerCase())) {
            item.status = 'pending';
            item.failureReason = 'Не підтверджено оновлення ' + target;
            item.evidenceRef = undefined;
          } else if (!text.trim()) {
            item.status = 'failed';
            item.failureReason = 'Файл порожній: ' + target;
            item.evidenceRef = undefined;
          } else {
            item.status = 'verified';
            item.evidenceRef = target + ':' + fileHash(text).slice(0, 12);
            item.failureReason = undefined;
          }
        }
      } catch (err) {
        item.status = 'failed';
        item.failureReason = err instanceof Error ? err.message : String(err);
        item.evidenceRef = undefined;
      }
      continue;
    }

    if (item.evidenceType === 'git') {
      if (!ctx.space) {
        item.status = 'blocked';
        item.failureReason = 'Для Git-операцій потрібен робочий простір.';
        continue;
      }
      if (!hasPermissionOrBlocked('git')) {
        item.status = 'blocked';
        item.failureReason = 'Робочий простір не має дозволу git.';
        continue;
      }
      if (item.id === 'git:init') {
        if (gitState.hasRepo) {
          item.status = 'verified';
          item.evidenceRef = '.git';
          item.failureReason = undefined;
        } else {
          item.status = 'pending';
          item.failureReason = 'Репозиторій .git ще не ініціалізовано.';
          item.evidenceRef = undefined;
        }
      } else if (item.id === 'git:local-user-name') {
        if (gitState.localUserName) {
          item.status = 'verified';
          item.evidenceRef = 'git config --local user.name=' + gitState.localUserName;
          item.failureReason = undefined;
        } else {
          item.status = 'pending';
          item.failureReason = 'Локальний git config user.name не налаштовано.';
          item.evidenceRef = undefined;
        }
      } else if (item.id === 'git:local-user-email') {
        if (gitState.localUserEmail) {
          item.status = 'verified';
          item.evidenceRef = 'git config --local user.email=' + gitState.localUserEmail;
          item.failureReason = undefined;
        } else {
          item.status = 'pending';
          item.failureReason = 'Локальний git config user.email не налаштовано.';
          item.evidenceRef = undefined;
        }
      } else if (item.id === 'git:status') {
        const statusOp = completedOps.find(op => op.tool === 'terminal_run' && /^git(?:\.exe)?\s+status\b/iu.test(op.target ?? ''));
        const ignored = extractGitignoreEntries(ctx.originalPrompt);
        const leaked = ignored.filter(entry => gitState.trackedFiles.some(file => file === entry || file.startsWith(entry + '/')));
        if (leaked.length) {
          item.status = 'failed';
          item.failureReason = 'До індексу/коміту Git потрапили заборонені об’єкти: ' + leaked.join(', ');
          item.evidenceRef = undefined;
        } else if (gitState.indexVerified && (statusOp || criteria.some(c => c.id === 'git:commit' && c.status === 'verified'))) {
          item.status = 'verified';
          item.evidenceRef = 'git status (exit 0)';
          item.failureReason = undefined;
        } else {
          item.status = 'pending';
          item.failureReason = 'Потрібен підтверджений запуск git status у корені простору.';
          item.evidenceRef = undefined;
        }
      } else {
        const commitOp = completedOps.findLast(
          op => op.tool === 'terminal_run' && /^git(?:\.exe)?\s+commit(?:\s|$)/iu.test(op.target ?? '') && !/(?:--dry-run|--help|-h)/iu.test(op.target ?? ''),
        );
        const proof = commitOp && completedOps.slice(completedOps.indexOf(commitOp)).find(op =>
          op.tool === 'terminal_run' && op.command?.cwd === commitOp.command?.cwd &&
          (op === commitOp || /^git(?:\.exe)?\s+rev-parse\b/iu.test(op.target ?? '')) &&
          /^Git HEAD: [a-f0-9]{4,64}$/u.test(op.result ?? '') && gitState.headHash?.startsWith(op.result!.slice(10)));
        if (gitState.indexVerified && gitState.headHash && proof) {
          item.status = 'verified';
          item.evidenceRef = 'HEAD:' + gitState.headHash;
          item.failureReason = undefined;
        } else {
          item.status = 'pending';
          item.failureReason = 'Потрібен підтверджений Git-коміт із валідним HEAD.';
          item.evidenceRef = undefined;
        }
      }
      continue;
    }

    if (item.evidenceType === 'test') {
      if (ctx.space && !hasPermissionOrBlocked('testBuild') && !hasPermissionOrBlocked('terminal')) {
        item.status = 'blocked';
        item.failureReason = 'Відсутній дозвіл testBuild для запуску тестів.';
        continue;
      }
      const lastTestIdx = ctx.operations.findLastIndex(op => op.tool === 'terminal_run' && testCommandPattern.test(op.target ?? ''));
      const lastTest = lastTestIdx >= 0 ? ctx.operations[lastTestIdx] : undefined;
      if (!lastTest) {
        item.status = 'pending';
        item.failureReason = 'Потрібен підтверджений запуск тестової команди.';
        item.evidenceRef = undefined;
      } else if (lastTest.status !== 'completed' && ctx.operations.slice(lastTestIdx + 1).some(op =>
        op.status === 'completed' && op.change && !/\.(?:md|txt)$/iu.test(op.change.path))) {
        item.status = 'pending';
        item.failureReason = 'Після помилки внесено зміни. Повторіть тестову команду для нової ревізії.';
        item.evidenceRef = undefined;
      } else if (lastTest.status !== 'completed') {
        item.status = 'failed';
        item.failureReason = lastTest.error ?? 'Тестова команда завершилася з помилкою.';
        item.evidenceRef = undefined;
      } else {
        const changedAfter = ctx.operations.slice(lastTestIdx + 1).some(op => op.status === 'completed' && op.change && !/\.(?:md|txt)$/iu.test(op.change.path));
        if (changedAfter) {
          item.status = 'pending';
          item.failureReason = 'Після запуску тестів код змінено; повторіть тестову команду.';
          item.evidenceRef = undefined;
        } else {
          item.status = 'verified';
          item.evidenceRef = (lastTest.target ?? 'test') + ' (exit 0)';
          item.failureReason = undefined;
        }
      }
      continue;
    }

    if (item.evidenceType === 'screenshot') {
      if (!ctx.supportsVision) {
        item.status = 'blocked';
        item.failureReason = 'Модель не підтримує Vision для перевірки скриншота.';
        continue;
      }
      if (!ctx.hasBrowserTab && !ctx.hasBrowserInspect) {
        item.status = 'blocked';
        item.failureReason = 'Браузерні дії або дозвіл на сайт недоступні.';
        continue;
      }
      const neededCount = item.target === '2' ? 2 : 1;
      const writeOps = completedOps.filter(op => writeToolNames.has(op.tool) && affectsPage(op));
      const lastEditAt = writeOps.length ? Math.max(...writeOps.map(op => op.finishedAt ?? op.startedAt)) : 0;
      const afterEditShots = lastEditAt > 0
        ? validScreenshots.filter(op => (op.finishedAt ?? op.startedAt) >= lastEditAt)
        : validScreenshots;
      const ok = neededCount >= 2
        ? validScreenshots.length >= 2 && (lastEditAt === 0 || (validScreenshots.some(op => (op.finishedAt ?? op.startedAt) <= lastEditAt) && afterEditShots.length >= 1))
        : validScreenshots.length >= 1 && (lastEditAt === 0 || afterEditShots.length >= 1);
      if (ok) {
        item.status = 'verified';
        item.evidenceRef = validScreenshots.map(op => op.imageAttachment?.artifactId).filter(Boolean).join(',');
        item.failureReason = undefined;
      } else {
        item.status = 'pending';
        item.failureReason = neededCount >= 2
          ? 'Потрібні скриншоти до та після змін із підтвердженим артефактом поточного чату.'
          : 'Потрібен скриншот із підтвердженим артефактом поточного чату.';
        item.evidenceRef = undefined;
      }
      continue;
    }

    if (item.evidenceType === 'browser') {
      if (!ctx.hasBrowserTab && !ctx.hasBrowserInspect) {
        item.status = 'blocked';
        item.failureReason = 'Дозвіл на браузерний сайт або інструменти огляду відсутній.';
        continue;
      }
      const browserOps = completedOps.filter(op => op.tool === 'browser_tab' || op.tool === 'browser_inspect');
      const target = item.target ?? '';
      let ok = false;
      if (target === 'go') {
        ok = browserOps.some(op => op.tool === 'browser_inspect' || op.target === 'go' || op.target === 'new-tab');
      } else if (['new-tab', 'switch', 'viewport', 'inspect', 'click', 'scroll'].includes(target)) {
        ok = target === 'inspect'
          ? browserOps.some(op => op.tool === 'browser_inspect' || op.target === 'inspect')
          : target === 'viewport'
            ? browserOps.some(op => op.target === 'viewport' || op.tool === 'browser_inspect')
            : browserOps.some(op => op.tool === 'browser_tab' && op.target === target);
      } else if (target === 'recheck') {
        ok = browserCheck.postEditRechecked;
      } else if (target === 'no-overflow') {
        ok = browserCheck.latestOverflow === false && !browserCheck.missing.some(m => m.includes('overflow'));
      } else {
        ok = browserCheck.passed;
      }
      if (ok) {
        item.status = 'verified';
        item.evidenceRef = browserOps.at(-1)?.tool + ':' + (browserOps.at(-1)?.target ?? 'ok');
        item.failureReason = undefined;
      } else {
        item.status = 'pending';
        item.failureReason = browserCheck.missing.find(m => m.toLowerCase().includes(target)) ?? item.description;
        item.evidenceRef = undefined;
      }
      continue;
    }

    if (item.evidenceType === 'llm' && stage?.status === 'completed' && stage.verified) {
      item.status = 'verified';
      item.evidenceRef = 'stage:' + stage.id;
      item.failureReason = undefined;
    }
  }

  const byId = new Map(criteria.map(c => [c.id, c]));
  for (const item of criteria) {
    if (!item.dependsOn.length) continue;
    const brokenDep = item.dependsOn.map(id => byId.get(id)).find(dep => dep && (dep.status === 'failed' || dep.status === 'blocked'));
    if (brokenDep && item.status === 'verified') {
      item.status = 'pending';
      item.failureReason = 'Залежний критерій не підтверджено: ' + brokenDep.description;
    }
  }

  const mandatory = criteria.filter(c => c.mandatory);
  const unmetMandatory = mandatory.filter(c => c.status !== 'verified');
  const hasBlocked = unmetMandatory.some(c => c.status === 'blocked');
  const hasLlmOnlyUnverified = unmetMandatory.some(c => c.evidenceType === 'llm');

  return {
    criteria,
    allMandatoryVerified: unmetMandatory.length === 0,
    unmetMandatory,
    hasBlocked,
    hasLlmOnlyUnverified,
  };
}

export function formatMissingCwdDiagnostic(space: Workspace, requestedCwd: string): string {
  let availableDirectories: string[] = [];
  if (space.directory) {
    try {
      availableDirectories = readdirSync(space.root, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && !isBlockedSegment(entry.name))
        .map(entry => entry.name)
        .slice(0, 30);
    } catch {
      availableDirectories = [];
    }
  }
  return JSON.stringify({
    code: 'path_missing',
    missingCwd: requestedCwd,
    workspaceRoot: '.',
    availableDirectories,
    message: 'Робоча директорія «' + requestedCwd + '» не існує в активному просторі.',
    suggestedAction: 'Команда не запускалася. Перевір доступні директорії (availableDirectories) або для кореня простору явно повтори команду з cwd="." чи без cwd.',
  });
}

export class RepeatedErrorGuard {
  private stateRevision = 0;
  private failureCounts = new Map<string, { count: number; lastError: string }>();
  private completedIdempotent = new Map<string, string>();

  get revision(): number {
    return this.stateRevision;
  }

  markStateChanged(): void {
    this.stateRevision++;
  }

  private normalizeArgs(tool: string, args: Record<string, unknown>): string {
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(args).sort()) {
      const value = args[key];
      if (key === 'cwd' && typeof value === 'string') {
        clean[key] = value.trim().replace(/\\/gu, '/').replace(/^\.\//u, '') || '.';
      } else if (key === 'path' && typeof value === 'string') {
        clean[key] = normalizeRelPath(value);
      } else {
        clean[key] = value;
      }
    }
    if (tool === 'terminal_run' && clean.cwd === undefined) {
      clean.cwd = '.';
    }
    return JSON.stringify(clean);
  }

  buildSignature(tool: string, args: Record<string, unknown>, workspaceId: string, cwd: string, errorType = ''): string {
    const raw = [tool, this.normalizeArgs(tool, args), workspaceId, cwd || '.', errorType, String(this.stateRevision)].join('|');
    return createHash('sha256').update(raw).digest('hex').slice(0, 24);
  }

  private idempotentKey(tool: string, args: Record<string, unknown>, workspaceId: string, cwd: string): string | null {
    if (tool === 'terminal_run') {
      const exec = typeof args.executable === 'string' ? args.executable.toLowerCase().replace(/\.exe$/u, '') : '';
      const cmdArgs = Array.isArray(args.args) ? args.args.filter((a): a is string => typeof a === 'string') : [];
      if (exec === 'git' && cmdArgs.length === 1 && cmdArgs[0] === 'init') {
        return ['git_init', workspaceId, cwd || '.'].join('|');
      }
    }
    return null;
  }

  checkBeforeRun(
    tool: string,
    args: Record<string, unknown>,
    workspaceId: string,
    cwd: string,
  ): { blocked: boolean; alreadyDone?: boolean; stopLoop?: boolean; repeatCount?: number; message?: string } {
    const idem = this.idempotentKey(tool, args, workspaceId, cwd);
    if (idem && this.completedIdempotent.has(idem)) {
      return {
        blocked: true,
        alreadyDone: true,
        message: 'Операцію вже підтверджено: ' + this.completedIdempotent.get(idem) + '. Не повторюй її без потреби; переходь до наступної невиконаної вимоги.',
      };
    }

    const prefix = [tool, this.normalizeArgs(tool, args), workspaceId, cwd || '.', String(this.stateRevision)].join('|');
    const existing = this.failureCounts.get(prefix);
    if (existing && existing.count >= 2) {
      existing.count += 1;
      return {
        blocked: true,
        repeatCount: existing.count,
        stopLoop: existing.count >= 4,
        message: JSON.stringify({
          code: 'repeated_error_blocked',
          tool,
          cwd: cwd || '.',
          repeatCount: existing.count,
          lastError: existing.lastError,
          suggestedAction: existing.lastError.includes('path_missing') || existing.lastError.includes('не існує')
            ? 'Повтор тієї самої команди з неіснуючим шляхом заблоковано. Перевір корінь простору (cwd=".") або доступні директорії через workspace_list.'
            : existing.lastError.includes('stale_patch') || existing.lastError.includes('не знайдено') || existing.lastError.includes('не збігається')
              ? 'Повтор застарілого патчу заблоковано. Спочатку перечитай файл через workspace_read_range, щоб оновити хеш і рядки.'
              : 'Повтор ідентичної помилки заблоковано до зміни стану або виправлення аргументів.',
        }),
      };
    }
    return { blocked: false };
  }

  recordSuccess(
    tool: string,
    args: Record<string, unknown>,
    workspaceId: string,
    cwd: string,
    evidenceSummary: string,
    mutatesState: boolean,
  ): void {
    const idem = this.idempotentKey(tool, args, workspaceId, cwd);
    if (idem) {
      this.completedIdempotent.set(idem, evidenceSummary || 'виконано');
    }
    if (mutatesState || tool === 'workspace_read' || tool === 'workspace_read_range') {
      this.stateRevision++;
    }
  }

  recordFailure(
    tool: string,
    args: Record<string, unknown>,
    workspaceId: string,
    cwd: string,
    errorType: string,
    diagnostic: string,
  ): { count: number; signature: string } {
    const key = [tool, this.normalizeArgs(tool, args), workspaceId, cwd || '.', String(this.stateRevision)].join('|');
    const prev = this.failureCounts.get(key);
    const count = (prev?.count ?? 0) + 1;
    this.failureCounts.set(key, { count, lastError: errorType + ': ' + diagnostic.slice(0, 220) });
    return { count, signature: this.buildSignature(tool, args, workspaceId, cwd, errorType) };
  }
}
