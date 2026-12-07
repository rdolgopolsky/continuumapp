import { useEffect, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { permissionsForMode } from '../contracts';
import type {
  Chat,
  ChatMemoryPolicy,
  ChatPermissionPreset,
  Continuum,
  ProjectMemoryScope,
  State,
  Workspace,
  WorkspacePermissionKey,
  WorkspacePermissions,
} from '../contracts';

export const permissionLabels: Array<[WorkspacePermissionKey, string, boolean]> = [
  ['read', 'Читання файлів', false],
  ['search', 'Пошук файлів', false],
  ['create', 'Створення файлів', false],
  ['edit', 'Редагування файлів', false],
  ['mkdir', 'Створення папок', true],
  ['move', 'Переміщення та перейменування', true],
  ['delete', 'Видалення файлів', true],
  ['terminal', 'Виконання локальних команд', true],
  ['git', 'Робота з Git', true],
  ['install', 'Встановлення залежностей', true],
  ['devServer', 'Запуск development-серверів', true],
  ['testBuild', 'Запуск тестів і збірок', true],
  ['network', 'Дозволені мережеві ресурси', false],
];

export const chatPresetLabels: Record<ChatPermissionPreset, string> = {
  none: 'Без доступу до простору',
  read_only: 'Лише читання',
  ask: 'З запитом підтвердження',
  full: 'Повний доступ простору',
  custom: 'Користувацькі',
};

export const chatPresetShortLabels: Record<ChatPermissionPreset, string> = {
  none: 'Без доступу',
  read_only: 'Тільки читання',
  ask: 'За дозволом',
  full: 'Повний доступ',
  custom: 'Власні дозволи',
};

export const chatPresetDescriptions: Record<ChatPermissionPreset, string> = {
  none: 'Агент не має файлових або термінальних прав.',
  read_only: 'Читання дозволених файлів без внесення змін.',
  ask: 'Додаткові операції після підтвердження користувачем.',
  full: 'Чинні дозволені операції в межах робочої папки.',
  custom: 'Гранулярний контроль окремих категорій прав.',
};

export const projectMemoryScopeLabels: Record<ProjectMemoryScope, string> = {
  global_and_project: 'Профіль + проєкт',
  project_only: 'Лише пам’ять проєкту',
  none: 'Без довгострокової пам’яті',
};

export const chatMemoryPolicyLabels: Record<ChatMemoryPolicy, string> = {
  normal: 'Читання й запис',
  'read-only': 'Лише читання',
  'write-only': 'Лише запис',
  isolated: 'Читання і запис вимкнено',
};

export function workspaceBasePermissions(space?: Workspace): WorkspacePermissions {
  if (!space) return permissionsForMode('chat', false);
  return space.permissions ?? permissionsForMode(space.mode, Boolean(space.directory));
}

export function resolveUiPresetPermissions(
  preset: ChatPermissionPreset,
  directory: boolean,
  custom?: WorkspacePermissions,
): WorkspacePermissions {
  if (preset === 'none') return permissionsForMode('chat', directory);
  if (preset === 'read_only') return permissionsForMode('read', directory);
  if (preset === 'ask') {
    return {
      read: true,
      search: true,
      create: true,
      edit: true,
      mkdir: directory,
      move: false,
      delete: false,
      terminal: directory,
      git: directory,
      install: false,
      devServer: directory,
      testBuild: directory,
      network: false,
    };
  }
  if (preset === 'full') return permissionsForMode('execute', directory);
  return custom ?? permissionsForMode('read', directory);
}

export function resolveUiEffectivePermissions(chat?: Chat, space?: Workspace): WorkspacePermissions {
  const empty = permissionsForMode('chat', false);
  if (!space) return empty;
  const granted = workspaceBasePermissions(space);
  if (!chat?.permissionPolicy) return granted;
  const preset = chat.permissionPolicy.preset;
  if (preset === 'none') return empty;
  if (preset === 'full') return granted;
  const ceiling = preset === 'custom'
    ? (chat.permissionPolicy.permissions ?? empty)
    : resolveUiPresetPermissions(preset, Boolean(space.directory));
  const result: WorkspacePermissions = { ...empty };
  for (const [key] of permissionLabels) {
    result[key] = Boolean(granted[key] && ceiling[key]);
  }
  return result;
}

export function requestedUiExceedsWorkspace(requested: WorkspacePermissions, granted: WorkspacePermissions): WorkspacePermissionKey[] {
  return permissionLabels.map(([key]) => key).filter(key => requested[key] && !granted[key]);
}

declare global { interface Window { continuum: Continuum } }
export const api = window.continuum;
export type Run = <T>(work:()=>Promise<T>)=>Promise<T|undefined>;
export const access = {chat:'Лише чат',read:'Лише читання',write:'Запис у просторі',execute:'Підтверджене виконання',full:'Повний доступ у папці'};
export const bytes = (value:number) => (value/1024**3).toFixed(1)+' ГіБ';
export const date = (value:number) => new Date(value).toLocaleString('uk-UA',{dateStyle:'short',timeStyle:'short'});
export function imageSource(base64:string) {
  const type = base64.startsWith('iVBORw0KGgo') ? 'png' : base64.startsWith('UklGR') ? 'webp' : 'jpeg';
  return 'data:image/' + type + ';base64,' + base64;
}

export function IconButton({
  label,
  children,
  onClick,
  active = false,
  disabled = false,
  dataAttr,
  buttonRef,
  ariaExpanded,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  dataAttr?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  ariaExpanded?: boolean;
}) {
  const attrs = dataAttr ? { [`data-${dataAttr}`]: '' } : {};
  return (
    <button
      ref={buttonRef}
      type="button"
      className={'icon-button' + (active ? ' icon-button--active' : '')}
      aria-label={label}
      title={label}
      aria-pressed={active ? true : undefined}
      aria-expanded={ariaExpanded}
      disabled={disabled}
      onClick={onClick}
      {...attrs}
    >
      {children}
    </button>
  );
}

export function NumberField({title,value,min,max,decimal=false,commit}:{title:string;value:number;min:number;max:number;decimal?:boolean;commit:(value:number)=>void}) {
  const [text,setText] = useState(String(value));
  useEffect(() => setText(String(value)),[value]);
  return <label className="field">{title}<input type="number" min={min} max={max} step={decimal ? 0.05 : 1} value={text} onChange={event => setText(event.target.value)} onBlur={() => {
    if (!text.trim() || !Number.isFinite(Number(text))) {setText(String(value));return;}
    const next = Math.max(min,Math.min(max,decimal ? Number(text) : Math.round(Number(text))));
    setText(String(next));
    if (next !== value) commit(next);
  }}/></label>;
}

export function eventName(kind:string) {
  const labels: Record<string,string> = {'app.start':'Запуск','generation.start':'Генерація','generation.metrics':'Метрики моделі','generation.error':'Помилка генерації','cycle.start':'Автономний цикл','cycle.decision':'Рішення','cycle.report':'Звіт циклу','cycle.message':'Автономне повідомлення','cycle.error':'Помилка циклу','cycle.proposal':'Пропозиція','identity.reflection':'Рефлексія','notification.requested':'Запит сповіщення','notification.shown':'Сповіщення показано','notification.skipped':'Сповіщення вимкнено','notification.error':'Помилка сповіщення','tray.ready':'Системний трей','profile.open':'Профіль відкрито','file.write':'Збереження файлу','file.delete':'Видалення файлу','file.move':'Переміщення файлу','file.mkdir':'Створення папки','file.restore':'Відновлення версії','task.start':'Початок завдання','task.completed':'Завдання виконано','task.denied':'Завдання відхилено','task.cancelled':'Завдання скасовано','task.error':'Помилка завдання','task.permission':'Дозвіл завдання','tool.ok':'Виклик інструмента','tool.denied':'Доступ заблоковано','browser.action':'Дія браузера','terminal.start':'Запуск команди','terminal.finish':'Команда завершена','terminal.error':'Помилка команди','permission.change':'Оновлення дозволів','emergency.stop':'Аварійна зупинка','chat.model.changed':'Модель чату змінено','resource.decision':'Рішення контролера ресурсів','model.calibrated':'Калібрування моделі','settings.developer.reset':'Скидання налаштувань розробника','project.created':'Створення проєкту','project.updated':'Оновлення проєкту','project.deleted':'Видалення проєкту','project.workspace.attached':'Прив’язка простору до проєкту','project.workspace.detached':'Відв’язка простору від проєкту','project.resource.added':'Додано ресурс проєкту','project.resource.removed':'Видалено ресурс проєкту','chat.moved':'Перенесення чату','chat.permission.changed':'Зміна дозволів чату','workspaces.legacy.migrated':'Міграція застарілих вкладень'};
  return labels[kind] ?? kind;
}

export function Timeline({items}:{items:State['audit']}) {
  return items.length ? <div className="cards">{items.map(item => <details className="card" key={item.id}><summary>{eventName(item.kind)} · {date(item.created)}</summary><pre>{JSON.stringify(JSON.parse(item.body),null,2)}</pre></details>)}</div> : <p className="muted">Ще немає записів.</p>;
}

