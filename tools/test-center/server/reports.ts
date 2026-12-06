import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { ReportPayload, RunComparison, RunItemRecord, RunRecord } from '../shared/types';

export function redactSecrets(input: string): string {
  return stripVTControlCharacters(input)
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/giu, '$1[REDACTED]')
    .replace(/(sk-[A-Za-z0-9]{16,})/gu, '[REDACTED_KEY]')
    .replace(/(ghp_[A-Za-z0-9]{16,})/gu, '[REDACTED_TOKEN]')
    .replace(/-----BEGIN [A-Z ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+ PRIVATE KEY-----/gu, '[REDACTED_PRIVATE_KEY]')
    .replace(/((?:API_KEY|SECRET|TOKEN|PASSWORD|PRIVATE_KEY)\s*[=:]\s*)[^\s\r\n"']+/giu, '$1[REDACTED]');
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} мс`;
  const seconds = (ms / 1000).toFixed(2);
  return `${seconds} с`;
}

function buildDiffSection(comparison: RunComparison | null): string[] {
  if (!comparison) {
    return ['Попередній завершений запуск для порівняння відсутній.'];
  }
  const lines: string[] = [];
  if (comparison.configMismatch) {
    lines.push('Увага щодо конфігурації:');
    for (const warning of comparison.configWarnings) {
      lines.push(`- ${warning}`);
    }
  }
  lines.push(`- Нові помилки: ${comparison.newFailures.length}`);
  for (const item of comparison.newFailures) {
    lines.push(`  - ${item.filePath} :: ${item.testName}`);
  }
  lines.push(`- Сценарії, що пройшли після зміни коду: ${comparison.fixedFailures.length}`);
  for (const item of comparison.fixedFailures) {
    lines.push(`  - ${item.filePath} :: ${item.testName}`);
  }
  lines.push(`- Стабільні помилки: ${comparison.persistentFailures.length}`);
  if (comparison.durationDeltaMs !== null) lines.push(`- Зміна тривалості: ${comparison.durationDeltaMs >= 0 ? '+' : ''}${comparison.durationDeltaMs} мс`);
  for (const item of comparison.transitions ?? []) {
    lines.push(`- ${item.transition} — ${item.filePath} :: ${item.testName}`);
  }
  if (comparison.tokenDelta !== null) {
    lines.push(`- Зміна токенів: ${comparison.tokenDelta >= 0 ? '+' : ''}${comparison.tokenDelta}`);
  }
  return lines;
}

function formatItemFailure(item: RunItemRecord): string[] {
  const lines: string[] = [];
  lines.push(`### ${item.filePath} — ${item.testName}`);
  lines.push(`- Статус: \`${item.status}\``);
  lines.push(`- Тривалість: ${item.durationMs !== null ? formatDuration(item.durationMs) : '—'}`);
  if (item.reason) {
    lines.push(`- Причина: ${redactSecrets(item.reason)}`);
  }
  if (item.error) {
    lines.push(`- Повідомлення: ${redactSecrets(item.error.message)}`);
    if (item.error.file) {
      const pos = item.error.line !== null ? `:${item.error.line}` : '';
      lines.push(`- Локація: \`${item.error.file}${pos}\``);
    }
    if (item.error.expected !== null || item.error.actual !== null) {
      lines.push(`- Очікувалось: \`${redactSecrets(item.error.expected ?? '—')}\``);
      lines.push(`- Отримано: \`${redactSecrets(item.error.actual ?? '—')}\``);
    }
    if (item.error.stack) {
      const clipped = redactSecrets(item.error.stack).split(/\r?\n/u).slice(0, 14).join('\n');
      lines.push('```text');
      lines.push(clipped);
      lines.push('```');
    }
  }
  if (item.artifacts.length > 0) {
    lines.push('- Артефакти:');
    for (const artifact of item.artifacts) {
      lines.push(`  - [${artifact.kind}] \`${artifact.relativePath}\``);
    }
  }
  if (item.dependencyNote) lines.push('- Стан залежності: ' + redactSecrets(item.dependencyNote));
  for (const evidence of item.diagnostics ?? []) {
    lines.push('', '```json', redactSecrets(JSON.stringify(evidence).slice(0, 2300).replace(/`/gu, '\\u0060')), '```');
  }
  lines.push('');
  return lines;
}

export function generateRunReports(
  run: RunRecord,
  previousComparison: RunComparison | null,
  reportsDir: string
): ReportPayload {
  const createdIso = new Date(run.createdAt).toISOString();
  const failedItems = run.items.filter(
    (item) => item.status === 'failed' || item.status === 'timeout'
  );
  const skippedOrBlocked = run.items.filter(
    (item) => item.status === 'skipped' || item.status === 'blocked' || item.status === 'cancelled'
  );

  const mdLines: string[] = [
    '# Continuum Test Center — Звіт про тестування',
    '',
    `- **Run ID:** \`${run.id}\``,
    `- **Дата й час:** ${createdIso}`,
    `- **Статус запуску:** \`${run.status}\``,
    `- **Збірка Test Center:** \`${run.environment.testCenterBuildId ?? 'невідомо'}\``,
    `- **Гілка Git / HEAD:** \`${run.environment.gitBranch ?? 'невідомо'}\` @ \`${run.environment.gitHead ?? 'невідомо'}\``,
    `- **Незакомічені зміни:** ${run.environment.gitDirty ? 'Так' : 'Ні'}`,
    `- **Ідентифікатор перевіреної версії коду:** \`${run.environment.codeFingerprint}\``,
    `- **Відбиток після запуску:** \`${run.environment.completedCodeFingerprint ?? 'недоступний'}\``,
    `- **Модель / Ollama:** \`${run.environment.selectedModel}\` / \`${run.environment.ollamaVersion ?? (run.environment.ollamaOnline ? 'online' : 'offline')}\``,
    ...(run.environment.selectedModelDigest ? [`- **Digest моделі:** \`${run.environment.selectedModelDigest}\``] : []),
    ...(run.environment.selectedModelInfo
      ? [`- **Параметри моделі:** family=\`${run.environment.selectedModelInfo.family ?? '—'}\`, size=\`${run.environment.selectedModelInfo.parameterSize ?? '—'}\`, quant=\`${run.environment.selectedModelInfo.quantization ?? '—'}\`, ctx=\`${run.environment.selectedModelInfo.contextLength ?? '—'}\`, capabilities=\`${run.environment.selectedModelInfo.capabilities.join(', ') || '—'}\``]
      : []),
    `- **Набір тестів / Профіль:** ${run.profileName}`,
    `- **Повторень сценарію:** ${run.repeatCount}`,
    `- **Тривалість:** ${formatDuration(run.summary.durationMs)}`,
    '',
    '## Загальні результати',
    '',
    `| Всього | Успішно | Невдалі | Пропущені | Заблоковані | Таймаут | Скасовані |`,
    `|---|---|---|---|---|---|---|`,
    `| ${run.summary.total} | ${run.summary.passed} | ${run.summary.failed} | ${run.summary.skipped} | ${run.summary.blocked} | ${run.summary.timeout} | ${run.summary.cancelled} |`,
    '',
  ];

  if (failedItems.length > 0) {
    mdLines.push('## Невдалі тести', '');
    for (const item of failedItems) {
      mdLines.push(...formatItemFailure(item));
    }
  } else {
    mdLines.push('## Невдалі тести', '', 'Невдалих тестів немає.', '');
  }

  if (skippedOrBlocked.length > 0) {
    mdLines.push('## Пропущені, заблоковані або скасовані тести', '');
    for (const item of skippedOrBlocked) {
      mdLines.push(
        `- \`${item.status}\` **${item.filePath} :: ${item.testName}** — ${redactSecrets(item.reason ?? 'Без додаткової причини')}`
      );
    }
    mdLines.push('');
  }

  mdLines.push('## Відмінності від попереднього прогону', '', ...buildDiffSection(previousComparison), '');
  mdLines.push('## Локальні артефакти та журнали', '');
  mdLines.push(`- Каталог результатів: \`${run.resultsDir}\``);
  mdLines.push(`- Повний журнал: \`${run.logPath}\``);

  const markdown = redactSecrets(mdLines.join('\n'));
  const jsonPayload = {
    runId: run.id,
    createdAt: createdIso,
    status: run.status,
    environment: run.environment,
    profileId: run.profileId,
    profileName: run.profileName,
    repeatCount: run.repeatCount,
    summary: run.summary,
    comparison: previousComparison,
    items: run.items.map((item) => ({
      id: item.id,
      registryItemId: item.registryItemId,
      categoryId: item.categoryId,
      filePath: item.filePath,
      testName: item.testName,
      kind: item.kind,
      dependencies: item.dependencies,
      requiredRegression: item.requiredRegression ?? false,
      repeatIndex: item.repeatIndex,
      status: item.status,
      reason: item.reason ? redactSecrets(item.reason) : null,
      exitCode: item.exitCode,
      durationMs: item.durationMs,
      error: item.error
        ? {
            ...item.error,
            message: redactSecrets(item.error.message),
            stack: item.error.stack ? redactSecrets(item.error.stack) : null,
            expected: item.error.expected ? redactSecrets(item.error.expected) : null,
            actual: item.error.actual ? redactSecrets(item.error.actual) : null,
          }
        : null,
      telemetry: item.telemetry,
      diagnostics: item.diagnostics,
      dependencyNote: item.dependencyNote ? redactSecrets(item.dependencyNote) : undefined,
      artifacts: item.artifacts,
      benchmarkChecks: item.benchmarkChecks,
    })),
    resultsDir: run.resultsDir,
    logPath: run.logPath,
  };

  const json = JSON.stringify(jsonPayload, null, 2) + '\n';
  const reportMdPath = join(reportsDir, 'TEST_REPORT.md');
  const reportJsonPath = join(reportsDir, 'TEST_REPORT.json');
  writeFileSync(reportMdPath, markdown, 'utf8');
  writeFileSync(reportJsonPath, json, 'utf8');

  return {
    runId: run.id,
    markdown,
    json,
    reportMdPath,
    reportJsonPath,
    resultsDir: run.resultsDir,
  };
}
