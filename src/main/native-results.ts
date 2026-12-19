import type { Message, Workspace } from '../contracts';
import { DocumentChoice, namedPaths, resolveDocument } from './direct-delivery';
import { gitChanges } from './file-review';
import { computeLineDiff, fileHash, hasPermission, projectPath, readText, redactSecrets } from './workspaces';

export function nativeIntent(input: string) {
  const text = input.trim();
  if (/^(?:(?:покажи|виведи|show) )?(?:git status|стан git|статус git)[.!?]?$/iu.test(text)) return 'git';
  if (/^(?:покажи|повтори|відкрий|show) (?:останній )?(?:збережений результат|знімок|snapshot|saved result)[.!?]?$/iu.test(text)) return 'snapshot';
  if (/^(?:порахуй|полічи|скільки|count|how many)\s+(?:кількість\s+)?(?:слова|слів|рядки|рядків|символи|символів|знаків|байтів|words|lines|characters|bytes)(?:\s|[?.!]|$)/iu.test(text)) return 'count';
  if (/^(?:покажи (?:різницю|diff)|diff|порівняй файли|compare files)\s/iu.test(text) && !/поясни|аналіз|explain|summary/iu.test(text)) return 'diff';
  return undefined;
}

export function textCounts(a:string) {
  let words=0;
  for (const piece of new Intl.Segmenter('uk', { granularity:'word' }).segment(a)) if (piece.isWordLike) words++;
  const lines=a ? a.split(/\r\n?|\n/u).length-Number(/[\r\n]$/u.test(a)) : 0;
  return {words,lines,unicode:Array.from(a).length,bytes:Buffer.byteLength(a)};
}

export function nativeResult(space: Workspace, prompt: string, recent?: string, saved?: Message) {
  const kind = nativeIntent(prompt);
  const sources: { path: string; hash: string; ranges: Array<[number, number]> }[] = [];
  if (kind === 'git') {
    if (!hasPermission(space, 'git')) throw new Error('Потрібен дозвіл Git.');
    const changes = gitChanges(space);
    if (changes && changes.length >= 500) throw new Error('Забагато змін Git для повного списку.');
    if (!changes) throw new Error('Немає доступного репозиторію Git.');
    return { label: 'Стан Git · доступні зміни', content: JSON.stringify(changes, null, 2), sources };
  }
  if (kind === 'snapshot') {
    if (!saved?.document || saved.document.workspace !== space.id || saved.partial || saved.revokedContext ||
        fileHash(saved.content) !== saved.document.hash) throw new Error('Немає підтвердженого знімка в цьому чаті.');
    if (saved.document.tool === 'native' && saved.document.path.startsWith('Знімок ·')) throw new Error('Відкрийте вихідний результат перед повторним запитом.');
    if (saved.document.tool === 'workspace_read') projectPath(space, saved.document.path, 'read');
    if (saved.document.tool === 'workspace_search' && !hasPermission(space, 'search')) throw new Error('Пошук заборонено.');
    if (saved.document.tool === 'native' && saved.document.path.startsWith('Стан Git') && !hasPermission(space, 'git')) throw new Error('Потрібен дозвіл Git.');
    return { label: 'Знімок · ' + saved.document.path + ' · SHA-256 ' + saved.document.hash, content: saved.content, sources, original: saved.id };
  }
  const paths = namedPaths(prompt);
  if (kind === 'count' && !paths.length && recent != null && /(?:цьому файлі|ньому|цьому документі|this file)/iu.test(prompt)) paths.push(recent);
  if (paths.length !== (kind === 'diff' ? 2 : 1)) throw new DocumentChoice(kind === 'diff' ? 'Уточніть два шляхи для порівняння.' : 'Який файл порахувати? Уточніть шлях.');
  const texts = paths.map(name => {
    const path = name ? resolveDocument(space, '«' + name + '»') : '';
    const text = readText(projectPath(space, path, 'read'));
    if (redactSecrets(text) !== text) throw new Error('Матеріал містить захищені дані.');
    sources.push({ path, hash: fileHash(text), ranges: [[0, text.length]] });
    return text;
  });
  const [a, b] = texts;
  if (kind === 'count') {
    const {words,lines,unicode,bytes}=textCounts(a);
    return { label: 'Підрахунок · ' + paths[0], content: ['Слів — ' + words, 'Рядків — ' + lines,
      'Символів Unicode — ' + unicode, 'Байтів тексту UTF-8 — ' + bytes,
      'SHA-256 тексту — ' + sources[0].hash].join('\n'), sources };
  }
  const diff = computeLineDiff(a, b);
  if (diff.added + diff.removed > 120 || a.split('\n').length * b.split('\n').length > 360000 && Math.max(diff.added, diff.removed) > 60)
    throw new Error('Забагато відмінностей для повного показу. Виберіть менші файли.');
  return { label: 'Різниця · ' + paths.join(' → '), sources,
    content: a === b ? 'Тексти однакові.' : diff.unified || 'Відрізняються кінці рядків.' };
}
