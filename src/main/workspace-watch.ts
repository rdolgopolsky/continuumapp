import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { isBlockedSegment } from './workspaces';

type Watch = {observer:FSWatcher; version:number; touched:number; debounce?:ReturnType<typeof setTimeout>};

export class WorkspaceWatch {
  private readonly directories = new Map<string, Watch>();
  private readonly timer = setInterval(() => {
    for (const [path, item] of this.directories) if (Date.now() - item.touched > 12_000) this.remove(path);
  }, 4000).unref();

  version(path: string): number | null {
    let item = this.directories.get(path);
    if (!item) {
      if (this.directories.size >= 6) return null;
      try {
        const observer = watch(path, {persistent:false}, (_event, filename) => {
          if (!item || (filename && filename.split(/[\\/]/u).some(isBlockedSegment))) return;
          clearTimeout(item.debounce);
          const entry = item;
          item.debounce = setTimeout(() => {entry.version++;}, 100).unref();
        });
        observer.on('error', () => this.remove(path));
        item = {observer, version:Date.now(), touched:Date.now()};
        this.directories.set(path,item);
      } catch { return null; }
    }
    item.touched = Date.now();
    return item.version;
  }

  clear() {
    for (const path of this.directories.keys()) this.remove(path);
  }

  close() {
    clearInterval(this.timer);
    this.clear();
  }

  private remove(path: string) {
    const item = this.directories.get(path);
    if (!item) return;
    item.observer.close();
    clearTimeout(item.debounce);
    this.directories.delete(path);
  }
}
