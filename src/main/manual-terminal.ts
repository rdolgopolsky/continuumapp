import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import type { IPty, IWindowsPtyForkOptions } from 'node-pty';
import type { ManualTerminal } from '../contracts';

const id = z.string().uuid();
const owner = { profile: id, chat: id };
const target = { ...owner, terminal: id };
export const terminalRequest = z.discriminatedUnion('action', [
  z.strictObject({ ...owner, action: z.literal('list') }),
  z.strictObject({ ...owner, action: z.literal('create'), path: z.string().max(1000).optional() }),
  z.strictObject({ ...target, action: z.literal('read'), offset: z.number().int().nonnegative().safe() }),
  z.strictObject({ ...target, action: z.literal('write'), text: z.string().max(16_384) }),
  z.strictObject({ ...target, action: z.literal('resize'), cols: z.number().int().min(2).max(500), rows: z.number().int().min(2).max(250) }),
  z.strictObject({ ...target, action: z.literal('rename'), title: z.string().trim().min(1).max(80) }),
  z.strictObject({ ...target, action: z.literal('close') }),
]);

export interface TerminalContext {
  profile: string;
  chat: string;
  project: string | null;
  workspace: string | null;
  cwd?: string;
}

type TerminalProcess = Pick<IPty, 'pid' | 'write' | 'resize' | 'kill' | 'onData' | 'onExit'>;
type Spawn = (shell: string, args: string[], options: IWindowsPtyForkOptions) => TerminalProcess;
type Session = {
  context: TerminalContext;
  terminal: ManualTerminal;
  process: TerminalProcess;
  cleanup: Array<{dispose(): void}>;
  output: string;
  start: number;
};

const scrollback = 512 * 1024;
const batchSize = 32 * 1024;

function powershell() {
  const programFiles = process.env.ProgramFiles;
  const standard = programFiles ? [join(programFiles,'PowerShell','7','pwsh.exe')] : [];
  const onPath = (process.env.Path ?? process.env.PATH ?? '').split(';').map(folder => folder.trim().replace(/^"|"$/gu, '')).filter(folder => isAbsolute(folder) && !folder.startsWith('\\\\'))
    .map(folder => join(folder, 'pwsh.exe'));
  const powerShell7 = [...standard,...onPath].find(existsSync);
  const windows = process.env.SystemRoot ?? process.env.windir;
  const builtin = windows ? join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : undefined;
  if (powerShell7) return powerShell7;
  if (builtin && existsSync(builtin)) return builtin;
  throw new Error('PowerShell не знайдено.');
}

function sameContext(a: TerminalContext, b: TerminalContext) {
  return a.profile === b.profile && a.chat === b.chat && a.project === b.project && a.workspace === b.workspace;
}

export class ManualTerminalService {
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly spawn: Spawn, private readonly shell = powershell, private readonly home = homedir) {}

  execute(context: TerminalContext, input: z.infer<typeof terminalRequest>) {
    const matching = [...this.sessions.values()].filter(session => sameContext(session.context, context));
    if (input.action === 'list') return matching.map(session => ({ ...session.terminal }));
    if (input.action === 'create') {
      if (matching.length >= 8 || this.sessions.size >= 24) throw new Error('Досягнуто межі кількості терміналів.');
      const cwd = context.cwd ?? this.home();
      if (!statSync(cwd, {throwIfNoEntry: false})?.isDirectory()) throw new Error('Початкова папка термінала недоступна.');
      const shell = this.shell();
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:CONTINUUM_|ELECTRON_RUN_AS_NODE$|NODE_OPTIONS$)/iu.test(name)));
      const child = this.spawn(shell, ['-NoLogo'], {name:'xterm-256color', cwd, env, cols:80, rows:24, useConpty:true});
      const terminal: ManualTerminal = { id:randomUUID(), title:`PowerShell ${matching.length + 1}`, cwd, shell:basename(shell), pid:child.pid, created:Date.now(), status:'running' };
      const session: Session = { context, terminal, process:child, cleanup:[], output:'', start:0 };
      this.sessions.set(terminal.id, session);
      session.cleanup.push(child.onData(data => {
        session.output += data;
        let trim = session.output.length - scrollback;
        if (trim <= 0) return;
        if (/[\uDC00-\uDFFF]/u.test(session.output.charAt(trim))) trim++;
        session.output = session.output.slice(trim);
        session.start += trim;
      }), child.onExit(({exitCode}) => {
        terminal.status = 'exited';
        terminal.exitCode = exitCode;
      }));
      return { ...terminal };
    }
    const session = matching.find(item => item.terminal.id === input.terminal);
    if (!session) throw new Error('Термінал недоступний у цьому чаті.');
    if (input.action === 'read') {
      const reset = input.offset < session.start || input.offset > session.start + session.output.length;
      const start = reset ? 0 : input.offset - session.start;
      let end = Math.min(start + batchSize, session.output.length);
      if (/[\uDC00-\uDFFF]/u.test(session.output.charAt(end))) end++;
      return {text:session.output.slice(start,end), offset:session.start + end, reset, terminal:{...session.terminal}};
    }
    if (input.action === 'close') this.close(session);
    if (input.action === 'rename') session.terminal.title = input.title;
    if (session.terminal.status !== 'running') return;
    if (input.action === 'write') session.process.write(input.text);
    if (input.action === 'resize') session.process.resize(input.cols,input.rows);
  }

  hasLive(profile: string, chats: string[]) {
    return [...this.sessions.values()].some(({context, terminal}) => context.profile === profile && chats.includes(context.chat) && terminal.status === 'running');
  }

  isRunning(context: TerminalContext, id: string) {
    const session = this.sessions.get(id);
    return Boolean(session && sameContext(context,session.context) && session.terminal.status === 'running');
  }

  release(profile?: string, chats?: string[]) {
    for (const session of this.sessions.values()) {
      if ((profile === undefined || session.context.profile === profile) && (!chats || chats.includes(session.context.chat))) this.close(session);
    }
  }

  private close(session: Session) {
    if (session.terminal.status === 'running') session.process.kill();
    this.sessions.delete(session.terminal.id);
    for (const remove of session.cleanup) remove.dispose();
  }
}
