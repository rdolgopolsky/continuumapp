import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

function walkFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFiles(full));
    } else if (entry.isFile()) {
      result.push(full);
    }
  }
  return result;
}

test('Перевіряє спільний шар shared/ui/, паритет темної й світлої тем та відсутність витоків демо у production', () => {
  const root = process.cwd();
  const sharedDir = resolve(root, 'shared/ui');
  const sharedFiles = walkFiles(sharedDir);
  expect(sharedFiles.length).toBeGreaterThanOrEqual(20);

  for (const file of sharedFiles) {
    const text = readFileSync(file, 'utf8');
    expect(text).not.toMatch(/from\s+['"](?:\.\.\/)+src\//u);
    expect(text).not.toMatch(/from\s+['"](?:\.\.\/)+tools\//u);
    expect(text).not.toMatch(/DemoScenario|scenarios\/presets|fixtures\//u);
    expect(text).not.toMatch(/type=["']range["']/u);
    expect(text).not.toMatch(/:\s*any\b|\bas\s+any\b/u);
    if (file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.scss')) {
      expect(text).not.toMatch(/^\s*\/\//mu);
      expect(text).not.toMatch(/\/\*[\s\S]*?\*\//u);
    }
  }

  const tokensScss = readFileSync(resolve(sharedDir, 'styles/tokens.scss'), 'utf8');
  const darkBlock = tokensScss.split('.c2-shell[data-theme="light"]')[0] ?? '';
  const lightBlock = tokensScss.split('.c2-shell[data-theme="light"]')[1] ?? '';
  const darkColorVars = darkBlock.match(/--c2-(?:bg|text|border|focus|accent|success|warning|danger|info|diff|shadow|backdrop)[\w-]*/gu) ?? [];
  for (const token of darkColorVars) {
    expect(lightBlock).toContain(token);
  }

  const uiDir = resolve(root, 'src/ui');
  const uiFiles = walkFiles(uiDir);
  for (const file of uiFiles) {
    const text = readFileSync(file, 'utf8');
    expect(text).not.toMatch(/tools\/ui-prototype/u);
    expect(text).not.toMatch(/continuum-ui2-prototype:v1/u);
    expect(text).not.toMatch(/type=["']range["']/u);
  }
});

test('Гарантує відсутність range-повзунків, any, коментарів та збереження безпеки Electron в інтегрованому UI 2.0', () => {
  const root = process.cwd();
  const checkedUiFiles = [
    'src/ui/App.tsx',
    'src/ui/ChatLifecycle.tsx',
    'src/ui/Conversation.tsx',
    'src/ui/ActivityBlock.tsx',
    'src/ui/PlanBlock.tsx',
    'src/ui/OverlayMenu.tsx',
    'src/ui/WorkspaceInspector.tsx',
    'src/ui/WorkspaceFiles.tsx',
    'src/ui/TerminalPanel.tsx',
    'src/ui/BrowserView.tsx',
    'src/ui/components/StatusBar.tsx',
    'src/ui/styles/index.scss',
    'src/ui/styles/legacy.scss',
  ];

  for (const rel of checkedUiFiles) {
    const text = readFileSync(resolve(root, rel), 'utf8');
    expect(text).not.toMatch(/type=["']range["']/u);
    expect(text).not.toMatch(/:\s*any\b|\bas\s+any\b/u);
    expect(text).not.toMatch(/^\s*\/\//mu);
    expect(text).not.toMatch(/\/\*[\s\S]*?\*\//u);
  }

  const legacyScss = readFileSync(resolve(root, 'src/ui/styles/legacy.scss'), 'utf8');
  expect(legacyScss).not.toMatch(/!important/u);

  const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');
  expect(indexHtml).toContain('Content-Security-Policy');
  expect(indexHtml).not.toMatch(/<!--[\s\S]*?-->/u);
});
