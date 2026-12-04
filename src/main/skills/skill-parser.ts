import type { SkillFrontmatter } from '../../contracts';

export interface ParsedSkillDocument {
  frontmatter: SkillFrontmatter;
  body: string;
  hasFrontmatter: boolean;
  rawYaml: string;
}

function unquoteYaml(raw: string): string {
  const trimmed = raw.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    const inner = trimmed.slice(1, -1);
    if (trimmed.startsWith('"')) {
      return inner.replaceAll('\\n', '\n').replaceAll('\\"', '"').replaceAll('\\\\', '\\');
    }
    return inner.replaceAll("''", "'");
  }
  return trimmed;
}

function parseYamlMap(yamlText: string): Record<string, string | Record<string, string> | string[]> {
  const result: Record<string, string | Record<string, string> | string[]> = {};
  const lines = yamlText.replaceAll('\r\n', '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line || !line.trim() || line.trim().startsWith('#')) {
      i++;
      continue;
    }
    const keyMatch = /^([a-zA-Z0-9_-]+):(.*)$/u.exec(line);
    if (!keyMatch) {
      i++;
      continue;
    }
    const key = keyMatch[1].trim();
    const rest = keyMatch[2].trim();

    if (rest === '>' || rest === '>-' || rest === '|' || rest === '|-') {
      const folded = rest.startsWith('>');
      const blockLines: string[] = [];
      let baseIndent = -1;
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push('');
          i++;
          continue;
        }
        const indentMatch = /^(\s+)/u.exec(nextLine);
        if (!indentMatch) break;
        if (baseIndent < 0) baseIndent = indentMatch[1].length;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indentMatch[1].length)));
        i++;
      }
      const cleaned = folded
        ? blockLines.map(part => part.trim()).filter(Boolean).join(' ')
        : blockLines.join('\n').trimEnd();
      result[key] = cleaned;
      continue;
    }

    if (!rest) {
      const nestedMap: Record<string, string> = {};
      const nestedList: string[] = [];
      let mode: 'unknown' | 'map' | 'list' = 'unknown';
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          i++;
          continue;
        }
        const indentMatch = /^(\s+)(.*)$/u.exec(nextLine);
        if (!indentMatch) break;
        const inner = indentMatch[2].trim();
        if (inner.startsWith('#')) {
          i++;
          continue;
        }
        if (inner.startsWith('- ')) {
          mode = 'list';
          nestedList.push(unquoteYaml(inner.slice(2)));
          i++;
          continue;
        }
        const subMatch = /^([a-zA-Z0-9_-]+):\s*(.*)$/u.exec(inner);
        if (subMatch && mode !== 'list') {
          mode = 'map';
          nestedMap[subMatch[1].trim()] = unquoteYaml(subMatch[2]);
          i++;
          continue;
        }
        break;
      }
      result[key] = mode === 'list' ? nestedList : nestedMap;
      continue;
    }

    if (rest.startsWith('[') && rest.endsWith(']')) {
      const items = rest
        .slice(1, -1)
        .split(',')
        .map(item => unquoteYaml(item))
        .filter(Boolean);
      result[key] = items;
      i++;
      continue;
    }

    result[key] = unquoteYaml(rest);
    i++;
  }

  return result;
}

export function parseSkillDocument(markdown: string, fallbackSlug = ''): ParsedSkillDocument {
  const normalized = markdown.replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/u.exec(normalized);
  if (!match) {
    return {
      frontmatter: {
        name: fallbackSlug,
        description: '',
        metadata: {},
        allowedTools: [],
      },
      body: normalized.trim(),
      hasFrontmatter: false,
      rawYaml: '',
    };
  }

  const rawYaml = match[1];
  const body = match[2].trim();
  const parsed = parseYamlMap(rawYaml);

  const name = typeof parsed.name === 'string' ? parsed.name.trim() : fallbackSlug;
  const description = typeof parsed.description === 'string' ? parsed.description.trim() : '';
  const license = typeof parsed.license === 'string' && parsed.license.trim() ? parsed.license.trim() : undefined;
  const compatibility = typeof parsed.compatibility === 'string' && parsed.compatibility.trim() ? parsed.compatibility.trim() : undefined;

  const metadata: Record<string, string> = {};
  if (parsed.metadata && typeof parsed.metadata === 'object' && !Array.isArray(parsed.metadata)) {
    for (const [k, v] of Object.entries(parsed.metadata)) {
      if (typeof v === 'string' && v.trim()) metadata[k] = v.trim();
    }
  }

  let allowedTools: string[] = [];
  const rawTools = parsed['allowed-tools'] ?? parsed.allowedTools;
  if (Array.isArray(rawTools)) {
    allowedTools = rawTools.map(item => item.trim()).filter(Boolean);
  } else if (typeof rawTools === 'string' && rawTools.trim()) {
    allowedTools = rawTools.trim().split(/[\s,]+/u).filter(Boolean);
  }

  return {
    frontmatter: {
      name,
      description,
      license,
      compatibility,
      metadata,
      allowedTools,
    },
    body,
    hasFrontmatter: true,
    rawYaml,
  };
}

function escapeYamlScalar(value: string): string {
  if (/[:\n"'#>{}[\],&*?|<>=!%@`]/u.test(value) || value.startsWith(' ') || value.endsWith(' ')) {
    return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', ' ') + '"';
  }
  return value;
}

export function serializeSkillDocument(frontmatter: SkillFrontmatter, body: string): string {
  const lines: string[] = ['---'];
  lines.push('name: ' + escapeYamlScalar(frontmatter.name.trim()));
  lines.push('description: ' + escapeYamlScalar(frontmatter.description.trim()));
  if (frontmatter.license) lines.push('license: ' + escapeYamlScalar(frontmatter.license));
  if (frontmatter.compatibility) lines.push('compatibility: ' + escapeYamlScalar(frontmatter.compatibility));
  if (frontmatter.allowedTools.length) {
    lines.push('allowed-tools: ' + escapeYamlScalar(frontmatter.allowedTools.join(' ')));
  }
  const metaEntries = Object.entries(frontmatter.metadata).filter(([, v]) => v.trim());
  if (metaEntries.length) {
    lines.push('metadata:');
    for (const [k, v] of metaEntries) {
      lines.push('  ' + k + ': ' + escapeYamlScalar(v));
    }
  }
  lines.push('---', '');
  lines.push(body.replaceAll('\r\n', '\n').trim(), '');
  return lines.join('\n');
}

export function normalizeSkillSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 64);
}
