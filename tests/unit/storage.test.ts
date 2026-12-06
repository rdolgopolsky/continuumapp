import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Store } from '../../src/main/database';
import { addMemory } from '../../src/main/memory';
import { quiet } from '../../src/main/runtime';
import { deletedRevisions, makeDirectory, move, pickWorkspace, projectPath, remove, restore, save } from '../../src/main/workspaces';
import { command, execute } from '../../src/main/terminal';

describe('Сховище і дозволи',() => {
  it('Знаходить український текст через FTS5 та ізолює профілі',() => {
    const store = new Store(':memory:');
    const item = addMemory(store,'Семантична','Підтримка української мови','Користувач');
    expect(store.lexical('української')).toEqual([item.id]);
    expect(addMemory(store,item.kind,item.text,item.source).id).toBe(item.id);
    const profile = store.profile;
    store.profile = 'test';
    expect(store.lexical('української')).toEqual([]);
    store.profile = profile;
    store.deleteMemory(item.id);
    expect(store.lexical('української')).toEqual([]);
  });

  it('Блокує обхід каталогу, секрети та відновлює запис',() => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent,{recursive:true});
    const temporary = mkdtempSync(join(parent,'unit-'));
    const root = join(temporary,'workspace');
    const out = join(temporary,'outside');
    mkdirSync(root);
    mkdirSync(out);
    writeFileSync(join(out,'secret.txt'),'outside');
    writeFileSync(join(root,'layout.css'),'before');
    writeFileSync(join(root,'.env'),'secret');
    const space = pickWorkspace(root);
    expect(() => projectPath(space,'../outside/secret.txt','read')).toThrow();
    expect(() => projectPath(space,'.env','read')).toThrow();
    expect(() => projectPath(space,'layout.css','write')).toThrow();
    space.mode = 'write';
    const store = new Store(':memory:');
    const revision = save(store,space,'layout.css','after');
    expect(readFileSync(join(root,'layout.css'),'utf8')).toBe('after');
    restore(store,space,revision.id);
    expect(readFileSync(join(root,'layout.css'),'utf8')).toBe('before');
    expect(() => restore(store,space,revision.id)).toThrow();
  });

  it('Блокує Windows junction при доступі до файлу',({skip}) => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent,{recursive:true});
    const temporary = mkdtempSync(join(parent,'junction-'));
    const root = join(temporary,'workspace');
    const out = join(temporary,'outside');
    mkdirSync(root);
    mkdirSync(out);
    writeFileSync(join(out,'secret.txt'),'outside');
    try { symlinkSync(out,join(root,'redirect'),'junction'); } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EPERM') {
        skip('Середовище не дозволяє створити junction.');
        return;
      }
      throw error;
    }
    const workspace = pickWorkspace(root);
    expect(() => projectPath(workspace,'redirect/secret.txt','read')).toThrow();
    expect(() => projectPath(workspace,join(root,'redirect','secret.txt'),'read')).toThrow();
  });

  it('Враховує тихі години через північ',() => {
    expect(quiet(23,23,8)).toBe(true);
    expect(quiet(7,23,8)).toBe(true);
    expect(quiet(8,23,8)).toBe(false);
    expect(quiet(7,0,0)).toBe(false);
  });

  it('Виконує дозволену перевірку синтаксису через Node',async () => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent,{recursive:true});
    const root = mkdtempSync(join(parent,'terminal-'));
    writeFileSync(join(root,'fixture.js'),'const checked = true;');
    const space = pickWorkspace(root);
    expect(() => command(space,'node-check','fixture.js')).toThrow();
    space.mode = 'execute';
    const prepared = command(space,'node-check','fixture.js');
    await expect(execute(prepared,AbortSignal.timeout(8000))).resolves.toContain('Код завершення: 0');
  });

  it('Підтримує повний файловий доступ у папці зі збереженням версій і захистом меж',() => {
    const parent = resolve('continuum-test-data');
    mkdirSync(parent,{recursive:true});
    const temporary = mkdtempSync(join(parent,'full-'));
    const root = join(temporary,'project');
    mkdirSync(root);
    writeFileSync(join(root,'check.js'),'const ok = 1;');
    const store = new Store(':memory:');
    const space = pickWorkspace(root);
    space.mode = 'write';
    expect(() => remove(store,space,'check.js')).toThrow();
    expect(() => move(store,space,'check.js','moved.js')).toThrow();
    space.mode = 'full';
    expect(() => command(space,'node-check','check.js')).toThrow();
    expect(() => projectPath(space,'../outside.txt','full',true)).toThrow();
    expect(() => projectPath(space,'.env','full',true)).toThrow();
    save(store,space,'notes/sub/draft.md','Перша версія');
    expect(readFileSync(join(root,'notes','sub','draft.md'),'utf8')).toBe('Перша версія');
    move(store,space,'notes/sub/draft.md','notes/final.md');
    expect(existsSync(join(root,'notes','sub','draft.md'))).toBe(false);
    expect(readFileSync(join(root,'notes','final.md'),'utf8')).toBe('Перша версія');
    makeDirectory(space,'guarded');
    writeFileSync(join(root,'guarded','.env'),'SECRET=1');
    expect(() => remove(store,space,'guarded')).toThrow();
    remove(store,space,'notes');
    expect(existsSync(join(root,'notes'))).toBe(false);
    const deleted = deletedRevisions(store,space);
    const target = deleted.find(item => item.path === space.id + ':notes/final.md');
    expect(target?.before).toBe('Перша версія');
    expect(target?.after).toBeNull();
    restore(store,space,target!.id);
    expect(readFileSync(join(root,'notes','final.md'),'utf8')).toBe('Перша версія');
    expect(deletedRevisions(store,space).some(item => item.path === space.id + ':notes/final.md')).toBe(false);
  });
});


