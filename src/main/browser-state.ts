import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { z } from 'zod';
import type { Store } from './database';

const snapshotSchema = z.array(z.object({id:z.string().uuid(),url:z.string().max(3000),active:z.boolean()})).max(16);
export type BrowserSnapshot = z.infer<typeof snapshotSchema>;

function protect(mode:'Protect'|'Unprotect', value:string) {
  const executable = join(process.env.SystemRoot ?? 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const command = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    `$result=[Security.Cryptography.ProtectedData]::${mode}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    '[Console]::Out.Write([Convert]::ToBase64String($result))',
  ].join('; ');
  return new Promise<string>((resolve,reject) => {
    const child = spawn(executable,['-NoProfile','-NonInteractive','-Command',command],{
      stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:8000,
    });
    let output = '';
    child.stdout.setEncoding('utf8').on('data',(chunk:string) => { output += chunk; });
    child.stdin.on('error',reject);
    child.on('error',reject);
    child.on('close',code => code === 0 && output ? resolve(output) : reject(new Error('Windows не зміг обробити захищений стан вкладок.')));
    child.stdin.end(value);
  });
}

export function browserState(store:Store) {
  return {
    async load(key:string):Promise<BrowserSnapshot> {
      const state = store.get<string>('browser-tabs:' + key);
      if (!state) return [];
      return snapshotSchema.parse(JSON.parse(Buffer.from(await protect('Unprotect',state),'base64').toString('utf8')));
    },
    async save(key:string, tabs:BrowserSnapshot) {
      const state = tabs.length ? await protect('Protect',Buffer.from(JSON.stringify(tabs)).toString('base64')) : '';
      store.set('browser-tabs:' + key,state);
    },
  };
}
