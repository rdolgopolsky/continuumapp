import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Store } from '../src/main/database';
import { pickWorkspace } from '../src/main/workspaces';

export function isolatedWorkspace(model = 'qwen3.5:9b') {
  const base = resolve('continuum-test-data');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'isolated-'));
  const profile = join(root, 'profile');
  const files = join(root, 'materials');
  mkdirSync(profile);
  mkdirSync(files);
  const chat = randomUUID();
  const title = 'Ізольована перевірка';
  const code = 'PORT-' + randomUUID().slice(0, 6).toUpperCase();
  const lines = Array<string>(372).fill('Дощ шумів над берегом. Ліхтарі світили крізь туман. Хвилі відступали.');
  lines[0] = '# Щоденник експедиції · ПОЧАТОК';
  lines[185] = 'Керівниця експедиції — Леся. Тарас працює на маяку.';
  lines[371] = 'КІНЕЦЬ · Експедиція повернулася.';
  const spare = 27828 - lines.join('\n').length;
  const story = lines.map((line, i) => i > 0 && i <= Math.floor(spare / 6) ? line + ' Тихо.' : line).join('\n');
  const original = story.replace('ПОЧАТОК', 'ПОЧАТОК' + ' '.repeat(spare % 6));
  for (const folder of ['stories/TDR-001', 'stories/TDR-002', 'stories/TDR-003', 'archive/TDR-003/experimental-v02']) {
    const path = join(files, folder);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'STORY_UA.md'), folder === 'stories/TDR-003' ? original : 'Інша версія ' + folder);
    writeFileSync(join(path, 'STORY_EN.md'), 'Another version ' + folder);
  }
  writeFileSync(join(files, 'report.md'), 'Звіт зміни. Код рейсу — ' + code + '.\n');
  writeFileSync(join(files, 'route.ts'), 'export const stationName = "SkyHarbor";\n');
  writeFileSync(join(files, 'events.log'), '09:12 status=READY\n09:17 fault=COOLING_LOSS\n');
  writeFileSync(join(files, 'narrative.md'), 'Я ніс ліхтар. Остап чекав на мене біля брами.\n' +
    '— Заходь, Назаре, — сказав він мені.\nЯ переступив поріг і почав свою розповідь.');
  const store = new Store(join(profile, 'continuum.sqlite'));
  try {
    store.settings({ ...store.settings(), model, adaptiveMode: 'manual', context: 4096, tokens: 512,
      autonomous: false, autoStart: false, tray: false, notifications: false, temperature: 0 });
    const workspace = store.put('workspaces', pickWorkspace(files));
    store.put('chats', { id: chat, workspace: workspace.id, title, autonomous: 0, unread: 0, created: Date.now() });
  } finally {
    store.db.close();
  }
  return { profile, files, chat, title, code, story: original };
}
