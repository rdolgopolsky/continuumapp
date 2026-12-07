import type { TerminalSession, VfsNode } from '../state/types';
import { findVfsNode } from './files';

export function createInitialTerminals(): TerminalSession[] {
  const scrollbackLines = Array.from({ length: 18 }, (_, i) =>
    `\x1b[90m[${String(i + 1).padStart(2, '0')}:14:0${i % 9}]\x1b[0m \x1b[32m✓\x1b[0m Перевірено модуль src/engine/module-${i + 1}.ts (демо-буфер історії)`,
  );

  return [
    {
      id: 'term-ps-1',
      title: 'PowerShell 1',
      cwd: 'D:\\Demo\\continuum-arcade',
      status: 'ready',
      lines: [
        '\x1b[36mPowerShell 7.4 (Симуляція UI 2.0 — без реального PTY)\x1b[0m',
        '\x1b[35mPS D:\\Demo\\continuum-arcade>\x1b[0m git status',
        'На гілці \x1b[32mfeature/ui-2-prototype\x1b[0m',
        'Змінені файли:',
        '  \x1b[33mmodified:   src/main.ts\x1b[0m',
        '  \x1b[33mmodified:   src/player.ts\x1b[0m',
        '  \x1b[32mnew file:   src/ui/hud.tsx\x1b[0m',
        '\x1b[35mPS D:\\Demo\\continuum-arcade>\x1b[0m npm test',
        '\x1b[32m PASS \x1b[0m tests/player.test.ts (1/1 тест пройдено, 14 ms) — Демонстраційний вивід із підтримкою Unicode ✓',
      ],
    },
    {
      id: 'term-ps-2',
      title: 'PowerShell 2',
      cwd: 'D:\\Demo\\continuum-arcade\\src',
      status: 'ready',
      lines: [
        '\x1b[36mPowerShell 7.4 (Незалежна демонстраційна сесія 2)\x1b[0m',
        ...scrollbackLines,
        '\x1b[35mPS D:\\Demo\\continuum-arcade\\src>\x1b[0m badcmd',
        "\x1b[31mbadcmd: Термін 'badcmd' не розпізнано у симульованому середовищі. Спробуйте: pwd, ls, cd, clear, npm run dev, git status.\x1b[0m",
        'Довгий рядок для перевірки перенесення та буфера: continuum-arcade/src/modules/module-01-extremely-long-component-filename-for-ellipsis.ts?mode=demo&isolated=true&noPty=1',
      ],
    },
    {
      id: 'term-dev',
      title: 'Dev Server',
      cwd: 'D:\\Demo\\continuum-arcade',
      status: 'running',
      lines: [
        '\x1b[35mPS D:\\Demo\\continuum-arcade>\x1b[0m npm run dev',
        '\x1b[36m  VITE v8.4.1\x1b[0m  \x1b[32mready in 218 ms\x1b[0m',
        '  \x1b[32m➜\x1b[0m  \x1b[1mLocal:\x1b[0m   \x1b[36mhttp://127.0.0.1:5173/\x1b[0m (демо-вивід)',
        '  \x1b[90m➜  Network: ізольовано (loopback)\x1b[0m',
        '\x1b[32m[hmr]\x1b[0m оновлено src/player.ts о 21:08:14',
      ],
    },
  ];
}

function relativeFromCwd(cwd: string): string {
  const prefix = 'D:\\Demo\\continuum-arcade';
  if (cwd === prefix) return '';
  if (cwd.startsWith(prefix + '\\')) {
    return cwd.slice(prefix.length + 1).replace(/\\/g, '/');
  }
  return '';
}

export function simulateTerminalCommand(
  rawCommand: string,
  cwd: string,
  vfs: VfsNode[],
): { outputLines: string[]; nextCwd?: string; clear?: boolean } {
  const trimmed = rawCommand.trim();
  if (!trimmed) return { outputLines: [] };

  const [cmd, ...args] = trimmed.split(/\s+/);
  const lower = cmd.toLowerCase();

  if (lower === 'clear' || lower === 'cls') {
    return { outputLines: [], clear: true };
  }

  if (lower === 'pwd') {
    return { outputLines: [`\x1b[36m${cwd}\x1b[0m`] };
  }

  if (lower === 'ls' || lower === 'dir') {
    const rel = relativeFromCwd(cwd);
    const items = rel ? findVfsNode(vfs, rel)?.children ?? [] : vfs;
    if (items.length === 0) {
      return { outputLines: ['\x1b[90m(порожній каталог)\x1b[0m'] };
    }
    return {
      outputLines: items.map(item =>
        item.kind === 'folder'
          ? `\x1b[34m[DIR]\x1b[0m  ${item.name}/`
          : `\x1b[37m[FILE]\x1b[0m ${item.name}${item.gitStatus ? ` \x1b[33m(${item.gitStatus})\x1b[0m` : ''}`,
      ),
    };
  }

  if (lower === 'cd') {
    const target = args[0] ?? '';
    if (!target || target === '.' || target === '~') {
      return { outputLines: [], nextCwd: 'D:\\Demo\\continuum-arcade' };
    }
    if (target === '..') {
      const rel = relativeFromCwd(cwd);
      if (!rel) return { outputLines: [], nextCwd: cwd };
      const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      return {
        outputLines: [],
        nextCwd: parent ? `D:\\Demo\\continuum-arcade\\${parent.replace(/\//g, '\\')}` : 'D:\\Demo\\continuum-arcade',
      };
    }
    const rel = relativeFromCwd(cwd);
    const candidate = (rel ? `${rel}/${target}` : target).replace(/\\/g, '/').replace(/\/+$/g, '');
    const found = findVfsNode(vfs, candidate);
    if (found && found.kind === 'folder') {
      return {
        outputLines: [],
        nextCwd: `D:\\Demo\\continuum-arcade\\${candidate.replace(/\//g, '\\')}`,
      };
    }
    return { outputLines: [`\x1b[31mcd: каталог '${target}' не знайдено у демонстраційному дереві.\x1b[0m`] };
  }

  if (trimmed === 'npm run dev') {
    return {
      outputLines: [
        '\x1b[36m> continuum-arcade@1.2.0 dev\x1b[0m',
        '\x1b[32m  VITE v8.4.1 ready in 185 ms\x1b[0m (симуляція, реальний сервер не запускався)',
        '  ➜ Local: http://127.0.0.1:5173/',
      ],
    };
  }

  if (trimmed === 'git status') {
    return {
      outputLines: [
        'На гілці \x1b[32mfeature/ui-2-prototype\x1b[0m (демо-стан Git)',
        '  \x1b[33mmodified:   src/main.ts\x1b[0m',
        '  \x1b[33mmodified:   src/player.ts\x1b[0m',
        '  \x1b[32mnew file:   src/ui/hud.tsx\x1b[0m',
        '  \x1b[32muntracked:  src/game.ts\x1b[0m',
      ],
    };
  }

  if (lower === 'help') {
    return {
      outputLines: [
        '\x1b[36mДоступні симульовані команди:\x1b[0m pwd, ls, cd <папка>, clear, npm run dev, git status, help',
      ],
    };
  }

  return {
    outputLines: [
      `\x1b[31mКоманда '${trimmed}' не виконується: термінал прототипу ізольований від реального PowerShell.\x1b[0m`,
      'Доступні симульовані команди: pwd, ls, cd, clear, npm run dev, git status, help',
    ],
  };
}
