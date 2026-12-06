import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Continuum, State } from '../contracts';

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

export function IconButton({label,children,onClick}:{label:string;children:ReactNode;onClick:()=>void}) {
  return <button type="button" className="icon-button" aria-label={label} title={label} onClick={onClick}>{children}</button>;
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
  const labels: Record<string,string> = {'app.start':'Запуск','generation.start':'Генерація','generation.metrics':'Метрики моделі','generation.error':'Помилка генерації','cycle.start':'Автономний цикл','cycle.decision':'Рішення','cycle.report':'Звіт циклу','cycle.message':'Автономне повідомлення','cycle.error':'Помилка циклу','cycle.proposal':'Пропозиція','identity.reflection':'Рефлексія','notification.requested':'Запит сповіщення','notification.shown':'Сповіщення показано','notification.skipped':'Сповіщення вимкнено','notification.error':'Помилка сповіщення','tray.ready':'Системний трей','profile.open':'Профіль відкрито','file.write':'Збереження файлу','file.delete':'Видалення файлу','file.move':'Переміщення файлу','file.mkdir':'Створення папки','file.restore':'Відновлення версії','task.start':'Початок завдання','task.completed':'Завдання виконано','task.denied':'Завдання відхилено','task.cancelled':'Завдання скасовано','task.error':'Помилка завдання','task.permission':'Дозвіл завдання','tool.ok':'Виклик інструмента','tool.denied':'Доступ заблоковано','browser.action':'Дія браузера','terminal.start':'Запуск команди','terminal.finish':'Команда завершена','terminal.error':'Помилка команди','permission.change':'Оновлення дозволів','emergency.stop':'Аварійна зупинка','chat.model.changed':'Модель чату змінено','resource.decision':'Рішення контролера ресурсів','model.calibrated':'Калібрування моделі','settings.developer.reset':'Скидання налаштувань розробника'};
  return labels[kind] ?? kind;
}

export function Timeline({items}:{items:State['audit']}) {
  return items.length ? <div className="cards">{items.map(item => <details className="card" key={item.id}><summary>{eventName(item.kind)} · {date(item.created)}</summary><pre>{JSON.stringify(JSON.parse(item.body),null,2)}</pre></details>)}</div> : <p className="muted">Ще немає записів.</p>;
}

