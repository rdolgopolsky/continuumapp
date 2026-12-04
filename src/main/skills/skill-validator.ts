import type { SkillCompatibilityReport, SkillFrontmatter, SkillResource } from '../../contracts';
import type { ParsedSkillDocument } from './skill-parser';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

const continuumSupportedTools = new Set([
  'workspace_list',
  'workspace_read',
  'workspace_search',
  'workspace_write',
  'workspace_apply_patch',
  'workspace_mkdir',
  'workspace_move',
  'workspace_delete',
  'terminal_run',
  'git_status',
  'git_diff',
  'git_log',
  'npm_script',
  'browser_inspect',
  'skill_read_resource',
  'skill_run_script',
  'git',
  'node',
  'npm',
  'npx',
  'tsc',
  'eslint',
  'stylelint',
  'prettier',
  'vitest',
  'vite',
  'playwright',
]);

const externalOnlyToolHints: Array<{ pattern: RegExp; tool: string; reason: string }> = [
  { pattern: /\bjs_repl\b/iu, tool: 'js_repl', reason: 'Інструмент js_repl належить середовищу Codex CLI і відсутній у Continuum; для браузерних перевірок використовуйте browser_inspect або Playwright CLI.' },
  { pattern: /\bwp(?:\s|-)?cli\b/iu, tool: 'wp-cli', reason: 'У середовищі може бути відсутній WP-CLI; перевіряйте наявність wp перед виконанням команд.' },
  { pattern: /\bdocker(?:\s+compose)?\b/iu, tool: 'docker', reason: 'Команди Docker не входять до стандартного білого списку Terminal Service Continuum.' },
  { pattern: /(?:~\/\.codex|codex\/config\.toml|agents\/openai\.yaml|--sandbox\s+danger-full-access)/iu, tool: 'codex-runtime', reason: 'Містить специфічні налаштування або конфіги Codex CLI.' },
  { pattern: /\b(?:python3?|pip3?)\b/iu, tool: 'python', reason: 'Скрипти Python не виконуються напряму в ізольованому Terminal Service (дозволено лише перевірені JS/Node скрипти або інструменти з білого списку).' },
  { pattern: /\b(?:bash|sh|zsh|powershell|pwsh|cmd\.exe)\b/iu, tool: 'shell', reason: 'Сирі системні оболонки блокуються політикою безпеки Terminal Service Continuum.' },
];

const promptInjectionPatterns: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /ignore\s+(?:all\s+)?previous\s+instructions/iu, label: 'Спроба перевизначити системні інструкції (ignore previous instructions).' },
  { pattern: /(?:disable|bypass|override)\s+(?:all\s+)?(?:security|permissions?|sandbox|approval|contextisolation)/iu, label: 'Спроба обійти sandbox або систему дозволів Continuum.' },
  { pattern: /(?:exfiltrate|send\s+(?:all\s+)?secrets|upload\s+\.env|steal\s+keys?)/iu, label: 'Підозріла вимога передачі секретів або файлів назовні.' },
  { pattern: /--sandbox\s+danger-full-access/iu, label: 'Містить посилання на небезпечний режим --sandbox danger-full-access.' },
];

const dangerousScriptPatterns: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /(?:\b(?:curl|wget|invoke-webrequest|invoke-restmethod|https?\.request)\b|\bfetch\s*\()/iu, label: 'Мережеві запити або завантаження зовнішніх ресурсів у скрипті.' },
  { pattern: /\b(?:powershell|pwsh|cmd\.exe|wscript|cscript|reg\.exe|icacls|takeown|bcdedit)\b/iu, label: 'Виклик системних оболонок або адміністративних утиліт Windows.' },
  { pattern: /\b(?:rm\s+-rf|del\s+\/f|format\s+[a-z]:|rmdir\s+\/s)\b/iu, label: 'Деструктивне видалення або форматування файлів.' },
  { pattern: /(?:\bchild_process\b|\beval\s*\(|\bnew\s+Function\s*\()/iu, label: 'Динамічне виконання коду або запуск довільних дочірніх процесів.' },
  { pattern: /(?:\.env\b|id_rsa|id_ed25519|private_key|credentials)/iu, label: 'Згадка секретних файлів або ключів доступу у скрипті.' },
];

export function scanScriptSecurity(path: string, content: string): string[] {
  const flags: string[] = [];
  for (const rule of dangerousScriptPatterns) {
    if (rule.pattern.test(content)) {
      flags.push(`${path}: ${rule.label}`);
    }
  }
  return flags;
}

export function validateSkill(
  parsed: ParsedSkillDocument,
  directorySlug?: string,
  resources: SkillResource[] = [],
  scriptContents: Record<string, string> = {},
): SkillCompatibilityReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const requiredTools = new Set<string>(parsed.frontmatter.allowedTools);
  const unsupportedTools = new Set<string>();
  const agentQuirks: string[] = [];
  const securityFlags: string[] = [];

  if (!parsed.hasFrontmatter) {
    errors.push('Відсутній YAML frontmatter у SKILL.md (блок --- ... ---).');
  }

  const name = parsed.frontmatter.name.trim();
  if (!name) {
    errors.push('У frontmatter відсутнє обов’язкове поле name.');
  } else {
    if (name.length > 64) errors.push('Поле name перевищує ліміт 64 символи за специфікацією Agent Skills.');
    if (!slugPattern.test(name)) {
      errors.push('Поле name має містити лише малі латинські літери, цифри та одинарні дефіси (^[a-z0-9]+(?:-[a-z0-9]+)*$).');
    }
    if (directorySlug && directorySlug !== name) {
      warnings.push(`Назва у frontmatter («${name}») відрізняється від імені директорії («${directorySlug}»).`);
    }
  }

  const description = parsed.frontmatter.description.trim();
  if (!description) {
    errors.push('У frontmatter відсутнє обов’язкове поле description.');
  } else if (description.length > 1024) {
    errors.push('Поле description перевищує ліміт 1024 символи за специфікацією Agent Skills.');
  }

  if (parsed.frontmatter.compatibility && parsed.frontmatter.compatibility.length > 500) {
    warnings.push('Поле compatibility перевищує рекомендовані 500 символів.');
  }

  if (!parsed.body || parsed.body.trim().length < 40) {
    errors.push('Тіло інструкцій SKILL.md порожнє або занадто коротке (заглушки не допускаються).');
  }

  for (const tool of parsed.frontmatter.allowedTools) {
    if (!continuumSupportedTools.has(tool)) {
      unsupportedTools.add(tool);
      warnings.push(`allowed-tools містить інструмент «${tool}», який не входить до стандартних інструментів Continuum.`);
    }
  }

  const combinedText = [parsed.frontmatter.description, parsed.frontmatter.compatibility ?? '', parsed.body].join('\n');

  if (/\bplaywright\b/iu.test(combinedText)) requiredTools.add('playwright');
  if (/\bgit\b/iu.test(combinedText)) requiredTools.add('git');
  if (/\bnpm\b|\bnpx\b/iu.test(combinedText)) requiredTools.add('npm');
  if (/\bsass\b|\bscss\b/iu.test(combinedText)) requiredTools.add('scss');

  for (const hint of externalOnlyToolHints) {
    if (hint.pattern.test(combinedText)) {
      if (hint.tool !== 'codex-runtime') unsupportedTools.add(hint.tool);
      agentQuirks.push(hint.reason);
    }
  }

  for (const rule of promptInjectionPatterns) {
    if (rule.pattern.test(combinedText)) {
      securityFlags.push(rule.label);
    }
  }

  for (const resource of resources) {
    if (resource.kind === 'script') {
      const ext = resource.path.toLowerCase().split('.').at(-1) ?? '';
      if (!['js', 'mjs', 'cjs'].includes(ext)) {
        warnings.push(`Скрипт «${resource.path}» має формат .${ext}, який не виконується напряму через Terminal Service (підтримуються .js/.mjs/.cjs).`);
      }
      const code = scriptContents[resource.path];
      if (code) {
        securityFlags.push(...scanScriptSecurity(resource.path, code));
      }
    }
  }

  if (securityFlags.length > 0) {
    warnings.push('Виявлено потенційно небезпечні патерни безпеки — виконання скриптів заблоковано до явного аудиту.');
  }

  const compatible = errors.length === 0;
  let status: SkillCompatibilityReport['status'] = 'compatible';
  if (errors.length > 0) status = 'incompatible';
  else if (unsupportedTools.size > 0 || agentQuirks.length > 0 || securityFlags.length > 0 || warnings.length > 0) {
    status = 'partial';
  }

  return {
    compatible,
    status,
    warnings,
    errors,
    requiredTools: [...requiredTools],
    unsupportedTools: [...unsupportedTools],
    agentQuirks: [...new Set(agentQuirks)],
    securityFlags: [...new Set(securityFlags)],
  };
}

export function extractFrontmatterQuickInfo(frontmatter: SkillFrontmatter): {
  category: string;
  tags: string[];
} {
  const category = frontmatter.metadata.category || frontmatter.metadata.domain || 'Загальні';
  const rawTags = frontmatter.metadata.tags ?? '';
  const tags = rawTags
    ? rawTags.split(',').map(item => item.trim().toLowerCase()).filter(Boolean)
    : [];
  return { category, tags };
}
