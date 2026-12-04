import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BenchmarkScenario } from '../shared/types';

function benchmarksDir(rootDir: string): string {
  return resolve(rootDir, 'tools/test-center/benchmarks');
}

function validateId(id: string): string {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/u.test(id)) {
    throw new Error('Неприпустимий ідентифікатор бенчмарку.');
  }
  return id;
}

export function listBenchmarks(rootDir: string): BenchmarkScenario[] {
  const dir = benchmarksDir(rootDir);
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b));
  const list: BenchmarkScenario[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(readFileSync(join(dir, file), 'utf8')) as BenchmarkScenario;
      list.push(parsed);
    } catch {
    }
  }
  return list;
}

export function getBenchmark(rootDir: string, id: string): BenchmarkScenario | null {
  const safeId = validateId(id);
  const filePath = join(benchmarksDir(rootDir), `${safeId}.json`);
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8')) as BenchmarkScenario;
}

export function saveBenchmark(
  rootDir: string,
  input: Omit<BenchmarkScenario, 'updatedAt'>
): BenchmarkScenario {
  const safeId = validateId(input.id);
  const dir = benchmarksDir(rootDir);
  mkdirSync(dir, { recursive: true });
  const record: BenchmarkScenario = {
    ...input,
    id: safeId,
    updatedAt: Date.now(),
  };
  writeFileSync(join(dir, `${safeId}.json`), JSON.stringify(record, null, 2) + '\n', 'utf8');
  return record;
}

export function deleteBenchmark(rootDir: string, id: string): boolean {
  const safeId = validateId(id);
  const filePath = join(benchmarksDir(rootDir), `${safeId}.json`);
  if (!existsSync(filePath)) return false;
  rmSync(filePath);
  return true;
}
