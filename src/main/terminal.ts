import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { ManagedProcess, TerminalAction, Workspace, WorkspacePermissionKey } from '../contracts';
import { hasPermission, isBlockedSegment, projectPath, projectPathFor, redactSecrets } from './workspaces';

export interface ProcessSpec {
  executable: string;
  args: string[];
  cwd?: string;
  timeoutMs?: number;
}

export interface ProcessResult {
  exitCode: number | null;
  output: string;
  durationMs: number;
  commandLabel: string;
  workspaceCwd: string;
}

export interface CommandClassification {
  permission: WorkspacePermissionKey;
  dangerous: boolean;
  dangerousReason?: string;
  blockedReason?: string;
}

const osBlockedTools = new Set(['reg', 'reg.exe', 'diskpart', 'diskpart.exe', 'format', 'format.com', 'shutdown', 'shutdown.exe', 'bcdedit', 'bcdedit.exe', 'takeown', 'takeown.exe', 'icacls', 'icacls.exe', 'cipher', 'cipher.exe', 'sc', 'sc.exe', 'net', 'net.exe', 'netsh', 'netsh.exe', 'wmic', 'wmic.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', 'cmd', 'cmd.exe', 'bash', 'bash.exe', 'sh', 'wsl', 'wsl.exe']);
const allowedExecutables = new Set(['git', 'git.exe', 'node', 'node.exe', 'npm', 'npm.cmd', 'npx', 'npx.cmd', 'pnpm', 'pnpm.cmd', 'yarn', 'yarn.cmd', 'tsc', 'eslint', 'stylelint', 'prettier', 'vitest', 'vite', 'esbuild', 'tsx', 'jest', 'playwright']);

function findNodeExecutable(): string {
  const fromEnv = process.env.CONTINUUM_NODE;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  if (basename(process.execPath).toLowerCase() === 'node.exe' && existsSync(process.execPath)) return process.execPath;
  const installs = join(process.env.LOCALAPPDATA ?? '', 'Author Software', 'nvm', 'installs');
  if (installs && existsSync(installs)) {
    const candidates = readdirSync(installs)
      .filter(name => /^v(2[2-9]|[3-9][0-9])\./u.test(name))
      .sort()
      .reverse();
    for (const dir of candidates) {
      const candidate = join(installs, dir, 'node.exe');
      if (existsSync(candidate)) return candidate;
    }
  }
  try {
    const found = execFileSync('where.exe', ['node.exe'], { encoding: 'utf8', timeout: 2000, windowsHide: true }).split(/\r?\n/u).find(line => line.trim() && existsSync(line.trim()));
    if (found) return found.trim();
  } catch {
  }
  return 'node.exe';
}

function findNpmCli(nodeExe: string, cliName: 'npm-cli.js' | 'npx-cli.js'): string {
  const dir = dirname(nodeExe);
  const direct = join(dir, 'node_modules', 'npm', 'bin', cliName);
  if (existsSync(direct)) return direct;
  const fallback = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'node_modules', 'npm', 'bin', cliName);
  if (existsSync(fallback)) return fallback;
  throw new Error('Не знайдено ' + cliName + '. Перевірте встановлення Node.js / npm.');
}

function resolveLocalPackageBin(cwd: string, toolName: string): string | null {
  const directMap: Record<string, string> = {
    tsc: join('typescript', 'bin', 'tsc'),
    eslint: join('eslint', 'bin', 'eslint.js'),
    stylelint: join('stylelint', 'bin', 'stylelint.mjs'),
    prettier: join('prettier', 'bin', 'prettier.cjs'),
    vitest: join('vitest', 'vitest.mjs'),
    vite: join('vite', 'bin', 'vite.js'),
    esbuild: join('esbuild', 'bin', 'esbuild'),
    tsx: join('tsx', 'dist', 'cli.mjs'),
    jest: join('jest', 'bin', 'jest.js'),
    playwright: join('playwright', 'cli.js'),
  };
  const mapped = directMap[toolName];
  if (mapped) {
    const candidate = join(cwd, 'node_modules', mapped);
    if (existsSync(candidate)) return candidate;
  }
  const pkgPath = join(cwd, 'node_modules', toolName, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin?: string | Record<string, string> };
      const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.[toolName];
      if (rel) {
        const resolved = resolve(dirname(pkgPath), rel);
        if (existsSync(resolved)) return resolved;
      }
    } catch {
    }
  }
  return null;
}

function findWhereExe(name: string): string | null {
  try {
    const output = execFileSync('where.exe', [name], { encoding: 'utf8', timeout: 2000, windowsHide: true });
    for (const line of output.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (trimmed && existsSync(trimmed) && /\.exe$/iu.test(trimmed)) return trimmed;
    }
  } catch {
  }
  return null;
}

function resolvePackageManagerCli(nodeExe: string, manager: 'pnpm' | 'yarn'): { program: string; prefixArgs: string[] } {
  const exe = findWhereExe(manager + '.exe');
  if (exe) return { program: exe, prefixArgs: [] };
  const nodeDir = dirname(nodeExe);
  const candidates = [
    join(nodeDir, 'node_modules', manager, 'bin', manager + '.cjs'),
    join(nodeDir, 'node_modules', manager, 'bin', manager + '.js'),
    join(nodeDir, 'node_modules', 'corepack', 'dist', manager + '.js'),
    join(process.env.APPDATA ?? '', 'npm', 'node_modules', manager, 'bin', manager + '.cjs'),
    join(process.env.APPDATA ?? '', 'npm', 'node_modules', manager, 'bin', manager + '.js'),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return { program: nodeExe, prefixArgs: [candidate] };
  }
  throw new Error('Інструмент ' + manager + ' не знайдено у системі.');
}

function packageRoot(cwd: string, root: string, args: string[]) {
  if (args.some(arg => /^(?:--(?:prefix|cwd|dir|global|location)|-C|-g)(?:=|$)/iu.test(arg))) {
    throw new Error('Каталог пакета визначає робочий простір. Задайте cwd у межах проєкту.');
  }
  if (args.length === 1 && ['--version','-v','init'].includes(args[0])) return cwd;
  const boundary = realpathSync.native(root);
  let directory = realpathSync.native(cwd);
  while (true) {
    const rel = relative(boundary,directory);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) break;
    const manifest = join(directory,'package.json');
    if (existsSync(manifest)) {
      if (relative(directory,realpathSync.native(manifest)) !== 'package.json') break;
      return directory;
    }
    if (!rel) break;
    directory = dirname(directory);
  }
  throw new Error('У робочому просторі немає доступного package.json. Запуск скриптів батьківського проєкту заборонено.');
}

function resolveProcessInvocation(cwd: string, spec: ProcessSpec, root: string): { program: string; args: string[]; label: string } {
  const base = basename(spec.executable).toLowerCase().replace(/\.(?:exe|cmd|bat)$/u, '');
  const nodeExe = findNodeExecutable();
  if (base === 'git') {
    const gitExe = findWhereExe('git.exe') ?? 'git.exe';
    const args = ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=NUL', ...spec.args];
    return { program: gitExe, args, label: ['git', ...spec.args].join(' ') };
  }
  if (base === 'node') {
    return { program: nodeExe, args: [...spec.args], label: ['node', ...spec.args].join(' ') };
  }
  if (base === 'npm' || base === 'npx') {
    const cli = findNpmCli(nodeExe, base === 'npm' ? 'npm-cli.js' : 'npx-cli.js');
    const directory = packageRoot(cwd,root,spec.args);
    return { program: nodeExe, args: [cli, '--prefix', directory, ...spec.args], label: [base, ...spec.args].join(' ') };
  }
  if (base === 'pnpm' || base === 'yarn') {
    packageRoot(cwd,root,spec.args);
    const resolved = resolvePackageManagerCli(nodeExe, base);
    return { program: resolved.program, args: [...resolved.prefixArgs, ...spec.args], label: [base, ...spec.args].join(' ') };
  }
  const localBin = resolveLocalPackageBin(cwd, base);
  if (localBin) {
    return { program: nodeExe, args: [localBin, ...spec.args], label: [base, ...spec.args].join(' ') };
  }
  const systemExe = findWhereExe(base + '.exe');
  if (systemExe) {
    return { program: systemExe, args: [...spec.args], label: [base, ...spec.args].join(' ') };
  }
  throw new Error('Виконуваний файл «' + spec.executable + '» не знайдено у проєкті або PATH.');
}

export function classifyCommand(executable: string, args: string[]): CommandClassification {
  const normalized = basename(executable.trim()).toLowerCase();
  const base = normalized.replace(/\.(?:exe|cmd|bat)$/u, '');
  if (osBlockedTools.has(normalized) || osBlockedTools.has(base)) {
    return {
      permission: 'terminal',
      dangerous: true,
      blockedReason: 'Системні оболонки та адміністративні утиліти Windows (' + executable + ') заблоковані.',
    };
  }
  if (!allowedExecutables.has(normalized) && !allowedExecutables.has(base)) {
    return {
      permission: 'terminal',
      dangerous: true,
      blockedReason: 'Інструмент «' + executable + '» не входить до переліку дозволених інструментів розробки.',
    };
  }
  const joined = args.join(' ').toLowerCase();
  if (/\b(?:curl|wget|invoke-webrequest|invoke-restmethod)\b/iu.test(joined)) {
    return { permission: 'network', dangerous: true, dangerousReason: 'Мережевий запит із командного рядка' };
  }
  if (base === 'git') {
    const sub = args.find(item => !item.startsWith('-'))?.toLowerCase() ?? '';
    if (sub === 'push') {
      return { permission: 'git', dangerous: true, dangerousReason: 'Зовнішня операція git push' };
    }
    if ((sub === 'reset' && args.includes('--hard')) || (sub === 'clean' && args.some(a => /-[a-z]*f/iu.test(a))) || (sub === 'branch' && args.includes('-D'))) {
      return { permission: 'git', dangerous: true, dangerousReason: 'Незворотна Git-операція (' + sub + ')' };
    }
    if (sub === 'remote' && args.some(a => a === 'add' || a === 'set-url' || a === 'remove')) {
      return { permission: 'git', dangerous: true, dangerousReason: 'Зміна віддалених репозиторіїв Git' };
    }
    return { permission: 'git', dangerous: false };
  }
  if (base === 'npm' || base === 'pnpm' || base === 'yarn' || base === 'npx') {
    const sub = args.find(item => !item.startsWith('-'))?.toLowerCase() ?? '';
    if (['publish', 'unpublish', 'deprecate', 'login', 'adduser', 'deploy'].includes(sub)) {
      return { permission: 'terminal', dangerous: true, dangerousReason: 'Зовнішня операція ' + base + ' ' + sub };
    }
    if (['install', 'i', 'ci', 'add', 'remove', 'uninstall', 'update', 'up'].includes(sub)) {
      return { permission: 'install', dangerous: false };
    }
    if (sub === 'run') {
      const scriptName = args.slice(args.indexOf(sub) + 1).find(item => !item.startsWith('-'))?.toLowerCase() ?? '';
      if (/^(?:dev|start|serve|preview|watch)/u.test(scriptName)) return { permission: 'devServer', dangerous: false };
      if (/deploy|publish/u.test(scriptName)) return { permission: 'terminal', dangerous: true, dangerousReason: 'Скрипт розгортання ' + scriptName };
      return { permission: 'testBuild', dangerous: false };
    }
    if (['dev', 'start', 'serve', 'preview'].includes(sub)) return { permission: 'devServer', dangerous: false };
    if (['test', 'build', 'lint', 'check', 'typecheck', 'format', 'vitest', 'tsc', 'eslint', 'stylelint', 'prettier'].includes(sub)) {
      return { permission: 'testBuild', dangerous: false };
    }
    return { permission: 'terminal', dangerous: false };
  }
  if (base === 'node') {
    if (args.includes('--check') || args.includes('--test')) return { permission: 'testBuild', dangerous: false };
    return { permission: 'terminal', dangerous: false };
  }
  if (base === 'vite') {
    const sub = args.find(item => !item.startsWith('-'))?.toLowerCase() ?? '';
    if (!sub || sub === 'dev' || sub === 'preview') return { permission: 'devServer', dangerous: false };
    return { permission: 'testBuild', dangerous: false };
  }
  if (['tsc', 'eslint', 'stylelint', 'prettier', 'vitest', 'esbuild', 'jest', 'playwright'].includes(base)) {
    return { permission: 'testBuild', dangerous: false };
  }
  return { permission: 'terminal', dangerous: false };
}

function assertGitSafe(cwd: string, args: string[]) {
  const sub = args.find(item => !item.startsWith('-'))?.toLowerCase() ?? '';
  if (sub === 'add') {
    for (const arg of args) {
      if (arg.startsWith('-') || arg === 'add' || arg === '.' || arg === '-A') continue;
      const parts = arg.split(/[\\/]/u).filter(Boolean);
      if (parts.some(part => part !== '.gitignore' && part !== '.gitattributes' && isBlockedSegment(part))) {
        throw new Error('Заборонено додавати до Git секретні або захищені файли: ' + arg);
      }
    }
  }
  if (sub === 'commit') {
    try {
      const staged = execFileSync('git.exe', ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=NUL', 'diff', '--cached', '--name-only'], { cwd, encoding: 'utf8', timeout: 3000, windowsHide: true });
      const bad = staged.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).filter(file => {
        const parts = file.split(/[\\/]/u);
        return parts.some(part => isBlockedSegment(part));
      });
      if (bad.length) {
        throw new Error('У індексі Git виявлено захищені або секретні файли (' + bad.join(', ') + '). Приберіть їх перед комітом.');
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('У індексі Git')) throw error;
    }
  }
}

export function killProcessTree(pid: number | undefined, fallback?: () => void) {
  if (!pid) return;
  const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  killer.on('error', () => fallback?.());
  killer.on('exit', code => { if (code !== 0) fallback?.(); });
}

function resolveWorkspaceCwd(space: Workspace, rawCwd?: string): string {
  if (!rawCwd || !rawCwd.trim()) return '';
  const trimmed = rawCwd.trim();
  if (isAbsolute(trimmed)) {
    const nativeRoot = realpathSync.native(space.root);
    const nativeTarget = realpathSync.native(trimmed);
    const rel = relative(nativeRoot, nativeTarget);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
      throw new Error('Робоча папка команди виходить за межі дозволеного простору.');
    }
    return rel.replaceAll('\\', '/');
  }
  return trimmed;
}

function buildChildEnv(workspaceRoot: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.ELECTRON_RUN_AS_NODE;
  const nativeRoot = realpathSync.native(workspaceRoot);
  const ceilingDir = dirname(nativeRoot);
  if (ceilingDir && ceilingDir !== nativeRoot) {
    env.GIT_CEILING_DIRECTORIES = ceilingDir;
  }
  return env;
}

export async function runProcess(
  space: Workspace,
  spec: ProcessSpec,
  signal: AbortSignal,
  onChunk?: (text: string) => void,
): Promise<ProcessResult> {
  if (!space.directory) throw new Error('Для запуску команд потрібна папка робочого простору.');
  const classification = classifyCommand(spec.executable, spec.args);
  if (classification.blockedReason) throw new Error(classification.blockedReason);
  if (!hasPermission(space, classification.permission)) {
    throw new Error('Робочий простір не має дозволу «' + classification.permission + '» для цієї команди.');
  }
  const cwd = projectPathFor(space, resolveWorkspaceCwd(space, spec.cwd), classification.permission);
  if (basename(spec.executable).toLowerCase().replace(/\.exe$/u, '') === 'git') {
    assertGitSafe(cwd, spec.args);
  }
  const prepared = resolveProcessInvocation(cwd, spec, space.root);
  const timeoutMs = Math.max(2000, Math.min(300000, spec.timeoutMs ?? 90000));
  const startedAt = Date.now();

  return new Promise<ProcessResult>((resolvePromise, rejectPromise) => {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    if (limit.aborted) {
      rejectPromise(new Error('Виконання скасовано.'));
      return;
    }
    const nativeEnv = buildChildEnv(space.root);
    const child = spawn(prepared.program, prepared.args, { cwd, env: nativeEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const stop = () => killProcessTree(child.pid, () => child.kill());
    limit.addEventListener('abort', stop, { once: true });
    let output = '';
    const append = (chunk: Buffer) => {
      const clean = redactSecrets(chunk.toString('utf8'));
      output = (output + clean).slice(-40000);
      onChunk?.(clean);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', error => {
      limit.removeEventListener('abort', stop);
      rejectPromise(error);
    });
    child.on('close', exitCode => {
      limit.removeEventListener('abort', stop);
      const durationMs = Date.now() - startedAt;
      if (signal.aborted) {
        rejectPromise(new Error('Виконання скасовано користувачем.'));
      } else if (limit.aborted) {
        rejectPromise(new Error('Команда перевищила ліміт часу (' + Math.round(timeoutMs / 1000) + ' с).'));
      } else {
        resolvePromise({ exitCode, output, durationMs, commandLabel: prepared.label, workspaceCwd: relative(space.root, cwd) || '.' });
      }
    });
  });
}

export class ProcessManager {
  private items = new Map<string, { record: ManagedProcess; kill: () => void; owners: Set<string | undefined>; origin?: string; closed: Promise<void> }>();

  constructor(private changed: () => void) {}

  list(workspaceId?: string): ManagedProcess[] {
    const all = [...this.items.values()].map(entry => entry.record);
    return workspaceId ? all.filter(item => item.workspaceId === workspaceId) : all;
  }

  forOwner(workspaceId: string, owner?: string) {
    return [...this.items.values()].filter(entry => entry.record.workspaceId === workspaceId && entry.owners.has(owner)).map(entry => ({
      ...entry.record,
      logs: entry.origin === owner ? entry.record.logs : '',
    }));
  }

  stopForOwner(workspaceId: string, id: string, owner?: string) {
    const entry = this.items.get(id);
    if (!entry || entry.record.workspaceId !== workspaceId || !entry.owners.has(owner)) throw new Error('Процес недоступний у цьому чаті.');
    if (entry.owners.size > 1) {
      entry.owners.delete(owner);
      return false;
    }
    this.stop(id);
    return true;
  }

  logs(id: string): string {
    const found = this.items.get(id);
    if (!found) throw new Error('Процес не знайдено.');
    return found.record.logs;
  }

  start(space: Workspace, spec: ProcessSpec, owner?: string): ManagedProcess {
    if (!space.directory) throw new Error('Для запуску сервера потрібна папка проєкту.');
    if (!hasPermission(space, 'devServer')) throw new Error('Робочий простір не має дозволу на запуск development-серверів.');
    const classification = classifyCommand(spec.executable, spec.args);
    if (classification.blockedReason) throw new Error(classification.blockedReason);
    if (classification.dangerous) throw new Error(classification.dangerousReason ?? 'Команда потребує явного підтвердження.');
    const cwd = projectPathFor(space, resolveWorkspaceCwd(space, spec.cwd), 'devServer');
    const running = this.list(space.id).find(process => process.status === 'running' && process.cwd === cwd &&
      process.executable === spec.executable && JSON.stringify(process.args) === JSON.stringify(spec.args));
    if (running) {
      this.items.get(running.id)?.owners.add(owner);
      return running;
    }
    const prepared = resolveProcessInvocation(cwd, spec, space.root);
    const nativeEnv = buildChildEnv(space.root);
    const id = randomUUID();
    const child = spawn(prepared.program, prepared.args, { cwd, env: nativeEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const record: ManagedProcess = {
      id,
      workspaceId: space.id,
      executable: spec.executable,
      args: spec.args,
      cwd,
      pid: child.pid ?? null,
      status: 'running',
      startedAt: Date.now(),
      port: null,
      url: null,
      logs: '',
      exitCode: null,
    };
    const append = (chunk: Buffer) => {
      const clean = redactSecrets(chunk.toString('utf8'));
      record.logs = (record.logs + clean).slice(-24000);
      if (!record.url) {
        const match = record.logs.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d{2,5})(?:\/[^\s]*)?/iu);
        if (match) {
          record.url = match[0];
          record.port = Number(match[1]);
          this.changed();
        }
      }
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', error => {
      record.status = 'failed';
      record.stoppedAt = Date.now();
      record.logs = (record.logs + '\n' + String(error)).slice(-24000);
      this.changed();
    });
    child.on('close', code => {
      if (record.status === 'running') {
        record.status = code === 0 || code === null ? 'stopped' : 'failed';
      }
      record.exitCode = code;
      record.stoppedAt = Date.now();
      this.changed();
    });
    this.items.set(id, {
      record,
      owners: new Set([owner]),
      origin: owner,
      closed: new Promise(resolve => child.once('close', () => resolve())),
      kill: () => killProcessTree(child.pid, () => child.kill()),
    });
    this.changed();
    return record;
  }

  stop(id: string) {
    const entry = this.items.get(id);
    if (!entry) throw new Error('Процес не знайдено.');
    if (entry.record.status === 'running') {
      entry.record.status = 'stopped';
      entry.record.stoppedAt = Date.now();
      entry.kill();
      this.changed();
    }
  }

  async releaseChat(owner: string) {
    const owned = [...this.items.entries()].filter(([, entry]) => entry.owners.has(owner));
    await Promise.all(owned.map(async ([id, entry]) => {
      if (entry.owners.size > 1) {
        entry.owners.delete(owner);
        return;
      }
      this.stop(id);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([entry.closed, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Процес ще не завершився. Очищення буде повторено.')), 8000);
        })]);
        this.items.delete(id);
      } finally {
        clearTimeout(timer);
      }
    }));
    if (owned.length) this.changed();
  }

  stopByWorkspace(workspaceId: string) {
    for (const [id, entry] of this.items.entries()) {
      if (entry.record.workspaceId === workspaceId && entry.record.status === 'running') {
        this.stop(id);
      }
    }
  }

  stopAll() {
    for (const [id, entry] of this.items.entries()) {
      if (entry.record.status === 'running') {
        this.stop(id);
      }
    }
  }
}

export function command(space: Workspace, action: TerminalAction, path?: string) {
  if (!space.directory) throw new Error('Для термінала потрібна папка проєкту.');
  const cwd = projectPath(space, '', 'execute');
  if (action.startsWith('git-')) {
    const args = action === 'git-status' ? ['status', '--short'] : action === 'git-diff' ? ['diff', '--no-ext-diff', '--no-textconv', '--'] : ['log', '-8', '--oneline'];
    return { program: 'git.exe', args: ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=NUL', ...args], cwd };
  }
  if (action === 'node-check' && path) return { program: 'node.exe', args: ['--check', projectPath(space, path, 'execute')], cwd };
  if (action === 'node-check') throw new Error('Оберіть файл JavaScript.');
  const runtime = findNodeExecutable();
  const npm = findNpmCli(runtime, 'npm-cli.js');
  return { program: runtime, args: [npm, '--prefix', packageRoot(cwd,space.root,[]), '--ignore-scripts', 'run', action.slice(4)], cwd };
}

export function execute(prepared: ReturnType<typeof command>, signal: AbortSignal) {
  return new Promise<string>((resolvePromise, rejectPromise) => {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
    if (limit.aborted) {
      rejectPromise(new Error('Виконання скасовано.'));
      return;
    }
    const nativeEnv = buildChildEnv(prepared.cwd);
    const processHandle = spawn(prepared.program, prepared.args, { cwd: prepared.cwd, env: nativeEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const stop = () => killProcessTree(processHandle.pid, () => processHandle.kill());
    limit.addEventListener('abort', stop, { once: true });
    let output = '';
    const append = (chunk: Buffer) => { output = (output + redactSecrets(chunk.toString('utf8'))).slice(-40000); };
    processHandle.stdout.on('data', append);
    processHandle.stderr.on('data', append);
    processHandle.on('error', error => {
      limit.removeEventListener('abort', stop);
      rejectPromise(error);
    });
    processHandle.on('close', code => {
      limit.removeEventListener('abort', stop);
      if (limit.aborted) rejectPromise(new Error('Виконання скасовано або перевищило 90 секунд.'));
      else resolvePromise('Код завершення: ' + code + '\n' + output);
    });
  });
}
