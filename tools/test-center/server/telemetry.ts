import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { TestTelemetry } from '../shared/types';

export function emptyTelemetry(durationMs: number | null = null): TestTelemetry {
  return {
    durationMs,
    promptTokens: null,
    outputTokens: null,
    totalTokens: null,
    modelCalls: null,
    toolCalls: null,
    skillsUsed: [],
    contextSize: null,
    generationParams: null,
    retries: null,
    escalations: null,
    checkpoints: null,
    compactions: null,
    cpuUserMs: null,
    cpuSystemMs: null,
    ramMb: null,
    vramMb: null,
  };
}

export async function sampleOllamaVramMb(modelName: string): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch('http://127.0.0.1:11434/api/ps', {
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      models?: Array<{ name?: string; model?: string; size_vram?: number }>;
    };
    const match = (data.models ?? []).find(
      (item) => item.name === modelName || item.model === modelName
    );
    if (!match || typeof match.size_vram !== 'number' || match.size_vram <= 0) {
      return null;
    }
    return Math.round(match.size_vram / (1024 * 1024));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function parseTelemetryFromOutput(output: string, base: TestTelemetry): TestTelemetry {
  const next: TestTelemetry = { ...base, skillsUsed: [...base.skillsUsed] };
  const lines = output.split(/\r?\n/u);
  for (const line of lines) {
    const markerIndex = line.indexOf('BLOCK_PUZZLE_RESULT');
    const customIndex = line.indexOf('CONTINUUM_TELEMETRY');
    const pos = markerIndex >= 0 ? markerIndex : customIndex;
    if (pos < 0) continue;
    const jsonStart = line.indexOf('{', pos);
    if (jsonStart < 0) continue;
    try {
      const parsed = JSON.parse(line.slice(jsonStart)) as Record<string, unknown>;
      if (typeof parsed.tokens === 'number') next.totalTokens = parsed.tokens;
      if (typeof parsed.totalTokens === 'number') next.totalTokens = parsed.totalTokens;
      if (typeof parsed.promptTokens === 'number') next.promptTokens = parsed.promptTokens;
      if (typeof parsed.outputTokens === 'number') next.outputTokens = parsed.outputTokens;
      if (typeof parsed.modelCalls === 'number') next.modelCalls = parsed.modelCalls;
      if (typeof parsed.tools === 'number') next.toolCalls = parsed.tools;
      if (typeof parsed.toolCalls === 'number') next.toolCalls = parsed.toolCalls;
      if (typeof parsed.checkpoints === 'number') next.checkpoints = parsed.checkpoints;
      if (typeof parsed.compactions === 'number') next.compactions = parsed.compactions;
      if (typeof parsed.retries === 'number') next.retries = parsed.retries;
      if (typeof parsed.escalations === 'number') next.escalations = parsed.escalations;
      if (typeof parsed.contextSize === 'number') next.contextSize = parsed.contextSize;
      if (Array.isArray(parsed.skillsUsed)) {
        next.skillsUsed = parsed.skillsUsed.filter((s): s is string => typeof s === 'string');
      }
    } catch {
    }
  }
  return next;
}

export function extractTelemetryFromSqlite(dataDir: string, base: TestTelemetry): TestTelemetry {
  const dbPath = join(dataDir, 'continuum.sqlite');
  if (!existsSync(dbPath)) return base;
  const next: TestTelemetry = { ...base, skillsUsed: [...base.skillsUsed] };
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db
      .prepare("SELECT data FROM records WHERE kind = 'plans'")
      .all() as Array<{ data: string }>;
    let promptTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let modelCalls = 0;
    let toolCalls = 0;
    let checkpoints = 0;
    let compactions = 0;
    let foundMetrics = false;
    const skills = new Set<string>(next.skillsUsed);

    for (const row of rows) {
      const plan = JSON.parse(row.data) as {
        metrics?: {
          promptTokens?: number;
          outputTokens?: number;
          totalTokens?: number;
          modelCalls?: number;
          toolCalls?: number;
          compactions?: number;
        };
        checkpoints?: unknown[];
        activatedSkills?: Array<{ slug?: string }>;
      };
      if (plan.metrics) {
        foundMetrics = true;
        promptTokens += plan.metrics.promptTokens ?? 0;
        outputTokens += plan.metrics.outputTokens ?? 0;
        totalTokens += plan.metrics.totalTokens ?? 0;
        modelCalls += plan.metrics.modelCalls ?? 0;
        toolCalls += plan.metrics.toolCalls ?? 0;
        compactions += plan.metrics.compactions ?? 0;
      }
      if (Array.isArray(plan.checkpoints)) {
        checkpoints += plan.checkpoints.length;
      }
      if (Array.isArray(plan.activatedSkills)) {
        for (const s of plan.activatedSkills) {
          if (typeof s.slug === 'string') skills.add(s.slug);
        }
      }
    }

    if (foundMetrics) {
      next.promptTokens = next.promptTokens ?? promptTokens;
      next.outputTokens = next.outputTokens ?? outputTokens;
      next.totalTokens = next.totalTokens ?? totalTokens;
      next.modelCalls = next.modelCalls ?? modelCalls;
      next.toolCalls = next.toolCalls ?? toolCalls;
      next.checkpoints = next.checkpoints ?? checkpoints;
      next.compactions = next.compactions ?? compactions;
      next.skillsUsed = Array.from(skills);
    }
    return next;
  } catch {
    return base;
  } finally {
    db?.close();
  }
}
