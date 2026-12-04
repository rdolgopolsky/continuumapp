import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { settingsSchema } from '../contracts';
import type { AgentRun, Audit, Chat, ExecutionPlan, Memory, Message, Profile, Revision, Settings, SkillProposal, SkillRecord, SkillRevision, Task, Workspace } from '../contracts';
import type { ImageAttachment } from '../contracts';

type Tables = { chats: Chat; messages: Message; workspaces: Workspace; tasks: Task; memory: Memory; revisions: Revision; profiles: Profile; runs: AgentRun; plans: ExecutionPlan; skills: SkillRecord; skillRevisions: SkillRevision; skillProposals: SkillProposal };
type Row = { data: string };

export class Store {
  readonly db: DatabaseSync;
  profile: string;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, profile TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,profile,id));
      CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, profile TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS vectors (id TEXT PRIMARY KEY, profile TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS image_artifacts (profile TEXT NOT NULL, id TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(profile,id));
      CREATE TABLE IF NOT EXISTS image_attachments (profile TEXT NOT NULL, chat TEXT NOT NULL, id TEXT NOT NULL, artifact TEXT NOT NULL, PRIMARY KEY(profile,id), FOREIGN KEY(profile,artifact) REFERENCES image_artifacts(profile,id));
      CREATE INDEX IF NOT EXISTS image_attachments_chat ON image_attachments(profile,chat);
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_index USING fts5(id UNINDEXED, profile UNINDEXED, body, tokenize='unicode61');
    `);
    const profiles = this.list('profiles');
    if (!profiles.length) this.put('profiles', { id: randomUUID(), name: 'Основний профіль', created: Date.now() });
    this.profile = this.get<string>('activeProfile') ?? this.list('profiles')[0].id;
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
    if (value) this.set(key, value);
    return settingsSchema.parse(this.get<unknown>(key) ?? {});
  }

  attachImages(chat:string, images:string[]): ImageAttachment[] {
    if (!images.length) return [];
    this.item('chats',chat);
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

  item<K extends keyof Tables>(kind: K, id: string): Tables[K] {
    const row = this.db.prepare('SELECT data FROM records WHERE kind=? AND profile=? AND id=?').get(kind, kind === 'profiles' ? '' : this.profile, id) as Row | undefined;
    if (!row) throw new Error('Запис недоступний у цьому профілі.');
    return JSON.parse(row.data) as Tables[K];
  }

  remove<K extends keyof Tables>(kind: K, id: string) {
    this.db.prepare('DELETE FROM records WHERE kind=? AND profile=? AND id=?').run(kind, kind === 'profiles' ? '' : this.profile, id);
  }

  log(kind: string, detail: unknown) {
    this.db.prepare('INSERT INTO journal(profile,kind,body,created) VALUES (?,?,?,?)').run(this.profile, kind, JSON.stringify(detail), Date.now());
  }

  journal(limit = -1): Audit[] {
    return this.db.prepare('SELECT id,kind,body,created FROM journal WHERE profile=? ORDER BY id DESC LIMIT ?').all(this.profile, limit) as unknown as Audit[];
  }

  addMemory(value: Memory) {
    this.transaction(() => {
      this.put('memory', value);
      this.db.prepare('DELETE FROM memory_index WHERE id=? AND profile=?').run(value.id, this.profile);
      this.db.prepare('INSERT INTO memory_index(id,profile,body) VALUES (?,?,?)').run(value.id, this.profile, value.text + ' ' + value.tags);
    });
  }

  deleteMemory(id: string) {
    this.transaction(() => {
      this.db.prepare("DELETE FROM records WHERE kind='memory' AND profile=? AND id=?").run(this.profile, id);
      this.db.prepare('DELETE FROM memory_index WHERE id=? AND profile=?').run(id, this.profile);
      this.db.prepare('DELETE FROM vectors WHERE id=? AND profile=?').run(id, this.profile);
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

