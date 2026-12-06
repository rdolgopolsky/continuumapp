import { useEffect, useRef, useState } from 'react';
import { MessageSquare, MoreHorizontal } from 'lucide-react';
import { chatMemoryPolicies, chatRetentions } from '../contracts';
import type { Chat, ChatConversion, ChatDeleteMode, ChatMemoryPolicy, ChatRetention, State } from '../contracts';
import { api, date } from './controls';

type Modal = { chat: Chat; action: 'rename' | 'delete' | 'convert' };
const labels: Record<ChatMemoryPolicy, string> = {
  normal: 'Читання й запис',
  'read-only': 'Лише читання',
  'write-only': 'Лише запис',
  isolated: 'Читання і запис вимкнено',
};
const retentionLabels: Record<ChatRetention, string> = {
  manual: 'До ручного видалення',
  hour: '1 година',
  day: '24 години',
  week: '7 днів',
  'task-completed': 'Після завершення завдання',
};
const deletionLabels: Record<ChatDeleteMode, string> = {
  keep: 'Видалити чат, зберегти пам’ять',
  forget: 'Видалити чат разом із пам’яттю',
  select: 'Вибрати, що залишити в пам’яті',
};
const conversionLabels: Record<ChatConversion, string> = {
  history: 'Зберегти історію без запису пам’яті',
  future: 'Зберегти історію та дозволити подальший запис',
  consolidate: 'Зберегти історію та консолідувати корисні факти',
};

export function ChatLifecycle({ state, current, open, update }: { state?: State; current?: Chat; open: (chat: Chat) => void; update: (state: State, deletedId?: string) => void }) {
  const [archive, setArchive] = useState(false);
  const [modal, setModal] = useState<Modal>();
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<string>();
  const history = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const items = state?.chats.filter(chat => Boolean(chat.archived) === archive) ?? [];
  const run = async (action: () => Promise<unknown>) => {
    setError('');
    try { await action(); } catch (failure) { setError(errorText(failure)); }
  };
  const show = (chat: Chat, action: Modal['action']) => {
    restoreFocus.current = history.current?.querySelector<HTMLButtonElement>('[data-chat-menu="' + chat.id + '"]') ?? null;
    setModal({ chat, action });
  };
  useEffect(() => {
    if (!menu) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest('.chat-history__row')) setMenu(undefined);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [menu]);

  function row(chat: Chat) {
    const act = (action: () => void) => {
      history.current?.querySelector<HTMLButtonElement>('[data-chat-menu="' + chat.id + '"]')?.focus();
      setMenu(undefined);
      action();
    };
    return <div className="chat-history__row" key={chat.id} onKeyDown={event => {
      if (event.key === 'Escape' && menu === chat.id) {
        setMenu(undefined);
        history.current?.querySelector<HTMLButtonElement>('[data-chat-menu="' + chat.id + '"]')?.focus();
      }
    }}>
      <button type="button" className={'navigation__item chat-history__title' + (current?.id === chat.id ? ' navigation__item--active' : '')} title={chat.title} disabled={chat.deleting} onClick={() => open(chat)}>
        <MessageSquare size={14} /><span>{chat.title}{chat.temporary && <small className="chat-history__mark">Тимчасовий</small>}{chat.deleting && <small className="chat-history__mark">Очищення</small>}</span>{!archive && chat.unread > 0 && <b className="navigation__count" aria-label={'Непрочитаних ' + chat.unread}>{chat.unread}</b>}
      </button>
      <button type="button" className="icon-button" data-chat-menu={chat.id} aria-label={'Дії чату ' + chat.title} aria-expanded={menu === chat.id} disabled={chat.deleting} onClick={() => setMenu(menu === chat.id ? undefined : chat.id)}><MoreHorizontal size={16} /></button>
      {menu === chat.id && <div className="chat-history__actions" role="group" aria-label={'Дії чату ' + chat.title}>
        <button type="button" onClick={() => act(() => show(chat, 'rename'))}>Перейменувати</button>
        <button type="button" onClick={() => act(() => void run(async () => update(await api.updateChat({ chat: chat.id, pinned: !chat.pinned }))))}>{chat.pinned ? 'Відкріпити' : 'Закріпити'}</button>
        <button type="button" onClick={() => act(() => void run(async () => update(await api.updateChat({ chat: chat.id, archived: !chat.archived }))))}>{archive ? 'Відновити з архіву' : 'Архівувати'}</button>
        <button type="button" onClick={() => act(() => void run(() => api.exportChat({ chat: chat.id, format: 'md' })))}>Експорт Markdown</button>
        <button type="button" onClick={() => act(() => void run(() => api.exportChat({ chat: chat.id, format: 'json' })))}>Експорт JSON</button>
        {chat.temporary && <button type="button" onClick={() => act(() => show(chat, 'convert'))}>Перетворити на звичайний чат</button>}
        <button type="button" className="chat-history__danger" onClick={() => act(() => show(chat, 'delete'))}>{chat.temporary ? 'Завершити тимчасовий чат' : 'Видалити'}</button>
      </div>}
    </div>;
  }

  return <div className="sidebar__history" ref={history}>
    <button type="button" className="navigation__item" onClick={() => { setArchive(!archive); setMenu(undefined); }}>{archive ? 'Повернутися до історії' : 'Архів чатів'}</button>
    {error && <p className="chat-history__danger" role="alert">{error}</p>}
    <h2>{archive ? 'Архівовані чати' : 'Історія чатів'}</h2>
    {items.some(chat => chat.pinned) && <><h2>Закріплені</h2>{items.filter(chat => chat.pinned).map(row)}</>}
    {items.filter(chat => !chat.pinned).map(row)}
    {modal && <ChatDialog key={modal.chat.id + modal.action} modal={modal} state={state} update={update} close={() => {
      setModal(undefined);
      requestAnimationFrame(() => {
        if (restoreFocus.current?.isConnected) restoreFocus.current.focus();
        else history.current?.querySelector('button')?.focus();
      });
    }} />}
  </div>;
}

export function ChatPrivacy({ chat, update }: { chat: Chat; update: (state: State) => void }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const change = async (value: { memoryPolicy?: ChatMemoryPolicy; retention?: ChatRetention }) => {
    setError('');
    setPending(true);
    try { update(await api.updateChat({ chat: chat.id, ...value })); }
    catch (failure) { setError(errorText(failure)); }
    finally { setPending(false); }
  };
  return <section className="chat-privacy" aria-label="Пам’ять і зберігання чату">
    {chat.temporary && <strong>Тимчасовий чат</strong>}
    {chat.archived && <strong>Архівований чат</strong>}
    {chat.deleting && <strong>Триває очищення чату</strong>}
    <label className="chat-privacy__field">Довгострокова пам’ять
      <select aria-label="Довгострокова пам’ять" disabled={pending || chat.deleting} value={chat.memoryPolicy ?? (chat.temporary ? 'isolated' : 'normal')} onChange={event => void change({ memoryPolicy: event.target.value as ChatMemoryPolicy })}>
        {chatMemoryPolicies.filter(policy => !chat.temporary || policy === 'read-only' || policy === 'isolated').map(policy => <option key={policy} value={policy}>{labels[policy]}</option>)}
      </select>
    </label>
    {chat.temporary && <label className="chat-privacy__field">Зберігання
      <select aria-label="Зберігання" disabled={pending || chat.deleting} value={chat.retention ?? 'manual'} onChange={event => void change({ retention: event.target.value as ChatRetention })}>
        {chatRetentions.map(retention => <option key={retention} value={retention}>{retentionLabels[retention]}</option>)}
      </select>
    </label>}
    {error && <span role="alert" className="chat-history__danger">{error}</span>}
  </section>;
}

function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '');
}

function ChatDialog({ modal, state, update, close }: { modal: Modal; state?: State; update: (state: State, deletedId?: string) => void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLInputElement | HTMLButtonElement | null>(null);
  const [title, setTitle] = useState(modal.chat.title);
  const [mode, setMode] = useState<ChatDeleteMode>(modal.chat.temporary ? 'forget' : 'keep');
  const [conversion, setConversion] = useState<ChatConversion>('history');
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.previewChatDeletion>>>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [consolidate, setConsolidate] = useState(false);
  const [cancelActive, setCancelActive] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const { id, temporary } = modal.chat;
  useEffect(() => {
    ref.current?.showModal();
    initialFocus.current?.focus();
    let live = true;
    if (modal.action === 'delete') void api.previewChatDeletion(id).then(value => { if (live) setPreview(value); }).catch(error => { if (live) setError(errorText(error)); });
    return () => { live = false; };
  }, [id, modal.action]);
  const confirmation = Boolean(preview?.active || preview?.unfinished);
  const canConsolidate = !temporary && !confirmation && !['isolated', 'read-only'].includes(modal.chat.memoryPolicy ?? 'normal');
  const kept = (entry: NonNullable<typeof preview>['entries'][number]) => chosen.includes(entry.id) || entry.independent;
  const selected = preview?.entries.filter(kept).length ?? 0;
  const review = preview?.entries.filter(entry => !kept(entry) && entry.requiresReview).length ?? 0;
  async function submit() {
    setPending(true);
    setError('');
    try {
      if (modal.action === 'rename') update(await api.updateChat({ chat: id, title }));
      else if (modal.action === 'convert') update(await api.convertChat({ chat: id, mode: conversion }));
      else update(await api.deleteChat({ chat: id, mode, keepIds: mode === 'select' ? chosen : undefined, cancelActive, consolidate: mode === 'keep' && consolidate, preview: preview?.version }), id);
      close();
    } catch (failure) {
      setError(errorText(failure));
    } finally { setPending(false); }
  }
  return <dialog className="chat-dialog" ref={ref} aria-labelledby="chat-dialog-title" onCancel={event => { event.preventDefault(); if (!pending) close(); }}>
    <form className="chat-dialog__form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <h2 id="chat-dialog-title">{modal.action === 'rename' ? 'Перейменувати чат' : modal.action === 'convert' ? 'Перетворити тимчасовий чат' : temporary ? 'Завершити тимчасовий чат' : 'Видалити чат'}</h2>
      {modal.action === 'rename' ? <label>Назва чату <input ref={element => { initialFocus.current = element; }} required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label> : <strong>{modal.chat.title}</strong>}
      {modal.action === 'convert' && <fieldset disabled={pending}><legend>Що зберегти</legend>
        {Object.entries(conversionLabels).map(([value, label]) => <label key={value}><input name="conversion" type="radio" checked={conversion === value} onChange={() => setConversion(value as ChatConversion)} /> {label}</label>)}
        {conversion === 'consolidate' && <p>Continuum надішле доступні повідомлення локальній моделі для виділення фактів.</p>}
      </fieldset>}
      {modal.action === 'delete' && <>
        <p>Історію та службові дані чату буде видалено. Зміни в робочому просторі та Git залишаться на диску. Дія видаляє дані із застосунку. Копії на носії та в резервних копіях можуть зберігатися.</p>
        {!temporary && <fieldset disabled={pending}><legend>Довгострокова пам’ять</legend>
          {Object.entries(deletionLabels).map(([value, label]) => <label key={value}><input name="deletion" type="radio" checked={mode === value} onChange={() => setMode(value as ChatDeleteMode)} /> {label}</label>)}
        </fieldset>}
        {canConsolidate && mode === 'keep' && <label><input type="checkbox" checked={consolidate} disabled={pending} onChange={event => setConsolidate(event.target.checked)} /> Перед видаленням виділити факти за допомогою локальної моделі</label>}
        {mode === 'select' && preview && <section className="chat-dialog__memory" aria-label="Пов’язані записи пам’яті">
          <div className="chat-dialog__actions">
            <button type="button" className="button" disabled={pending} onClick={() => setChosen(preview.entries.map(entry => entry.id))}>Вибрати всі</button>
            <button type="button" className="button" disabled={pending} onClick={() => setChosen([])}>Зняти вибір</button>
          </div>
          <p role="status">Залишиться {selected}. Буде видалено {preview.entries.length - selected - review}. До ручного перегляду {review}.</p>
          {preview.entries.map(entry => <label className="chat-dialog__entry" key={entry.id}>
            <input type="checkbox" checked={chosen.includes(entry.id)} disabled={pending} onChange={() => setChosen(chosen.includes(entry.id) ? chosen.filter(id => id !== entry.id) : [...chosen, entry.id])} />
            <span><strong>{entry.summary}</strong>
              <small>{entry.category} · {date(entry.created)} · {entry.status === 'review' ? 'Потребує перегляду' : 'Використовується'}</small>
              <small>Джерела {entry.sources.map(source => source.sourceChatId ?? source.sourceChatIds?.join(', ') ?? 'Пам’ять профілю').join(' · ')}. {entry.independent ? 'Є незалежне джерело' : 'Незалежних джерел не підтверджено'}.</small>
              {entry.workspaces.length > 0 && <small>Простори {entry.workspaces.map(id => state?.workspaces.find(item => item.id === id)?.name ?? id).join(', ')}</small>}
            </span>
          </label>)}
        </section>}
        {confirmation && <label><input type="checkbox" checked={cancelActive} disabled={pending} onChange={event => setCancelActive(event.target.checked)} /> Скасувати незавершене завдання й видалити його контрольні точки</label>}
      </>}
      {error && <p className="chat-history__danger" role="alert">{error}</p>}
      <div className="chat-dialog__actions">
        <button type="button" className="button" ref={element => { if (modal.action !== 'rename') initialFocus.current = element; }} disabled={pending} onClick={close}>Скасувати</button>
        <button type="submit" className={'button ' + (modal.action === 'delete' ? 'chat-dialog__confirm' : 'button--primary')} disabled={pending || (modal.action === 'delete' && (!preview || confirmation && !cancelActive))}>
          {pending ? 'Зачекайте…' : modal.action === 'delete' ? 'Підтвердити видалення' : 'Зберегти'}
        </button>
      </div>
    </form>
  </dialog>;
}
