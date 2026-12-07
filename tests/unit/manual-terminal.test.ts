import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { ManualTerminalService, terminalRequest } from '../../src/main/manual-terminal';
import type { TerminalContext } from '../../src/main/manual-terminal';
import type { ManualTerminal, ManualTerminalResult } from '../../src/contracts';

function adapter() {
  let emit: (data:string) => void = () => undefined;
  let exit: (data:{exitCode:number}) => void = () => undefined;
  const dispose = vi.fn();
  const process = {
    pid:42, write:vi.fn(), resize:vi.fn(), kill:vi.fn(),
    onData(listener: typeof emit) { emit = listener; return {dispose}; },
    onExit(listener: typeof exit) { exit = listener; return {dispose}; },
  };
  return { process, emit:(data:string) => emit(data), exit:(code:number) => exit({exitCode:code}), dispose };
}

describe('Сесії інтерактивного PowerShell', () => {
  it('ізолює сесії, профілі та чати, передає resize, ANSI і Unicode та звільняє підписки', () => {
    const first = adapter();
    const second = adapter();
    const spawn = vi.fn().mockReturnValueOnce(first.process).mockReturnValueOnce(second.process);
    const service = new ManualTerminalService(spawn, () => 'pwsh.exe', () => tmpdir());
    const owner: TerminalContext = {profile:randomUUID(),chat:randomUUID(),project:null,workspace:null};
    const create = {...owner,action:'create'} as const;
    const a = service.execute(owner,create) as ManualTerminal;
    const b = service.execute({...owner,cwd:tmpdir()},create) as ManualTerminal;
    expect(a.id).not.toBe(b.id);
    expect(a.cwd).toBe(tmpdir());
    expect(spawn).toHaveBeenCalledWith('pwsh.exe',['-NoLogo'],expect.objectContaining({useConpty:true,cwd:tmpdir()}));
    const target = {...owner, terminal:a.id};
    service.execute(owner,{...target,action:'resize',cols:100,rows:26});
    service.execute(owner,{...target,action:'write',text:'\u0003'});
    expect(first.process.resize).toHaveBeenCalledWith(100,26);
    expect(first.process.write).toHaveBeenCalledWith('\u0003');
    expect(second.process.write).not.toHaveBeenCalled();
    first.emit('\u001b[32mПривіт 🌻\u001b[0m');
    expect(service.execute(owner,{...target,action:'read',offset:0})).toMatchObject({text:'\u001b[32mПривіт 🌻\u001b[0m'});
    expect(() => service.execute({...owner,chat:randomUUID()},{...target,action:'read',offset:0})).toThrow();
    expect(service.execute({...owner,profile:randomUUID()},{...owner,action:'list'})).toEqual([]);
    first.exit(9);
    expect(service.execute(owner,{...target,action:'read',offset:0})).toMatchObject({terminal:{status:'exited',exitCode:9}});
    service.release(owner.profile,[owner.chat]);
    expect(second.process.kill).toHaveBeenCalledTimes(1);
    expect(first.dispose).toHaveBeenCalledTimes(2);
    expect(service.execute(owner,{...owner,action:'list'})).toEqual([]);
  });

  it('обмежує буфер і пакет виводу та відхиляє некоректний IPC і помилку PTY', () => {
    const child = adapter();
    const owner: TerminalContext = {profile:randomUUID(),chat:randomUUID(),project:null,workspace:null};
    const service = new ManualTerminalService(() => child.process, () => 'powershell.exe', () => tmpdir());
    const item = service.execute(owner,{...owner,action:'create'}) as ManualTerminal;
    child.emit('Ж'.repeat(700_000));
    const read = service.execute(owner,{...owner,terminal:item.id,action:'read',offset:0}) as ManualTerminalResult['read'];
    expect(read.reset).toBe(true);
    expect(read.text.length).toBeLessThanOrEqual(32 * 1024);
    expect(read.offset).toBeGreaterThan(read.text.length);
    expect(terminalRequest.safeParse({...owner,terminal:item.id,action:'resize',cols:0,rows:20}).success).toBe(false);
    const failing = new ManualTerminalService(() => { throw new Error('Помилка ConPTY'); }, () => 'powershell.exe', () => tmpdir());
    expect(() => failing.execute(owner,{...owner,action:'create'})).toThrow('Помилка ConPTY');
    expect(failing.execute(owner,{...owner,action:'list'})).toEqual([]);
    service.release();
  });
});
