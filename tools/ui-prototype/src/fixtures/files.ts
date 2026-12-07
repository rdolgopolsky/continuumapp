import type { DiffItem, VfsNode } from '../state/types';

export function createStandardVfs(options?: {
  large?: boolean;
  liveActivity?: boolean;
}): VfsNode[] {
  const mainContent = `import { GameLoop } from './engine/loop';
import { PlayerController } from './player';

export function bootstrapGame(canvas: HTMLCanvasElement): GameLoop {
  const player = new PlayerController({ speed: 240, jumpForce: 520 });
  const loop = new GameLoop(canvas, player);
  loop.start();
  return loop;
}
`;

  const playerContent = `export interface PlayerConfig {
  speed: number;
  jumpForce: number;
}

export class PlayerController {
  public x = 120;
  public y = 320;
  private readonly config: PlayerConfig;

  constructor(config: PlayerConfig) {
    this.config = config;
  }

  public update(deltaSec: number, moveAxis: number): void {
    this.x += moveAxis * this.config.speed * deltaSec;
  }

  public jump(): void {
    this.y -= this.config.jumpForce * 0.12;
  }
}
`;

  const loopContent = `import type { PlayerController } from '../player';

export class GameLoop {
  private rafId = 0;
  private lastTime = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly player: PlayerController,
  ) {}

  public start(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.player.update(dt, 0);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    cancelAnimationFrame(this.rafId);
  }
}
`;

  const gameContent = `export interface ScoreState {
  points: number;
  combo: number;
  level: number;
}

export function applyHit(state: ScoreState, basePoints: number): ScoreState {
  const nextCombo = state.combo + 1;
  return {
    points: state.points + basePoints * Math.min(nextCombo, 5),
    combo: nextCombo,
    level: state.level,
  };
}
`;

  const pkgContent = `{
  "name": "continuum-arcade",
  "version": "1.2.0",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "test": "vitest run"
  }
}
`;

  const readmeContent = `# Continuum Arcade

Демонстраційний проєкт для перевірки UI 2.0 File Explorer, Code Editor та Diff Viewer.
Усі файли існують виключно у віртуальному сховищі пам'яті прототипу.
`;

  const licenseContent = `MIT License (Read-only демонстраційний файл)

Дозвіл на редагування цього файла заблоковано політикою демонстрації.
`;

  const nodes: VfsNode[] = [
    {
      id: 'folder-src',
      path: 'src',
      name: 'src',
      kind: 'folder',
      children: [
        {
          id: 'folder-src-engine',
          path: 'src/engine',
          name: 'engine',
          kind: 'folder',
          children: [
            {
              id: 'file-loop',
              path: 'src/engine/loop.ts',
              name: 'loop.ts',
              kind: 'file',
              content: loopContent,
              savedContent: loopContent,
              gitStatus: 'M',
            },
            {
              id: 'file-physics',
              path: 'src/engine/physics.ts',
              name: 'physics.ts',
              kind: 'file',
              content: 'export const GRAVITY = 980;\nexport const MAX_FALL_SPEED = 720;\n',
              savedContent: 'export const GRAVITY = 980;\nexport const MAX_FALL_SPEED = 720;\n',
            },
          ],
        },
        {
          id: 'folder-src-ui',
          path: 'src/ui',
          name: 'ui',
          kind: 'folder',
          children: [
            {
              id: 'file-hud',
              path: 'src/ui/hud.tsx',
              name: 'hud.tsx',
              kind: 'file',
              content: 'export function HudOverlay({ score }: { score: number }) {\n  return <div>Рахунок: {score}</div>;\n}\n',
              savedContent: 'export function HudOverlay({ score }: { score: number }) {\n  return <div>Рахунок: {score}</div>;\n}\n',
              gitStatus: 'A',
            },
          ],
        },
        {
          id: 'file-main',
          path: 'src/main.ts',
          name: 'main.ts',
          kind: 'file',
          content: mainContent,
          savedContent: mainContent,
          gitStatus: 'M',
          agentActivity: options?.liveActivity
            ? { kind: 'reading', label: 'Читає', active: true }
            : undefined,
        },
        {
          id: 'file-player',
          path: 'src/player.ts',
          name: 'player.ts',
          kind: 'file',
          content: playerContent,
          savedContent: playerContent,
          gitStatus: 'M',
          agentActivity: options?.liveActivity
            ? { kind: 'editing', label: 'Редагує', active: true }
            : undefined,
        },
        {
          id: 'file-game',
          path: 'src/game.ts',
          name: 'game.ts',
          kind: 'file',
          content: gameContent,
          savedContent: gameContent,
          gitStatus: 'U',
          agentActivity: options?.liveActivity
            ? { kind: 'creating', label: 'Створює', active: true }
            : undefined,
        },
      ],
    },
    {
      id: 'folder-tests',
      path: 'tests',
      name: 'tests',
      kind: 'folder',
      children: [
        {
          id: 'file-player-test',
          path: 'tests/player.test.ts',
          name: 'player.test.ts',
          kind: 'file',
          content: "import { expect, test } from 'vitest';\n\ntest('рух гравця змінює координату x', () => {\n  expect(120 + 240 * 0.5).toBe(240);\n});\n",
          savedContent: "import { expect, test } from 'vitest';\n\ntest('рух гравця змінює координату x', () => {\n  expect(120 + 240 * 0.5).toBe(240);\n});\n",
        },
      ],
    },
    {
      id: 'folder-assets',
      path: 'assets',
      name: 'assets',
      kind: 'folder',
      children: [],
    },
    {
      id: 'file-package',
      path: 'package.json',
      name: 'package.json',
      kind: 'file',
      content: pkgContent,
      savedContent: pkgContent,
      agentActivity: options?.liveActivity
        ? { kind: 'checking', label: 'Перевіряє', active: false }
        : undefined,
    },
    {
      id: 'file-readme',
      path: 'README.md',
      name: 'README.md',
      kind: 'file',
      content: readmeContent,
      savedContent: readmeContent,
    },
    {
      id: 'file-license',
      path: 'LICENSE',
      name: 'LICENSE',
      kind: 'file',
      content: licenseContent,
      savedContent: licenseContent,
      readOnly: true,
    },
  ];

  if (options?.large) {
    const modulesFolder: VfsNode = {
      id: 'folder-modules',
      path: 'src/modules',
      name: 'modules',
      kind: 'folder',
      children: Array.from({ length: 28 }, (_, index) => {
        const num = String(index + 1).padStart(2, '0');
        const name = `module-${num}-extremely-long-component-filename-for-ellipsis.ts`;
        const path = `src/modules/${name}`;
        const content = `export const moduleId_${num} = '${name}';\n`;
        return {
          id: `file-large-${num}`,
          path,
          name,
          kind: 'file' as const,
          content,
          savedContent: content,
          gitStatus: index % 7 === 0 ? 'M' : index % 11 === 0 ? 'A' : undefined,
        };
      }),
    };
    const srcFolder = nodes.find(node => node.path === 'src');
    srcFolder?.children?.push(modulesFolder);
  }

  return nodes;
}

export function createInitialDiffs(): DiffItem[] {
  return [
    {
      id: 'diff-task-player',
      source: 'task',
      path: 'src/player.ts',
      status: 'M',
      added: 6,
      removed: 2,
      before: `export class PlayerController {
  public x = 120;
  public y = 320;
  private speed = 180;

  public update(deltaSec: number, moveAxis: number): void {
    this.x += moveAxis * this.speed * deltaSec;
  }
}`,
      after: `export interface PlayerConfig {
  speed: number;
  jumpForce: number;
}

export class PlayerController {
  public x = 120;
  public y = 320;
  private readonly config: PlayerConfig;

  constructor(config: PlayerConfig) {
    this.config = config;
  }

  public update(deltaSec: number, moveAxis: number): void {
    this.x += moveAxis * this.config.speed * deltaSec;
  }
}`,
    },
    {
      id: 'diff-task-game',
      source: 'task',
      path: 'src/game.ts',
      status: 'A',
      added: 14,
      removed: 0,
      before: '',
      after: `export interface ScoreState {
  points: number;
  combo: number;
  level: number;
}

export function applyHit(state: ScoreState, basePoints: number): ScoreState {
  const nextCombo = state.combo + 1;
  return {
    points: state.points + basePoints * Math.min(nextCombo, 5),
    combo: nextCombo,
    level: state.level,
  };
}`,
    },
    {
      id: 'diff-git-loop',
      source: 'git',
      path: 'src/engine/loop.ts',
      status: 'M',
      added: 4,
      removed: 3,
      before: `  public start(): void {
    const tick = () => {
      this.player.update(0.016, 0);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }`,
      after: `  public start(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.player.update(dt, 0);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }`,
    },
    {
      id: 'diff-git-hud',
      source: 'git',
      path: 'src/ui/hud.tsx',
      status: 'A',
      added: 3,
      removed: 0,
      before: '',
      after: `export function HudOverlay({ score }: { score: number }) {
  return <div>Рахунок: {score}</div>;
}`,
    },
  ];
}

export function findVfsNode(nodes: VfsNode[], targetPath: string): VfsNode | undefined {
  for (const node of nodes) {
    if (node.path === targetPath) return node;
    if (node.children) {
      const found = findVfsNode(node.children, targetPath);
      if (found) return found;
    }
  }
  return undefined;
}

export function flattenVfsFiles(nodes: VfsNode[]): VfsNode[] {
  const list: VfsNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'file') {
      list.push(node);
    } else if (node.children) {
      list.push(...flattenVfsFiles(node.children));
    }
  }
  return list;
}

export function collectAllFolderPaths(nodes: VfsNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.kind === 'folder') {
      paths.push(node.path);
      if (node.children) {
        paths.push(...collectAllFolderPaths(node.children));
      }
    }
  }
  return paths;
}

export function updateVfsFileContent(
  nodes: VfsNode[],
  path: string,
  updater: (node: VfsNode) => VfsNode,
): VfsNode[] {
  return nodes.map(node => {
    if (node.path === path) return updater(node);
    if (node.children) {
      return { ...node, children: updateVfsFileContent(node.children, path, updater) };
    }
    return node;
  });
}

export function insertVfsNode(
  nodes: VfsNode[],
  parentFolderPath: string | null,
  newNode: VfsNode,
): VfsNode[] {
  const sortNodes = (list: VfsNode[]): VfsNode[] =>
    [...list].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, 'uk');
    });

  if (!parentFolderPath) {
    return sortNodes([...nodes, newNode]);
  }
  return nodes.map(node => {
    if (node.kind === 'folder' && node.path === parentFolderPath) {
      return {
        ...node,
        children: sortNodes([...(node.children ?? []), newNode]),
      };
    }
    if (node.children) {
      return { ...node, children: insertVfsNode(node.children, parentFolderPath, newNode) };
    }
    return node;
  });
}

function rebasePaths(node: VfsNode, oldPrefix: string, newPrefix: string): VfsNode {
  const nextPath = node.path === oldPrefix ? newPrefix : newPrefix + node.path.slice(oldPrefix.length);
  const nextName = nextPath.split('/').at(-1) ?? node.name;
  return {
    ...node,
    path: nextPath,
    name: nextName,
    children: node.children?.map(child => rebasePaths(child, oldPrefix, newPrefix)),
  };
}

export function renameVfsNode(nodes: VfsNode[], targetPath: string, newName: string): VfsNode[] {
  const parent = targetPath.includes('/') ? targetPath.slice(0, targetPath.lastIndexOf('/')) : '';
  const nextPath = parent ? `${parent}/${newName}` : newName;
  return nodes.map(node => {
    if (node.path === targetPath) {
      return rebasePaths(node, targetPath, nextPath);
    }
    if (node.children) {
      return { ...node, children: renameVfsNode(node.children, targetPath, newName) };
    }
    return node;
  });
}

export function removeVfsNode(nodes: VfsNode[], targetPath: string): VfsNode[] {
  return nodes
    .filter(node => node.path !== targetPath)
    .map(node => (node.children ? { ...node, children: removeVfsNode(node.children, targetPath) } : node));
}
