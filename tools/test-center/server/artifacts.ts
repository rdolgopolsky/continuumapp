import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const ARTIFACT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.zip': 'application/zip',
  '.webm': 'video/webm',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
};

export function resolveArtifactFile(
  dataDir: string,
  runId: string,
  relativePath: string
): { content: Buffer; contentType: string } | null {
  if (!/^[A-Za-z0-9_-]{4,120}$/u.test(runId)) return null;
  const decoded = decodeURIComponent(relativePath).replace(/\\/g, '/').replace(/^\/+/u, '');
  if (!decoded || decoded.includes('..')) return null;

  const baseDir = resolve(dataDir, 'runs', runId, 'artifacts');
  if (!existsSync(baseDir)) return null;
  const canonicalBase = realpathSync(baseDir);
  const candidate = resolve(canonicalBase, decoded);
  const rel = relative(canonicalBase, candidate);
  if (!rel || rel.startsWith('..') || rel.includes(':')) return null;
  if (!existsSync(candidate)) return null;

  const stat = lstatSync(candidate);
  if (stat.isSymbolicLink() || !stat.isFile()) return null;

  const canonicalFile = realpathSync(candidate);
  const relCanonical = relative(canonicalBase, canonicalFile);
  if (!relCanonical || relCanonical.startsWith('..')) return null;

  const ext = extname(canonicalFile).toLowerCase();
  const contentType = ARTIFACT_MIME[ext];
  if (!contentType) return null;

  return {
    content: readFileSync(canonicalFile),
    contentType,
  };
}

export function resolveSafeRunDir(dataDir: string, runId: string): string | null {
  if (!/^[A-Za-z0-9_-]{4,120}$/u.test(runId)) return null;
  const target = resolve(join(dataDir, 'runs', runId));
  const base = resolve(join(dataDir, 'runs'));
  const rel = relative(base, target);
  if (!rel || rel.startsWith('..') || rel.includes(':')) return null;
  if (!existsSync(target)) return null;
  return target;
}
