import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChatLifecycle } from '../../src/main/chat-lifecycle';
import { createCore } from '../../src/main/core';
import { Store } from '../../src/main/database';
import { ProjectService, resolveWorkingContext } from '../../src/main/projects';
import { assertNoEditorDraft } from '../../src/main/workspaces';
import type { Chat, EditorFile, State } from '../../src/contracts';

function fixture() {
  const parent = resolve('continuum-test-data');
  mkdirSync(parent,{recursive:true});
  const directory = mkdtempSync(join(parent,'workspace-context-'));
  const a = join(directory,'a');
  const b = join(directory,'b');
  mkdirSync(a); mkdirSync(b);
  writeFileSync(join(a,'a.txt'),'\uFEFFперший\r\nдругий\r\n');
  writeFileSync(join(b,'b.txt'),'B');
  return {directory,a,b};
}

describe('Контекст папок і проєктів', () => {
  it('ізолює спільний корінь, зберігає null після від’єднання та видаляє лише зайвий запис', async () => {
    const {directory,a,b} = fixture();
    const path = join(directory,'continuum.sqlite');
    const store = new Store(path);
    const projects = new ProjectService(store, new ChatLifecycle(store));
    let detachedChat = '';
    try {
      const first = projects.create({name:'A', folderPath:a, defaultPermissionPreset:'full', confirmFullAccess:true});
      const shared = projects.create({name:'Спільний', folderPath:a});
      const second = projects.create({name:'B', folderPath:b});
      expect(first.workspaceIds).toEqual(shared.workspaceIds);
      const owner = projects.createChatInProject(first.id,{fallbackModel:'mock'});
      const reader = projects.createChatInProject(shared.id,{fallbackModel:'mock'});
      const other = projects.createChatInProject(second.id,{fallbackModel:'mock'});
      detachedChat = owner.id;
      expect(resolveWorkingContext(store,owner).permissions.edit).toBe(true);
      expect(resolveWorkingContext(store,{...reader,permissionPolicy:{preset:'full',updatedAt:1}}).permissions.edit).toBe(false);
      expect(resolveWorkingContext(store,{...other,workspace:owner.workspace}).workspaceId).toBeNull();
      projects.detachWorkspace(first.id,owner.workspace);
      expect(store.item('chats',owner.id).workspace).toBe('');
      expect(resolveWorkingContext(store,reader).directory).toBe(a);
      await projects.deleteProject({id:second.id,mode:'keep_chats'});
      expect(store.find('workspaces',other.workspace)).toBeUndefined();
      expect(store.item('chats',other.id).workspace).toBe('');
      expect(readFileSync(join(b,'b.txt'),'utf8')).toBe('B');
      expect(existsSync(join(a,'a.txt'))).toBe(true);
    } finally { store.db.close(); }
    const reopened = new Store(path);
    try { expect(resolveWorkingContext(reopened,reopened.item('chats',detachedChat)).workspaceId).toBeNull(); }
    finally { reopened.db.close(); }
  });

  it('перевіряє автора контексту, читання, hash, CRLF, BOM та відкликання дозволу під час запису', async () => {
    const {directory,a,b} = fixture();
    const core = createCore({directory,directPaths:true,pick:async () => [],confirm:async () => true,
      publish:() => undefined, notify:() => undefined,clearNotifications:() => undefined,exportFile:async () => true});
    try {
      const one = core.invoke('create-project',{name:'A',folderPath:a,defaultPermissionPreset:'ask'}) as {id:string};
      const two = core.invoke('create-project',{name:'B',folderPath:b}) as {id:string};
      const chat = core.invoke('new-chat',{projectId:one.id}) as Chat;
      const other = core.invoke('new-chat',{projectId:two.id}) as Chat;
      const fresh = core.invoke('new-chat',{}) as Chat;
      const temporary = core.invoke('new-temporary-chat',{}) as Chat;
      const {profile} = core.invoke('state',undefined) as State;
      const input = {profile,chat:chat.id,id:chat.workspace,path:'a.txt'};
      const file = core.invoke('chat-file',input) as EditorFile;
      expect(file.kind).toBe('text');
      if (file.kind !== 'text') throw new Error('Очікувався текстовий файл.');
      expect(file.text).toBe('\uFEFFперший\r\nдругий\r\n');
      expect(() => core.invoke('chat-file',{...input,path:'../b/b.txt'})).toThrow();
      expect(() => core.invoke('chat-file',{...input,chat:other.id})).toThrow();
      expect(() => core.invoke('chat-file',{...input,profile:randomUUID()})).toThrow();
      expect(fresh.workspace).toBe('');
      expect(temporary.workspace).toBe('');
      expect(core.invoke('save-chat-file',{...input,text:file.text,expectedHash:file.hash})).toMatchObject({status:'unchanged'});
      const modified = file.text.replace('другий','оновлений');
      expect(core.invoke('save-chat-file',{...input,text:modified,expectedHash:file.hash})).toMatchObject({status:'saved'});
      expect(readFileSync(join(a,'a.txt'),'utf8')).toBe(modified);
      expect(core.invoke('save-chat-file',{...input,text:'старий буфер',expectedHash:file.hash})).toEqual({status:'conflict'});
      const latest = core.invoke('chat-file',input) as typeof file;
      core.invoke('chat-permissions',{chatId:chat.id,preset:'read_only'});
      expect(() => core.invoke('save-chat-file',{...input,text:'після відкликання',expectedHash:latest.hash})).toThrow();
      const manual = await core.invoke('chat-file-permission',{...input,allowEdit:true});
      expect(manual).toMatchObject({kind:'text',readOnly:false,manualEdit:true});
      expect((core.invoke('state',undefined) as State).chats.find(item => item.id === chat.id)?.permissionPolicy?.preset).toBe('read_only');
      await core.invoke('chat-file-permission',{...input,allowEdit:false});
      expect(() => core.invoke('save-chat-file',{...input,text:'після ручного відкликання',expectedHash:latest.hash})).toThrow();
      expect(() => core.invoke('manual-terminal',{profile,chat:chat.id,action:'list'})).toThrow('Невідомий метод');
    } finally { await core.close(); }
  });

  it('блокує запис агента у файл або батьківську папку з незбереженим буфером', () => {
    const {directory,a} = fixture();
    const store = new Store(join(directory,'continuum.sqlite'));
    try {
      const projects = new ProjectService(store,new ChatLifecycle(store));
      const project = projects.create({name:'A',folderPath:a});
      const chat = projects.createChatInProject(project.id,{fallbackModel:'mock'});
      const space = store.item('workspaces',chat.workspace);
      store.trackEditorDraft(chat.id, space.id, 'a.txt', join(a,'a.txt'));
      expect(() => assertNoEditorDraft(store,space,'a.txt')).toThrow('незбережені правки');
      expect(() => assertNoEditorDraft(store,space,'',true)).toThrow('незбережені правки');
      expect(() => assertNoEditorDraft(store,space,'другий.txt')).not.toThrow();
      store.releaseEditorDrafts([chat.id]);
      expect(() => assertNoEditorDraft(store,space,'a.txt')).not.toThrow();
    } finally { store.db.close(); }
  });
});
