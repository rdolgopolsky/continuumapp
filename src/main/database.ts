import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { settingsSchema } from '../contracts';
import type { AgentRun, Audit, Chat, ExecutionPlan, Memory, Message, Profile, Revision, Settings, Task, Workspace } from '../contracts';

type Tables = { chats: Chat; messages: Message; workspaces: Workspace; tasks: Task; memory: Memory; revisions: Revision; profiles: Profile; runs: AgentRun; plans: ExecutionPlan };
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

