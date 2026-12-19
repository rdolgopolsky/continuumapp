import { createHash } from 'node:crypto';
import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import type { AgentRun, Workspace } from '../contracts';
import { fileHash, hasPermission, projectPath, redactSecrets, searchWithLines, tree, workspaceRelativePath } from './workspaces';

type State = NonNullable<AgentRun['sourceDelivery']>;
const textFile = /\.(?:mdx?|markdown|txt|log|jsonl?|ya?ml|xml|csv|tsv|ini|cfg|conf|toml|html?|css|scss|[cm]?[jt]sx?|py|rb|go|rs|java|cpp|c|h|cs|sh|ps1|sql|vue|svelte|svg|rst)$/iu;
const filename = /(?:^|[\s"'«( \x60])((?:[a-z]:)?[^\s"'«»<>?\x60,;]*\.[\p{L}\d]{1,12})(?=$|[\s"'»),;.!?\x60])/giu;

export function resultQuery(prompt: string) {
  const search = /^(?:покажи|виведи|show)\s+(?:результати пошуку|search results)(?:\s+для)?\s*["«]([^"»\r\n]{1,150})["»][.!?]?$/iu.exec(prompt.trim());
  if (search) return { tool: 'workspace_search', query: search[1] } as const;
  if (/^(?:покажи|виведи|show)\s+(?:список файлів|вміст папки|file list)(?:\s+["«]([^"»\r\n]+)["»])?[.!?]?$/iu.test(prompt.trim())) {
    return { tool: 'workspace_list', query: prompt.match(/["«]([^"»]+)["»]/u)?.[1] ?? '' } as const;
  }
  return undefined;
}

export function toolText(space: Workspace, query: NonNullable<ReturnType<typeof resultQuery>>) {
  const entries = query.tool === 'workspace_list' ? tree(space, query.query) : searchWithLines(space, query.query);
  if (query.tool === 'workspace_list' && entries.length >= 500) throw new Error('Список може бути неповним. Вкажіть меншу папку.');
  const content = JSON.stringify(entries, null, 2);
  if (content.length > 1048576 || redactSecrets(content) !== content) throw new Error('Результат завеликий або містить захищені дані. Звузьте запит.');
  return content;
}

export function directIntent(prompt: string) {
  if (resultQuery(prompt)) return true;
  if (/\b(?:process_(?:start|stop|list)|terminal_run|browser_(?:inspect|tab)|workspace_(?:create_file|write|apply_patch|move|delete)|skill_run_script)\b/iu.test(prompt) &&
      /(?:виконай|запусти|протестуй|відкрий|перевір|використай|зупини|\b(?:execute|run|start|stop|inspect|test|use)\b)/iu.test(prompt)) return false;
  if (/переказ|перекажи|резюм|підсум|поясн|проаналіз|виправ|перевір|назви|знайди значення|витягни|extract|report the|identify|запусти|онови|зміни|редагу|напиши|переклади|створи|порівня|згенер|скороти|summari[sz]|explain|fix\b|edit\b|translate\b|write\b|create\b|compare\b/iu.test(prompt)) return false;
  if (/(?:перші|останні|рядки|рядків|фрагмент|уривок|lines?\s+\d|excerpt)/iu.test(prompt)) return false;
  const display = /покаж|вивед|вивест|видай|видат|навед|скопію|прочита[йт]|надай|відобраз|відкрий|(?<![\p{L}\p{N}_])дай(?=\s|$)|display|show|print|paste|give me|\b(?:cat|read|output|return)\s/iu.test(prompt);
  return display && (/вміст|файл|текст|версі[юяї]|історі|переклад|документ|оригінал|вихідний код|конфігурац|(?<![\p{L}\p{N}_])лог(?:и|у)?(?![\p{L}\p{N}_])|журнал|звіт|результати тест|contents?|source code|document|file|translation|story|test results|\blog\b|config|дослівн|verbatim/iu.test(prompt) || namedPaths(prompt).length > 0);
}

export function needsNewAction(prompt: string) {
  if (prompt.length > 160 || namedPaths(prompt).length || /[$@/\\]|https?:|\n/iu.test(prompt)) return true;
  return /(?:^|[^\p{L}])(?:хто|що|де|коли|скільки|звідки|як[аиуійе]|який|якої|яких|чи є|поясни|розкажи|перекажи|підсумуй|резюмуй|скороти|переклади|порівняй|знайди|пошукай|шукай|перечитай|читай|покажи|виведи|відкрий|відобрази|процитуй|порахуй|полічи|перевір|збережи|запиши|заміни|скопіюй|видали|перемісти|зміни|виправ|повтори|продовжуй|зроби|виконай|дай|треба|потрібно|хочу|можеш|who|what|where|when|which|how|find|search|open|count|show|translate|summari[sz]e|explain|save|delete|copy|remove|repeat|continue)(?!\p{L})/iu.test(prompt)
    || /(?:файл|папк|ряд[ко]|розділ|абзац|цитат|переклад|персонаж|геро[йяї]|кінцівк|зміст|фінал|спогад|пам’ят|історі|character|story|сюжет|документ|сторінк|file|folder|document|chapter|paragraph)/iu.test(prompt);
}

export function namedPaths(prompt: string) {
  const quoted = [...prompt.matchAll(/["«\x60]([^"»\x60\r\n]+?\.[\p{L}\d]{1,12})["»\x60]/gu)].map(m => m[1]);
  const plain = [...prompt.replace(/["«\x60][^"»\x60\r\n]+["»\x60]/gu, ' ').matchAll(filename)].map(m => m[1]);
  return [...new Set([...quoted, ...plain].map(path => path.replaceAll('\\', '/')))];
}

export class DocumentChoice extends Error {}

const archiveFolder = /^(?:archive[ds]?|архів(?:и)?)(?:$|[ _-])/iu;
const canonicalNumber = (value: string) => value.replace(/^0+(?=\d)/u, '');

const numberedDocument = /(^|[^\p{L}\d])((?:історі[яюї]|оповідання|розділ|епізод|документ|story|chapter|episode|document|№|#)\s*(?:№|#|номер|no\.?)?\s*)(\d+)(?![\p{L}\d])/giu;

function documentNumbers(prompt: string) {
  return [...new Set([...prompt.matchAll(numberedDocument)].map(m => canonicalNumber(m[3])))];
}

export function clarifyDocument(prompt: string, answer: string) {
  const number = /^(?:№|#)?\s*(\d+)[.!]?$/u.exec(answer.trim());
  const id = /^\p{L}+[-_]\d+$/u.test(answer.trim());
  if (!id && !number) return undefined;
  const base = prompt.replace(numberedDocument, '$1$2').replace(/\b[a-z]+[-_]\d+\b/giu, '');
  return base + ' ' + (number ? '№' + number[1] : answer.trim());
}

function matchesNumber(path: string, number: string) {
  const parts = path.replace(/\.[^.\/]+$/u, '').split('/');
  return parts.some(part => {
    const match = /^(?:(?!v(?:ersion)?[-_ ]?\d|experimental[-_])\p{L}+[-_ ]+)?(\d+)(?=$|[-_ ]+\p{L})/iu.exec(part);
    return match && canonicalNumber(match[1]) === number;
  });
}

export function resolveDocument(space: Workspace, prompt: string, recent?: string) {
  if (!hasPermission(space, 'read')) throw new Error('Немає дозволу на читання. Надайте доступ до документа.');
  const names = namedPaths(prompt);
  if (names.length > 1) throw new DocumentChoice('Який файл показати? Вкажіть один шлях.');
  const name = names[0];
  if (name && /^(?:https?:|file:)/iu.test(name)) throw new Error('Вкажіть файл робочого простору.');
  if (name) workspaceRelativePath(space, name);
  const numbers = documentNumbers(prompt);
  if (!space.directory) {
    if (!name && numbers.length && (numbers.length !== 1 || !matchesNumber(space.name, numbers[0]))) throw new DocumentChoice('Уточніть назву доступного документа.');
    if (name && name !== space.name) throw new Error('Доступ є лише до вибраного файлу.');
    return '';
  }
  if (name?.includes('/')) return workspaceRelativePath(space, name);
  if (numbers.length > 1) throw new DocumentChoice('Який файл показати? Вкажіть один номер або шлях.');
  if (recent && !name && !numbers.length && /цей файл|цей документ|його вміст|цей текст|this file/iu.test(prompt)) return recent;
  if (!hasPermission(space, 'search')) {
    if (name) return workspaceRelativePath(space, name);
    throw new Error('Пошук заборонено. Уточніть відносний шлях до документа.');
  }
  const folders = [''];
  const deadline = Date.now() + 10000;
  let paths: string[] = [];
  const tooMany = 'Забагато файлів для однозначного пошуку. Уточніть папку або шлях.';
  for (let i = 0; i < folders.length; i++) {
    if (Date.now() > deadline || i >= 256 || paths.length > 10000) throw new Error(tooMany);
    const entries = tree(space, folders[i]);
    if (entries.length >= 500) throw new Error(tooMany);
    for (const item of entries) {
      if (item.directory) folders.push(item.path);
      else if (name ? item.name.toLowerCase() === name.toLowerCase() : textFile.test(item.name)) paths.push(item.path);
    }
  }
  if (!name) {
    const lang = /україн|ukrainian/iu.test(prompt) ? /(?:^|[./_-])(?:ua|uk|ukr|ukrainian|україн[^./]*)(?=[./_-]|$)/iu
      : /англій|english/iu.test(prompt) ? /(?:^|[./_-])(?:en|eng|english|англій[^./]*)(?=[./_-]|$)/iu : undefined;
    if (lang) paths = paths.filter(p => lang.test(p));
    const kind = /результати тест|test results|звіт/iu.test(prompt) ? /report|звіт|результат|results/iu
      : /(?:лог|журнал|\blog\b)/iu.test(prompt) ? /log|журнал/iu
      : /конфіг|config/iu.test(prompt) ? /config|settings|\.ini$|\.conf$|\.toml$|\.cfg$/iu
      : /код|source code/iu.test(prompt) ? /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|cpp|c|h|cs|sh|ps1|sql|vue|svelte)$/iu
      : /історі|story|переклад|translation/iu.test(prompt) ? /story|stories|історі|переклад|translation/iu : undefined;
    if (kind) {
      const matches = paths.filter(p => kind.test(p));
      paths = matches;
    }
  }
  const tokens = new Set(prompt.toLowerCase().split(/[^\p{L}\d_-]+/u));
  const ids = [...tokens].filter(token => /^\p{L}+[-_]\d+$/u.test(token));
  const requestedNumber = numbers[0];
  if (requestedNumber) paths = paths.filter(path => matchesNumber(path, requestedNumber));
  if (ids.length && !name) {
    paths = paths.filter(path => path.toLowerCase().split('/').some(part => ids.includes(part.replace(/\.[^.]+$/u, ''))));
  }
  const archived = (path: string) => path.split('/').slice(0, -1).some(folder => archiveFolder.test(folder));
  const wantsArchive = /(?:^|[^\p{L}])(?:архів|archive)/iu.test(prompt) && !/без архів|не з архів|без урахування архів/iu.test(prompt);
  if (wantsArchive) paths = paths.filter(archived);
  else if (paths.some(path => !archived(path))) paths = paths.filter(path => !archived(path));
  else if (paths.length) throw new DocumentChoice('Є лише архівні версії. Який файл показати? ' + paths.slice(0, 6).join(', '));
  if (paths.length > 1) {
    const specified = paths.filter(path => path.toLowerCase().split('/').slice(0, -1).some(folder => folder.length >= 3 && tokens.has(folder)));
    if (specified.length === 1) return specified[0];
    if (!specified.length && !requestedNumber && !ids.length && recent && paths.includes(recent)) return recent;
    throw new DocumentChoice('Який файл показати? Вкажіть номер або шлях. ' + (specified.length ? specified : paths).slice(0, 6).join(', '));
  }
  if (!paths.length && (requestedNumber || ids.length)) throw new DocumentChoice('Документ із таким номером не знайдено. Уточніть номер або шлях.');
  if (!paths.length) throw new Error('Не знайдено відповідного документа. Перевірте назву або вкажіть шлях у просторі.');
  return paths[0];
}

const changed = 'Джерело змінилося. Запитайте актуальну версію повторно.';

export async function readDocument(authorize: () => Workspace, path: string, state: State,
  checkpoint: () => void, signal: AbortSignal) {
  const live = () => {
    signal.throwIfAborted();
    return projectPath(authorize(), path, 'read');
  };
  const revision = () => {
    const stat = lstatSync(live(), { bigint: true });
    if (!stat.isFile() || stat.size > 1048576n) throw new Error('Потрібен текстовий файл до 1 МіБ. Виберіть менший документ.');
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
  };
  const initial = revision();
  if (state.revision && state.revision !== initial) throw new Error(changed);
  state.revision = initial;
  const fd = openSync(live(), 'r');
  let text = '';
  try {
    const opened = fstatSync(fd, { bigint: true });
    if ([opened.dev, opened.ino, opened.size, opened.mtimeNs, opened.ctimeNs].join(':') !== initial) throw new Error(changed);
    const size = Number(opened.size);
    const digest = createHash('sha256');
    state.totalBytes = size;
    state.offset ??= 0;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const chunk = Buffer.alloc(16384);
    let offset = 0;
    const resume = state.offset;
    if (resume > size) throw new Error(changed);
    while (offset < size) {
      if (revision() !== initial) throw new Error(changed);
      const length = Math.min(chunk.length, (offset < resume ? resume : size) - offset);
      const count = readSync(fd, chunk, 0, length, offset);
      if (!count) throw new Error(changed);
      const bytes = chunk.subarray(0, count);
      if (bytes.includes(0)) throw new Error('Бінарний файл. Виберіть текстовий документ UTF-8.');
      offset += count;
      const part = decoder.decode(bytes, { stream: offset < size });
      text += part;
      digest.update(part);
      if (offset < resume) continue;
      if (offset === resume && digest.copy().digest('hex') !== state.prefixHash) throw new Error(changed);
      state.offset = offset;
      state.end = text.length;
      state.prefixHash = digest.copy().digest('hex');
      checkpoint();
      await setImmediate();
    }
  } finally {
    closeSync(fd);
  }
  if (revision() !== initial) throw new Error(changed);
  if (redactSecrets(text) !== text) throw new Error('Виявлено захищені дані. Виберіть копію без секретів.');
  state.hash = state.prefixHash ?? fileHash(text);
  state.end = text.length;
  return text;
}
