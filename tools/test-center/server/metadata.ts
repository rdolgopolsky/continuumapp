
import { z } from 'zod';

export const testTypes = ['static', 'unit', 'integration', 'desktop-e2e', 'web-e2e', 'benchmark'] as const;
export const dependencies = ['ollama', 'electron', 'chromium', 'embeddings', 'windows-session'] as const;
export const envFlags = ['CONTINUUM_LIVE_TESTS', 'CONTINUUM_EMBED_SERVER', 'CONTINUUM_WINDOWS_BROWSER_TESTS'] as const;
const distinctStrings = z.array(z.string().min(1)).refine((values) => new Set(values).size === values.length, 'Повторювані значення');
const positive = z.number().int().positive();

const metadata = z.strictObject({
  categories: distinctStrings.optional(),
  testType: z.enum(testTypes).optional(),
  dependencies: z.array(z.enum(dependencies)).refine((values) => new Set(values).size === values.length, 'Повторювані залежності').optional(),
  envFlags: z.array(z.enum(envFlags)).optional(),
  modelCapabilities: distinctStrings.optional(),
  minContext: positive.max(262144).optional(),
  model: z.string().min(1).optional(),
  timeoutMs: positive.max(3_600_000).optional(),
  requiredRegression: z.boolean().optional(),
  name: z.string().min(1).optional(),
});

export type TestMetadata = z.infer<typeof metadata>;
export const fileMetadataSchema = metadata.extend({ cases: z.record(z.string(), metadata).optional() });
export const metadataPath = 'tools/test-center/test-metadata.json';

export const recommendationPath = 'tools/test-center/recommended-tests.json';
export const recommendationSchema = z.strictObject({
  name: z.string().min(1).max(120),
  description: z.string().max(300),
  include: z.array(z.strictObject({
    file: z.string().min(1),
    scenario: z.string().min(1).optional(),
  })).min(1),
});
