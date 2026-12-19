import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { permissionsForMode, settingsSchema } from '../contracts';
import type { AgentRun, Audit, Chat, ExecutionPlan, HardwareProfile, LegacyWorkspaceClassification, Memory, Message, ModelPerformanceProfile, Profile, Project, Revision, Settings, SkillProposal, SkillRecord, SkillRevision, Task, Workspace } from '../contracts';
import type { ImageAttachment } from '../contracts';
import { memorySources, usableMemory } from './chat-privacy';

type Tables = { chats: Chat; messages: Message; workspaces: Workspace; projects: Project; tasks: Task; memory: Memory; revisions: Revision; profiles: Profile; runs: AgentRun; plans: ExecutionPlan; skills: SkillRecord; skillRevisions: SkillRevision; skillProposals: SkillProposal };
type Row = { data: string };

export class Store {
  readonly db: DatabaseSync;
  profile: string;
  readonly journalScope = new AsyncLocalStorage<string>();
  private readonly editorDrafts = new Map<string, {profile:string; chat:string; path:string}>();

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS cloud_budget (id TEXT PRIMARY KEY,profile TEXT NOT NULL,day TEXT NOT NULL,amount INTEGER);
      CREATE INDEX IF NOT EXISTS cloud_budget_day ON cloud_budget(profile,day);
      CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, profile TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,profile,id));
      CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, profile TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS vectors (id TEXT NOT NULL, profile TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(profile,id));
      CREATE TABLE IF NOT EXISTS image_artifacts (profile TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(profile,id));
      CREATE TABLE IF NOT EXISTS image_attachments (profile TEXT NOT NULL, chat TEXT NOT NULL, id TEXT NOT NULL, artifact TEXT NOT NULL, PRIMARY KEY(profile,id), FOREIGN KEY(profile,artifact) REFERENCES image_artifacts(profile,id));
      CREATE INDEX IF NOT EXISTS image_attachments_chat ON image_attachments(profile,chat);
      CREATE TABLE IF NOT EXISTS chat_cleanup (profile TEXT NOT NULL, chat TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(profile,chat));
      CREATE TABLE IF NOT EXISTS hardware_profiles (fingerprint TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS model_profiles (profile_key TEXT PRIMARY KEY, model_name TEXT NOT NULL, model_digest TEXT NOT NULL, hardware_fingerprint TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_index USING fts5(id UNINDEXED, profile UNINDEXED, body, tokenize='unicode61');
    `);
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('journal') WHERE name='chat'").get()) {
      this.db.exec('ALTER TABLE journal ADD COLUMN chat TEXT');
    }
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('vectors') WHERE name='profile' AND pk>0").get()) {
      this.transaction(() => this.db.exec(`
        ALTER TABLE vectors RENAME TO vectors_legacy;
        CREATE TABLE vectors (id TEXT NOT NULL, profile TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(profile,id));
        INSERT INTO vectors (id,profile,model,data) SELECT id,profile,model,data FROM vectors_legacy;
        DROP TABLE vectors_legacy;
      `));
    }
    const profiles = this.list('profiles');
    if (!profiles.length) this.put('profiles', { id: randomUUID(), name: 'Основний профіль', created: Date.now() });
    const activeProfile = this.get<string>('activeProfile');
    const available = this.list('profiles');
    this.profile = available.find(profile => profile.id === activeProfile)?.id ?? available[0].id;
    if (activeProfile !== this.profile) this.set('activeProfile', this.profile);
    this.migrateSettings();
    this.migrateWorkspaces();
  }

  private fileSha256(filePath: string): string | null {
    try {
      const stat = lstatSync(filePath);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 12 * 1024 * 1024) return null;
      return createHash('sha256').update(readFileSync(filePath)).digest('hex');
    } catch {
      return null;
    }
  }

  private collectProfileAttachmentIndex() {
    const artifactIds = new Set(
      (this.db.prepare('SELECT id FROM image_artifacts WHERE profile=?').all(this.profile) as Array<{ id: string }>).map(row => row.id),
    );
    const messages = this.list('messages');
    const inlineImageHashes = new Map<string, Message[]>();
    for (const msg of messages) {
      if (!msg.images?.length) continue;
      for (const b64 of msg.images) {
        try {
          const digest = createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex');
          const list = inlineImageHashes.get(digest) ?? [];
          list.push(msg);
          inlineImageHashes.set(digest, list);
        } catch {
        }
      }
    }
    return {
      artifactIds,
      inlineImageHashes,
      messages,
      plans: this.list('plans'),
      chats: this.list('chats'),
      tasks: this.list('tasks'),
      revisions: this.list('revisions'),
    };
  }

  private inspectWorkspaceRecord(
    ws: Workspace,
    ctx: ReturnType<Store['collectProfileAttachmentIndex']>,
  ): {
    kind: LegacyWorkspaceClassification['kind'];
    referencedByActivePlan: boolean;
    referencedByChats: number;
    hasTaskGrant: boolean;
    hasRevisions: boolean;
    hasExplicitPermissions: boolean;
    sha256Match: string | null;
    matchedInlineMessages: Message[];
    matchedTextAttachment: boolean;
    reason: string;
  } {
    const referencedByActivePlan = ctx.plans.some(
      p => p.workspaceId === ws.id && ['planning', 'running', 'paused', 'verifying'].includes(p.status),
    );
    const referencedByChats = ctx.chats.filter(c => c.workspace === ws.id).length;
    const hasTaskGrant = ctx.tasks.some(t => t.grant?.workspace === ws.id);
    const hasRevisions = ctx.revisions.some(r => r.path.startsWith(ws.id + ':'));
    const hasExplicitPermissions = Boolean(
      ws.permissions || ws.background === 1 || ws.mode === 'write' || ws.mode === 'execute' || ws.mode === 'full',
    );

    if (ws.directory === 1 || ws.origin === 'folder') {
      return {
        kind: 'folder',
        referencedByActivePlan,
        referencedByChats,
        hasTaskGrant,
        hasRevisions,
        hasExplicitPermissions,
        sha256Match: null,
        matchedInlineMessages: [],
        matchedTextAttachment: false,
        reason: 'Робоча папка',
      };
    }

    const digest = this.fileSha256(ws.root);
    const matchedInArtifacts = Boolean(digest && ctx.artifactIds.has(digest));
    const matchedInlineMessages = digest ? (ctx.inlineImageHashes.get(digest) ?? []) : [];
    const matchedTextAttachment = ctx.messages.some(
      msg => msg.role === 'user' && (
        msg.content.includes('Вкладення ' + ws.name + '\n') ||
        msg.content.includes('Вкладення ' + ws.root + '\n')
      ),
    );
    const hasAttachmentEvidence = matchedInArtifacts || matchedInlineMessages.length > 0 || matchedTextAttachment;
    const canAutoClassifyAsAttachment =
      hasAttachmentEvidence &&
      ws.origin !== 'explicit_file' &&
      !referencedByActivePlan &&
      !hasTaskGrant &&
      !hasRevisions &&
      !hasExplicitPermissions &&
      (ws.mode === 'chat' || ws.mode === 'read');

    if (canAutoClassifyAsAttachment) {
      return {
        kind: 'attachment_artifact',
        referencedByActivePlan,
        referencedByChats,
        hasTaskGrant,
        hasRevisions,
        hasExplicitPermissions,
        sha256Match: digest,
        matchedInlineMessages,
        matchedTextAttachment,
        reason: matchedInArtifacts || matchedInlineMessages.length > 0
          ? 'Збігається SHA-256 із вкладенням чату'
          : 'Збігається з текстовим вкладенням у повідомленні чату',
      };
    }

    if (ws.origin === 'explicit_file' || hasTaskGrant || hasRevisions || hasExplicitPermissions) {
      return {
        kind: 'explicit_file',
        referencedByActivePlan,
        referencedByChats,
        hasTaskGrant,
        hasRevisions,
        hasExplicitPermissions,
        sha256Match: digest,
        matchedInlineMessages,
        matchedTextAttachment,
        reason: 'Явно дозволений файловий ресурс',
      };
    }

    return {
      kind: 'ambiguous',
      referencedByActivePlan,
      referencedByChats,
      hasTaskGrant,
      hasRevisions,
      hasExplicitPermissions,
      sha256Match: digest,
      matchedInlineMessages,
      matchedTextAttachment,
      reason: 'Походження файлового запису потребує ручної перевірки',
    };
  }

  migrateWorkspaces() {
    const savedProfile = this.profile;
    try {
      for (const profile of this.list('profiles')) {
        this.profile = profile.id;
        const ctx = this.collectProfileAttachmentIndex();
        for (const ws of this.list('workspaces')) {
          if (ws.origin === 'attachment_legacy') continue;
          if (ws.directory === 1) {
            if (!ws.origin) this.put('workspaces', { ...ws, origin: 'folder' });
            continue;
          }
          const inspected = this.inspectWorkspaceRecord(ws, ctx);
          if (inspected.kind === 'attachment_artifact') {
            this.transaction(() => {
              for (const msg of inspected.matchedInlineMessages) {
                if (!msg.attachments?.length && msg.images?.length && !this.find('chats', msg.chat)?.deleting) {
                  try {
                    const chatRow = this.find('chats', msg.chat);
                    if (chatRow && !chatRow.archived) {
                      const refs = this.attachImages(msg.chat, msg.images);
                      this.put('messages', { ...msg, attachments: refs });
                    }
                  } catch {
                  }
                }
              }
              this.put('workspaces', { ...ws, origin: 'attachment_legacy', background:0, mode:'chat', permissions:undefined });
              for (const chat of ctx.chats.filter(chat => chat.workspace === ws.id)) this.put('chats', {...chat,workspace:''});
              this.removeOrphanWorkspace(ws.id);
            });
          } else if ((!ws.origin || ws.origin === 'quarantine') && inspected.kind === 'explicit_file') {
            this.put('workspaces', { ...ws, origin: 'explicit_file' });
          } else if (!ws.origin && inspected.kind === 'ambiguous') {
            this.put('workspaces', { ...ws, origin: 'quarantine' });
          }
        }
        for (const project of this.list('projects')) {
          if (project.workspacePermissions) continue;
          const workspacePermissions = Object.fromEntries(project.workspaceIds.flatMap(id => {
            const workspace = this.find('workspaces', id);
            return workspace?.directory === 1 ? [[id, workspace.permissions ?? permissionsForMode(workspace.mode, true)]] : [];
          }));
          this.put('projects', {...project, workspacePermissions});
        }
      }
    } finally {
      this.profile = savedProfile;
    }
  }

  listVisibleWorkspaces(): Workspace[] {
    const linked = new Set([...this.list('projects').flatMap(project => project.workspaceIds), ...this.list('chats').map(chat => chat.workspace)]);
    return this.list('workspaces').filter(ws => ws.origin !== 'attachment_legacy' && ws.origin !== 'quarantine' &&
      (ws.origin !== 'project_folder' || linked.has(ws.id) || ws.background === 1));
  }

  removeOrphanProjectWorkspace(id: string) {
    const workspace = this.find('workspaces', id);
    if (workspace?.origin !== 'project_folder' || workspace.background) return;
    this.removeOrphanWorkspace(id);
  }

  private removeOrphanWorkspace(id: string) {
    if (this.list('projects').some(project => project.workspaceIds.includes(id)) || this.list('chats').some(chat => chat.workspace === id)) return;
    if (this.list('plans').some(plan => plan.workspaceId === id) || this.list('tasks').some(task => task.grant?.workspace === id)) return;
    if (this.list('skills').some(skill => skill.workspaceIds?.includes(id)) || this.list('revisions').some(revision => revision.path.startsWith(id + ':'))) return;
    this.remove('workspaces', id);
  }

  trackEditorDraft(chat: string, id: string, name: string, path?: string) {
    const key = JSON.stringify([this.profile,chat,id,name]);
    if (!path) { this.editorDrafts.delete(key); return; }
    if (!this.editorDrafts.has(key) && this.editorDrafts.size >= 500) throw new Error('Досягнуто межі відкритих редакторів із правками.');
    this.editorDrafts.set(key,{profile:this.profile,chat,path});
  }

  releaseEditorDrafts(chats?: string[]) {
    for (const [key, item] of this.editorDrafts) {
      if (item.profile === this.profile && (!chats || chats.includes(item.chat))) this.editorDrafts.delete(key);
    }
  }

  hasEditorDraft(path: string, childPaths = false) {
    return [...this.editorDrafts.values()].some(item => {
      if (item.profile !== this.profile) return false;
      const difference = relative(path, item.path);
      return !difference || (childPaths && difference !== '..' && !difference.startsWith('..' + sep) && !isAbsolute(difference));
    });
  }

  auditLegacyWorkspaces(): LegacyWorkspaceClassification[] {
    const ctx = this.collectProfileAttachmentIndex();
    return this.list('workspaces')
      .filter(ws => ws.origin !== 'attachment_legacy')
      .map(ws => {
        const inspected = this.inspectWorkspaceRecord(ws, ctx);
        return {
          workspaceId: ws.id,
          name: ws.name,
          root: ws.root,
          kind: inspected.kind,
          referencedByActivePlan: inspected.referencedByActivePlan,
          referencedByChats: inspected.referencedByChats,
          reason: inspected.reason,
        };
      });
  }

  hideLegacyAttachmentWorkspaces(ids: string[]): string[] {
    const hidden: string[] = [];
    const auditMap = new Map(this.auditLegacyWorkspaces().map(item => [item.workspaceId, item]));
    this.transaction(() => {
      for (const id of ids) {
        const ws = this.find('workspaces', id);
        const info = auditMap.get(id);
        if (!ws || !info) continue;
        if (info.referencedByActivePlan || info.referencedByChats || ws.directory === 1 || !['attachment_artifact','ambiguous'].includes(info.kind)) continue;
        this.put('workspaces', { ...ws, origin: 'attachment_legacy', mode:'chat', background:0, permissions:undefined });
        this.removeOrphanWorkspace(id);
        hidden.push(id);
      }
    });
    return hidden;
  }

  confirmExplicitFileWorkspaces(ids: string[]): string[] {
    const confirmed: string[] = [];
    this.transaction(() => {
      for (const id of ids) {
        const ws = this.find('workspaces', id);
        if (!ws || ws.directory === 1 || ws.origin === 'attachment_legacy') continue;
        this.put('workspaces', { ...ws, origin: 'explicit_file' });
        confirmed.push(id);
      }
    });
    return confirmed;
  }

  migrateSettings() {
    for (const profile of this.list('profiles')) {
      const key = 'settings:' + profile.id;
      const raw = this.get<Record<string, unknown>>(key);
      if (!raw) {
        this.set(key, settingsSchema.parse({ taskBudgetMode: 'adaptive', settingsSchemaVersion: 2 }));
        continue;
      }
      if (typeof raw.settingsSchemaVersion === 'number' && raw.settingsSchemaVersion >= 2) {
        continue;
      }
      const parsed = settingsSchema.parse(raw);
      const developerMode = raw.developerMode !== undefined
        ? parsed.developerMode
        : parsed.adaptiveMode === 'manual';
      this.set(key, {
        ...parsed,
        developerMode,
        settingsSchemaVersion: 2,
      });
    }
  }

  saveHardwareProfile(profile: HardwareProfile) {
    this.db.prepare(
      'INSERT INTO hardware_profiles VALUES (?,?,?) ON CONFLICT(fingerprint) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at',
    ).run(profile.fingerprint, JSON.stringify(profile), Date.now());
  }

  latestHardwareProfile(): HardwareProfile | undefined {
    const row = this.db.prepare('SELECT data FROM hardware_profiles ORDER BY updated_at DESC LIMIT 1').get() as Row | undefined;
    return row ? JSON.parse(row.data) as HardwareProfile : undefined;
  }

  saveModelProfile(profile: ModelPerformanceProfile) {
    const key = `${profile.modelName}::${profile.modelDigest}::${profile.hardwareFingerprint}`;
    this.db.prepare(
      'INSERT INTO model_profiles VALUES (?,?,?,?,?,?) ON CONFLICT(profile_key) DO UPDATE SET model_name=excluded.model_name, model_digest=excluded.model_digest, hardware_fingerprint=excluded.hardware_fingerprint, data=excluded.data, updated_at=excluded.updated_at',
    ).run(key, profile.modelName, profile.modelDigest, profile.hardwareFingerprint, JSON.stringify(profile), profile.updatedAt);
  }

  modelProfile(modelName: string, modelDigest: string, hardwareFingerprint: string): ModelPerformanceProfile | undefined {
    const key = `${modelName}::${modelDigest}::${hardwareFingerprint}`;
    const exact = this.db.prepare('SELECT data FROM model_profiles WHERE profile_key=?').get(key) as Row | undefined;
    if (exact) return JSON.parse(exact.data) as ModelPerformanceProfile;
    const fallback = this.db.prepare(
      'SELECT data FROM model_profiles WHERE model_name=? ORDER BY updated_at DESC LIMIT 1',
    ).get(modelName) as Row | undefined;
    return fallback ? JSON.parse(fallback.data) as ModelPerformanceProfile : undefined;
  }

  listModelProfiles(hardwareFingerprint?: string): ModelPerformanceProfile[] {
    const rows = (this.db.prepare('SELECT data FROM model_profiles ORDER BY updated_at DESC').all() as Row[])
      .map(row => JSON.parse(row.data) as ModelPerformanceProfile);
    if (!hardwareFingerprint) return rows;
    const latestByModel = new Map<string, ModelPerformanceProfile>();
    for (const row of rows) {
      const existing = latestByModel.get(row.modelName);
      if (!existing || (row.hardwareFingerprint === hardwareFingerprint && existing.hardwareFingerprint !== hardwareFingerprint)) {
        latestByModel.set(row.modelName, row);
      }
    }
    return [...latestByModel.values()];
  }

  assertChatOpen(id: string) {
    const chat = this.item('chats', id);
    if (chat.deleting) throw new Error('Триває очищення чату.');
    if (chat.archived) throw new Error('Спочатку відновіть чат з архіву.');
    return chat;
  }

  get<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT data FROM preferences WHERE key=?').get(key) as Row | undefined;
    return row ? JSON.parse(row.data) as T : undefined;
  }

  set(key: string, value: unknown) {
    this.db.prepare('INSERT INTO preferences VALUES (?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').run(key, JSON.stringify(value));
  }

  transaction<T>(run: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  settings(value?: Settings) {
    const key = 'settings:' + this.profile;
    if (value) this.set(key, { ...value, settingsSchemaVersion: 2 });
    return settingsSchema.parse(this.get<unknown>(key) ?? {});
  }

  attachImages(chat:string, images:string[]): ImageAttachment[] {
    if (!images.length) return [];
    this.assertChatOpen(chat);
    const artifact = this.db.prepare('INSERT OR IGNORE INTO image_artifacts VALUES (?,?,?)');
    const attachment = this.db.prepare('INSERT INTO image_attachments VALUES (?,?,?,?)');
    return images.map(image => {
      const bytes = Buffer.from(image,'base64');
      const artifactId = createHash('sha256').update(bytes).digest('hex');
      const attachmentId = randomUUID();
      artifact.run(this.profile,artifactId,bytes);
      attachment.run(this.profile,chat,attachmentId,artifactId);
      return {attachmentId,artifactId};
    });
  }

  attachedImages(chat:string, refs:ImageAttachment[]): string[] {
    if (!refs.length) return [];
    const query = this.db.prepare('SELECT bytes FROM image_attachments a JOIN image_artifacts b ON b.profile=a.profile AND b.id=a.artifact WHERE a.profile=? AND a.chat=? AND a.id=? AND a.artifact=?');
    return refs.map(ref => {
      const row = query.get(this.profile,chat,ref.attachmentId,ref.artifactId) as {bytes:Uint8Array} | undefined;
      if (!row) throw new Error('Графічне вкладення недоступне в цьому чаті.');
      return Buffer.from(row.bytes).toString('base64');
    });
  }

  hasImageAttachments(chat:string) {
    return Boolean(this.db.prepare('SELECT 1 FROM image_attachments WHERE profile=? AND chat=? LIMIT 1').get(this.profile,chat));
  }

  hasChatAttachment(chat: string, ref: ImageAttachment): boolean {
    return Boolean(
      this.db.prepare(
        'SELECT 1 FROM image_attachments a JOIN image_artifacts b ON b.profile=a.profile AND b.id=a.artifact WHERE a.profile=? AND a.chat=? AND a.id=? AND a.artifact=? LIMIT 1',
      ).get(this.profile, chat, ref.attachmentId, ref.artifactId),
    );
  }

  attachedImage(chat:string, attachmentId:string): string {
    const row = this.db.prepare('SELECT artifact FROM image_attachments WHERE profile=? AND chat=? AND id=?').get(this.profile,chat,attachmentId) as {artifact:string} | undefined;
    if (!row) throw new Error('Графічне вкладення недоступне в цьому чаті.');
    return this.attachedImages(chat,[{attachmentId,artifactId:row.artifact}])[0];
  }

  put<K extends keyof Tables>(kind: K, item: Tables[K]) {
    this.db.prepare('INSERT INTO records VALUES (?,?,?,?) ON CONFLICT(kind,profile,id) DO UPDATE SET data=excluded.data').run(kind, kind === 'profiles' ? '' : this.profile, item.id, JSON.stringify(item));
    return item;
  }

  list<K extends keyof Tables>(kind: K): Tables[K][] {
    return (this.db.prepare('SELECT data FROM records WHERE kind=? AND profile=? ORDER BY rowid DESC').all(kind, kind === 'profiles' ? '' : this.profile) as Row[])
      .map(row => JSON.parse(row.data) as Tables[K]);
  }

  find<K extends keyof Tables>(kind: K, id: string): Tables[K] | undefined {
    const row = this.db.prepare('SELECT data FROM records WHERE kind=? AND profile=? AND id=?').get(kind, kind === 'profiles' ? '' : this.profile, id) as Row | undefined;
    return row ? JSON.parse(row.data) as Tables[K] : undefined;
  }

  item<K extends keyof Tables>(kind: K, id: string): Tables[K] {
    const record = this.find(kind, id);
    if (!record) throw new Error('Запис недоступний у цьому профілі.');
    return record;
  }

  remove<K extends keyof Tables>(kind: K, id: string) {
    this.db.prepare('DELETE FROM records WHERE kind=? AND profile=? AND id=?').run(kind, kind === 'profiles' ? '' : this.profile, id);
  }

  log(kind: string, detail: unknown) {
    this.db.prepare('INSERT INTO journal(profile,kind,body,created,chat) VALUES (?,?,?,?,?)').run(this.profile, kind, JSON.stringify(detail), Date.now(), this.journalScope.getStore() ?? null);
  }

  journal(limit = -1): Audit[] {
    return this.db.prepare('SELECT id,kind,body,created,chat FROM journal WHERE profile=? ORDER BY id DESC LIMIT ?').all(this.profile, limit) as unknown as Audit[];
  }

  addMemory(value: Memory) {
    this.transaction(() => this.replaceMemory(value));
  }

  replaceMemory(value: Memory) {
    this.put('memory', value);
    this.purgeMemoryIndexes(value.id);
    if (usableMemory(value)) this.db.prepare('INSERT INTO memory_index(id,profile,body) VALUES (?,?,?)').run(value.id, this.profile, value.text + ' ' + value.tags);
  }

  memoryRecords() {
    return this.list('memory').map(memory => {
      const sources = memorySources(this, memory);
      return { ...memory, sources, provenance: memory.provenance ?? (sources.length ? 'known' : 'legacy') } satisfies Memory;
    });
  }

  purgeMemoryIndexes(id: string) {
    this.db.prepare('DELETE FROM memory_index WHERE id=? AND profile=?').run(id, this.profile);
    this.db.prepare('DELETE FROM vectors WHERE id=? AND profile=?').run(id, this.profile);
  }

  removeMemory(id: string) {
    this.remove('memory', id);
    this.purgeMemoryIndexes(id);
  }

  deleteMemory(id: string) {
    this.transaction(() => {
      this.removeMemory(id);
    });
  }

  lexical(query: string): string[] {
    const terms = [...new Set(query.match(/[\p{L}\p{N}]+/gu) ?? [])].filter(term => term.length > 2).slice(0, 20);
    if (!terms.length) return [];
    return (this.db.prepare('SELECT id FROM memory_index WHERE memory_index MATCH ? AND profile=? ORDER BY rank LIMIT 80').all(terms.map(term => '"' + term + '"*').join(' OR '), this.profile) as { id: string }[]).map(row => row.id);
  }

  vector(id: string, model: string, value: number[]) {
    this.db.prepare('INSERT OR REPLACE INTO vectors VALUES (?,?,?,?)').run(id, this.profile, model, JSON.stringify(value));
  }

  vectors(model: string) {
    return this.db.prepare('SELECT id,data FROM vectors WHERE profile=? AND model=?').all(this.profile, model) as { id: string; data: string }[];
  }
}

