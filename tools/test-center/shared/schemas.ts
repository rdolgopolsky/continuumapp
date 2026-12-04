import { z } from 'zod';

export const settingsSchema = z.object({
  selectedModel: z.string().trim().min(1).max(120),
  enableLiveTests: z.boolean(),
  enableEmbedServer: z.boolean(),
  enableWindowsBrowserTests: z.boolean(),
  serializeOllamaLive: z.boolean(),
  defaultTimeoutMs: z.number().int().min(1000).max(3_600_000),
  repeatCount: z.number().int().min(1).max(20),
  theme: z.enum(['dark', 'light']),
});

export const startRunSchema = z.object({
  itemIds: z.array(z.string().trim().min(1).max(400)).min(1).max(500),
  profileId: z.string().trim().min(1).max(120).nullable().optional(),
  profileName: z.string().trim().min(1).max(120).optional(),
  repeatCount: z.number().int().min(1).max(20).optional(),
  settingsOverride: settingsSchema.partial().optional(),
});

export const cancelRunSchema = z.object({
  runId: z.string().trim().min(1).max(120),
});

export const retryFailedSchema = z.object({
  runId: z.string().trim().min(1).max(120),
  repeatCount: z.number().int().min(1).max(20).optional(),
});

export const getRunSchema = z.object({
  runId: z.string().trim().min(1).max(120),
});

export const listRunsSchema = z.object({
  limit: z.number().int().min(1).max(200).optional(),
});

export const saveProfileSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9-_]{1,60}$/u).optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(''),
  itemIds: z.array(z.string().trim().min(1).max(400)).min(1).max(500),
});

export const deleteProfileSchema = z.object({
  id: z.string().trim().min(1).max(80),
});

export const compareRunsSchema = z.object({
  baseRunId: z.string().trim().min(1).max(120),
  targetRunId: z.string().trim().min(1).max(120),
});

export const reportQuerySchema = z.object({
  runId: z.string().trim().min(1).max(120),
});

export const openDirSchema = z.object({
  runId: z.string().trim().min(1).max(120),
});

export const benchmarkCheckSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  type: z.enum([
    'files-exist',
    'node-test',
    'vite-build',
    'playwright-dom',
    'playwright-responsive',
    'playwright-drag-score',
    'playwright-no-errors',
  ]),
  config: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.array(z.number())])
  ),
});

export const saveBenchmarkSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,60}$/u),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(''),
  prompt: z.string().trim().min(1).max(12_000),
  starterFiles: z.array(
    z.object({
      path: z.string().trim().min(1).max(200),
      content: z.string().max(100_000),
    })
  ).min(1).max(50),
  attachments: z.array(z.string().trim().min(1).max(200)).max(20),
  allowedTools: z.array(z.string().trim().min(1).max(80)).max(30),
  limits: z.object({
    maxTaskTokens: z.number().int().min(1024).max(2_097_152),
    maxTaskSeconds: z.number().int().min(10).max(86_400),
    maxIterations: z.number().int().min(1).max(500),
    maxToolCalls: z.number().int().min(1).max(2000),
    maxContext: z.number().int().min(1024).max(262_144),
    maxOutputPerCall: z.number().int().min(128).max(32_768),
    thinkingMode: z.enum(['auto', 'on', 'off']),
  }),
  model: z.string().trim().min(1).max(120),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(400)).min(1).max(30),
  checks: z.array(benchmarkCheckSchema).min(1).max(30),
  timeoutMs: z.number().int().min(10_000).max(3_600_000),
});

export const deleteBenchmarkSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,60}$/u),
});
