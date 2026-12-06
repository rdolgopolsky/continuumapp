
import { readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseAst } from 'rolldown/parseAst';
import type { TestKind } from '../shared/types';

type AstNode = { type: string; start: number; [key: string]: unknown };
type Bindings = ReadonlyMap<string, string>;
export type SourceKind = Extract<TestKind, 'vitest' | 'playwright'>;

export interface Declaration {
  title: string;
  fullName: string;
  namePath?: string[];
  line: number;
  envFlags: string[];
  group: boolean;
  timeoutMs?: number;
}

const filePattern = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const excludedDirs = new Set(['node_modules', 'dist', 'release', 'coverage', 'playwright-report', 'test-results', 'continuum-local', 'continuum-test-data']);
const excludedPaths = new Set(['tools/test-center/fixtures']);

export function repositoryTestFiles(rootDir: string): string[] {
  const files: string[] = [];
  function walk(directory: string): void {
    for (const entry of readdirSync(join(rootDir, directory), { withFileTypes: true })) {
      const path = directory ? directory + '/' + entry.name : entry.name;
      if (entry.isDirectory() && !entry.name.startsWith('.') && !excludedDirs.has(entry.name) && !excludedPaths.has(path)) {
        walk(path);
      } else if (entry.isFile() && filePattern.test(entry.name) && !entry.name.endsWith('.d.test.ts')) {
        files.push(path);
      }
    }
  }
  walk('');
  return files.sort();
}

function node(value: unknown): AstNode | undefined {
  if (value && typeof value === 'object' && 'type' in value && typeof value.type === 'string') {
    return value as AstNode;
  }
}

function nodes(value: unknown): AstNode[] {
  return Array.isArray(value) ? value.flatMap((part: unknown) => node(part) ?? []) : [];
}

function stringValue(value: unknown, bindings: Bindings): string | undefined {
  const part = node(value);
  if (!part) return;
  if (part.type === 'Literal' && typeof part.value === 'string') return part.value;
  if (part.type === 'Identifier' && typeof part.name === 'string') return bindings.get(part.name);
  if (part.type === 'BinaryExpression' && part.operator === '+') {
    const left = stringValue(part.left, bindings);
    const right = stringValue(part.right, bindings);
    if (left !== undefined && right !== undefined) return left + right;
  }
  if (part.type === 'TemplateLiteral') {
    const expressions = nodes(part.expressions).map((expression) => stringValue(expression, bindings));
    const quasis = nodes(part.quasis);
    if (expressions.every((expression) => expression !== undefined)) {
      return quasis.map((quasi, index) => {
        const value = quasi.value as { cooked?: string };
        return (value.cooked ?? '') + (expressions[index] ?? '');
      }).join('');
    }
  }
}

function callable(value: unknown): { root: string; methods: string[] } | undefined {
  const target = node(value);
  if (target?.type === 'Identifier' && typeof target.name === 'string') return { root: target.name, methods: [] };
  if (target?.type === 'MemberExpression' && !target.computed) {
    const owner = callable(target.object);
    const method = node(target.property)?.name;
    if (owner && typeof method === 'string') return { root: owner.root, methods: [...owner.methods, method] };
  }
  if (target?.type === 'CallExpression') return callable(target.callee);
}

function flags(source: string): string[] {
  return [...new Set(source.match(/\bCONTINUUM_(?:LIVE_TESTS|WINDOWS_BROWSER_TESTS|EMBED_SERVER)\b/gu) ?? [])];
}

const caseMethods = new Set(['skip', 'only', 'todo', 'fails', 'fail', 'fixme', 'concurrent', 'sequential', 'runIf', 'skipIf', 'each', 'for', 'skipIfDev']);

export function discoverDeclarations(source: string, path: string, kind: SourceKind): Declaration[] {
  const ext = extname(path);
  const lang = ext === '.tsx' ? 'tsx' : ext === '.jsx' ? 'jsx' : /ts$/u.test(ext) ? 'ts' : 'js';
  const program = parseAst(source, { lang }, path);
  const framework = kind === 'vitest' ? 'vitest' : '@playwright/test';
  const aliases = new Map<string, string>([['test', 'test'], ['it', 'it'], ['describe', 'describe'], ['suite', 'describe']]);
  for (const statement of nodes(program.body)) {
    if (statement.type !== 'ImportDeclaration' || (kind === 'vitest' && node(statement.source)?.value !== framework)) continue;
    for (const specifier of nodes(statement.specifiers)) {
      const imported = node(specifier.imported)?.name;
      const local = node(specifier.local)?.name;
      if (typeof imported === 'string' && typeof local === 'string' && aliases.has(imported)) aliases.set(local, aliases.get(imported)!);
    }
  }

  const declarations: Declaration[] = [];
  function visit(part: AstNode, suites: string[], bindings: Map<string, string>, inheritedFlags: string[]): void {
    if (part.type === 'ImportDeclaration') return;
    if (part.type === 'VariableDeclaration') {
      for (const declaration of nodes(part.declarations)) {
        const name = node(declaration.id)?.name;
        if (typeof name !== 'string') continue;
        const value = stringValue(declaration.init, bindings);
        if (part.kind === 'const' && value !== undefined) bindings.set(name, value);
        const callee = callable(declaration.init);
        if (callee?.methods.at(-1) === 'extend' && aliases.get(callee.root) === 'test') aliases.set(name, 'test');
        const initializer = node(declaration.init);
        if (initializer?.type === 'ConditionalExpression') {
          const left = callable(initializer.consequent);
          const right = callable(initializer.alternate);
          const alias = left && right?.root === left.root && aliases.get(left.root);
          if (alias) aliases.set(name, alias);
        }
      }
    }

    if (part.type === 'ForOfStatement') {
      const variable = nodes(node(part.left)?.declarations)[0];
      const name = node(variable?.id)?.name;
      let array = node(part.right);
      while (array && ['TSAsExpression', 'TSSatisfiesExpression'].includes(array.type)) array = node(array.expression);
      const body = node(part.body);
      if (typeof name === 'string' && array?.type === 'ArrayExpression' && body) {
        const values = nodes(array.elements).map((element) => stringValue(element, bindings));
        if (values.every((value) => value !== undefined)) {
          for (const value of values) visit(body, suites, new Map([...bindings, [name, value]]), inheritedFlags);
          return;
        }
      }
    }

    if (part.type === 'CallExpression') {
      const callee = callable(part.callee);
      const root = callee && aliases.get(callee.root);
      if (callee && root) {
        const { methods } = callee;
        const suite = root === 'describe' || methods[0] === 'describe';
        const modifiers = methods[0] === 'describe' ? methods.slice(1) : methods;
        const args = nodes(part.arguments);
        const callback = args.find((arg) => arg.type === 'ArrowFunctionExpression' || arg.type === 'FunctionExpression');
        if (!modifiers.every((modifier) => caseMethods.has(modifier) || (suite && modifier === 'serial'))) return;
        if (!callback && !modifiers.includes('todo')) return;
        const title = stringValue(args[0], bindings);
        const calleeNode = node(part.callee)!;
        const body = node(callback?.body);
        const settings = nodes(body?.body).flatMap((statement) => {
          const expression = node(statement.expression);
          const target = callable(expression?.callee);
          return target && aliases.has(target.root) ? [{ method: target.methods.join('.'), expression: expression! }] : [];
        });
        const guards = settings.filter(({ method }) => method === 'skip' || method === 'fixme');
        const envFlags = [...new Set([...inheritedFlags, ...flags(source.slice(calleeNode.start, Number(calleeNode.end))),
          ...guards.flatMap(({ expression }) => flags(source.slice(expression.start, Number(expression.end))))])];
        const group = title === undefined || modifiers.includes('each') || modifiers.includes('for') || (suite && modifiers.includes('serial'));
        if (suite && !group) {
          if (body) visit(body, [...suites, title], new Map(bindings), envFlags);
          return;
        }
        const line = source.slice(0, part.start).split('\n').length;
        const displayTitle = title || (suite ? 'Динамічна група' : 'Динамічний сценарій');
        const options = args.find((arg) => arg.type === 'ObjectExpression');
        const timeout = nodes(options?.properties).find((property) => node(property.key)?.name === 'timeout');
        const setTimeout = settings.find(({ method }) => method === 'setTimeout');
        const timeoutValue = nodes(setTimeout?.expression.arguments)[0]?.value ?? node(timeout?.value)?.value ?? args.find((arg) => arg.type === 'Literal' && typeof arg.value === 'number')?.value;
        const timeoutMs = typeof timeoutValue === 'number' && timeoutValue > 0 ? timeoutValue : undefined;
        const namePath = [...suites, displayTitle];
        declarations.push({ title: displayTitle, fullName: namePath.join(' '), namePath, line, group, envFlags, timeoutMs });
        return;
      }
    }

    for (const value of Object.values(part)) {
      const child = node(value);
      if (child) visit(child, suites, bindings, inheritedFlags);
      for (const entry of nodes(value)) visit(entry, suites, bindings, inheritedFlags);
    }
  }

  visit(program as unknown as AstNode, [], new Map(), []);
  return declarations;
}
