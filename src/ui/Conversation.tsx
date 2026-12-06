import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import Markdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import { Check, ArrowUp, Atom, CircleStop, Copy, File, Folder, Paperclip, RotateCcw, Settings2, Sparkles, X } from 'lucide-react';
import type { AgentRun, Chat, ExecutionPlan, Message, SkillRecord, Workspace } from '../contracts';
import { ActivityBlock } from './ActivityBlock';
import { PlanBlock } from './PlanBlock';
import { api, date, IconButton, imageSource } from './controls';

export type Capture = 'off' | 'page' | 'image';
export type PastedImage = { id: string; name: string; data: string };
type Props = {
  chat?: Chat;
  space?: Workspace;
  workspaces: Workspace[];
  skills: SkillRecord[];
  messages: Message[];
  runs: AgentRun[];
  plans: ExecutionPlan[];
  activeRun?: AgentRun;
  stream: string;
  thinking: string;
  pending: boolean;
  text: string;
  attachments: string[];
  pastedImages: PastedImage[];
  capture: Capture;
  model: string;
  onSubmit: (event: FormEvent) => void;
  onText: (text: string) => void;
  onAttachments: (items: string[]) => void;
  onPastedImages: (items: PastedImage[]) => void;
  onCapture: (capture: Capture) => void;
  onPick: (folder: boolean) => void;
  onRetry: () => void;
  onRetryMessage: (message: Message) => void;
  onBindWorkspace: (workspaceId: string) => void;
  onPinSkills: (skillIds: string[]) => void;
  onOpenWorkspace: (workspaceId: string) => void;
  onOpenFile: (workspaceId: string, path: string, revisionId?: string, diff?: boolean) => void;
  onPausePlan: (planId: string) => void;
  onUpdatePlanBudget: (planId: string, maxTaskTokens: number) => void;
  onResumePlan: (planId: string) => void;
  onCancelPlan: (planId: string) => void;
};

function extract(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extract).join('');
  if (node && typeof node === 'object' && 'props' in node) return extract((node as ReactElement<{ children?: ReactNode }>).props.children);
  return '';
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Не вдалося прочитати зображення.'));
    reader.readAsDataURL(blob);
  });
}

async function blobToSupportedBase64(blob: Blob): Promise<string> {
  const dataUrl = await readBlobAsDataUrl(blob);
  const directMatch = /^data:image\/(?:png|jpeg|webp);base64,(.+)$/iu.exec(dataUrl);
  if (directMatch?.[1]) return directMatch[1];
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Непідтримуваний формат зображення з буфера обміну.'));
      el.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width || 1;
    canvas.height = img.naturalHeight || img.height || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Не вдалося підготувати зображення.');
    ctx.drawImage(img, 0, 0);
    return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/iu, '');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => {
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
  }, []);

  function copy() {
    void api.copyText(extract(children)).then(() => {
      setCopied(true);
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1500);
    });
  }

  return <div className="message__code">
    <IconButton label={copied ? 'Скопійовано' : 'Скопіювати код'} onClick={copy}>
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </IconButton>
    <pre>{children}</pre>
  </div>;
}

export function Conversation(props: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const prevCount = useRef(0);
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const { messages, runs, plans, activeRun, stream, thinking, pending, chat, space, workspaces, skills, text, attachments, pastedImages, capture } = props;
  const readOnly = Boolean(chat?.archived || chat?.deleting);

  async function handlePaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(event.clipboardData?.items ?? []);
    const imageBlobs = items
      .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
      .map(item => item.getAsFile())
      .filter((file): file is globalThis.File => Boolean(file));
    const capacity = Math.max(0, 6 - attachments.length - pastedImages.length);
    if (imageBlobs.length > 0) {
      event.preventDefault();
      if (!capacity) return;
      const converted = await Promise.all(
        imageBlobs.slice(0, capacity).map(async (file, index) => ({
          id: crypto.randomUUID(),
          name: file.name || `Зображення ${pastedImages.length + index + 1}.png`,
          data: await blobToSupportedBase64(file),
        })),
      );
      props.onPastedImages([...pastedImages, ...converted].slice(0, Math.max(0, 6 - attachments.length)));
      return;
    }
    const plain = event.clipboardData?.getData('text/plain') ?? '';
    if (!plain && capacity > 0 && api.readClipboardImage) {
      const nativeImage = await api.readClipboardImage();
      if (nativeImage) {
        event.preventDefault();
        props.onPastedImages([
          ...pastedImages,
          { id: crypto.randomUUID(), name: `Зображення ${pastedImages.length + 1}.png`, data: nativeImage },
        ].slice(0, Math.max(0, 6 - attachments.length)));
      }
    }
  }
  const pinnedIds = chat?.pinnedSkillIds ?? [];
  const availableSkills = skills.filter(s => s.enabled && s.mode !== 'disabled' && s.trust !== 'untrusted');
  const pinnedSkills = availableSkills.filter(s => pinnedIds.includes(s.id));

  const allRuns: AgentRun[] = [];
  const seenRuns = new Set<string>();
  for (const item of runs) {
    if (!seenRuns.has(item.id)) {
      seenRuns.add(item.id);
      allRuns.push(activeRun && activeRun.id === item.id ? activeRun : item);
    }
  }
  if (activeRun && !seenRuns.has(activeRun.id)) {
    seenRuns.add(activeRun.id);
    allRuns.push(activeRun);
  }

  const assistantRunIds = new Set(messages.map(m => m.runId).filter((id): id is string => Boolean(id)));
  const renderedRunIds = new Set<string>();
  const renderedPlanIds = new Set<string>();

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const addedMessage = messages.length > prevCount.current;
    prevCount.current = messages.length;
    if (addedMessage || nearBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, stream, pending, activeRun?.operations.length, plans]);

  return <div className="conversation">
    <div className="conversation__workspace">
      <div className="workspace-badge">
        <Folder size={14} />
        <span>Простір:</span>
        <select
          aria-label="Активний робочий простір чату"
          value={space?.id ?? ''}
          onChange={event => props.onBindWorkspace(event.target.value)}
        >
          <option value="">Без прив’язки (лише чат)</option>
          {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        {space && <button type="button" className="button workspace-badge__btn" onClick={() => props.onOpenWorkspace(space.id)}><Settings2 size={13} />Дозволи</button>}
      </div>
      <div className="conversation__skills-bar">
        <button type="button" className="button workspace-badge__btn" onClick={() => setSkillMenuOpen(!skillMenuOpen)} aria-expanded={skillMenuOpen}>
          <Sparkles size={13} />Навички ({pinnedSkills.length})
        </button>
        {pinnedSkills.map(sk => <button
          type="button"
          key={sk.id}
          className="chip"
          onClick={() => props.onPinSkills(pinnedIds.filter(id => id !== sk.id))}
        >
          ${sk.slug}<X size={12} />
        </button>)}
      </div>
    </div>
    {skillMenuOpen && <div className="skills__picker" role="region" aria-label="Вибір навичок для чату">
      <div className="skills__picker-list">
        {availableSkills.map(sk => {
          const active = pinnedIds.includes(sk.id);
          return <div className="skills__picker-item" key={sk.id}>
            <label className="switch">
              <input
                type="checkbox"
                checked={active}
                onChange={e => {
                  const next = e.target.checked ? [...new Set([...pinnedIds, sk.id])] : pinnedIds.filter(id => id !== sk.id);
                  props.onPinSkills(next);
                }}
              />
              <span><strong>${sk.slug}</strong> — {sk.name}</span>
            </label>
            <button
              type="button"
              className="button activity__btn"
              onClick={() => {
                const token = '$' + sk.slug;
                props.onText(text.includes(token) ? text : (text ? text + ' ' + token : token + ' '));
                setSkillMenuOpen(false);
              }}
            >
              Вставити ${sk.slug}
            </button>
          </div>;
        })}
      </div>
    </div>}

    <div
      className="conversation__scroll"
      ref={scroller}
      onScroll={event => {
        const el = event.currentTarget;
        nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
      }}
    >
      {!messages.length && !pending && <div className="welcome"><div className="welcome__mark"><Atom size={37} /></div><h1>Чим займемося?</h1><p>Постав запитання, відкрий проєкт або додай файл для аналізу.</p><div className="toolbar"><button type="button" className="button" onClick={() => props.onPick(true)}><Folder size={17} />Відкрити папку</button><button type="button" className="button" onClick={() => props.onPick(false)}><Paperclip size={17} />Додати файл</button></div></div>}

      {messages.map(item => {
        const isAutonomous = Boolean(item.autonomous || (chat?.autonomous && item.role === 'assistant' && item.autonomous !== false));
        const cls = item.role === 'user'
          ? (item.status === 'failed' ? 'message message--user message--failed' : 'message message--user')
          : isAutonomous
            ? 'message message--autonomous'
            : 'message';

        let preRun: AgentRun | undefined;
        if (item.role === 'assistant' && item.runId) {
          const found = allRuns.find(r => r.id === item.runId);
          if (found && !renderedRunIds.has(found.id)) {
            renderedRunIds.add(found.id);
            preRun = found;
          }
        }

        const postRuns: AgentRun[] = [];
        const postPlans: ExecutionPlan[] = [];
        if (item.role === 'user') {
          for (const candidate of allRuns) {
            if (candidate.messageId === item.id && !assistantRunIds.has(candidate.id) && !renderedRunIds.has(candidate.id)) {
              renderedRunIds.add(candidate.id);
              postRuns.push(candidate);
            }
          }
          for (const candidate of plans) {
            if (candidate.messageId === item.id && !renderedPlanIds.has(candidate.id)) {
              renderedPlanIds.add(candidate.id);
              postPlans.push(candidate);
            }
          }
        }

        return <div key={item.id}>
          {preRun && <ActivityBlock run={preRun} onOpenFile={props.onOpenFile} />}
          <article className={cls}>
            <div className="message__meta">
              <span className="message__author">{item.role === 'user' ? 'Ти' : isAutonomous ? 'Автономне повідомлення' : 'Continuum'}</span>
              <span className="message__meta-right">
                {item.status === 'sending' && <small className="message__status">Надсилається…</small>}
                {item.status === 'failed' && <small className="message__status message__status--error">Помилка надсилання</small>}
                <time className="message__time">{date(item.created)}</time>
              </span>
            </div>
            <Markdown rehypePlugins={[rehypeHighlight]} components={{ pre: ({ children }) => <CodeBlock>{children}</CodeBlock> }}>{item.content}</Markdown>
            {Boolean(item.images?.length) && <div className="message__images">{item.images?.map((image, index) => <img key={item.attachments?.[index]?.attachmentId ?? index} src={imageSource(image)} alt={'Вкладення ' + (index + 1)} />)}</div>}
            {item.status === 'failed' && !readOnly && <div className="message__retry-row">
              {item.error && <small className="message__status--error">{item.error}</small>}
              <button type="button" className="button" onClick={() => props.onRetryMessage(item)}><RotateCcw size={14} />Повторити</button>
            </div>}
          </article>
          {postPlans.map(plan => <PlanBlock key={plan.id} plan={plan} onPause={readOnly ? undefined : props.onPausePlan} onResume={readOnly ? undefined : props.onResumePlan} onUpdateBudget={readOnly ? undefined : props.onUpdatePlanBudget} onCancel={readOnly ? undefined : props.onCancelPlan} onOpenFile={(wsId, path) => props.onOpenFile(wsId, path)} />)}
          {postRuns.map(run => <ActivityBlock key={run.id} run={run} onOpenFile={props.onOpenFile} />)}
        </div>;
      })}

      {plans.filter(plan => !renderedPlanIds.has(plan.id)).map(plan => <PlanBlock key={plan.id} plan={plan} onPause={readOnly ? undefined : props.onPausePlan} onResume={readOnly ? undefined : props.onResumePlan} onUpdateBudget={readOnly ? undefined : props.onUpdatePlanBudget} onCancel={readOnly ? undefined : props.onCancelPlan} onOpenFile={(wsId, path) => props.onOpenFile(wsId, path)} />)}
      {activeRun && !renderedRunIds.has(activeRun.id) && <ActivityBlock run={activeRun} onOpenFile={props.onOpenFile} />}
      {thinking && <details className="message__thinking"><summary>Технічний потік thinking</summary><pre>{thinking}</pre></details>}
      {pending && <article className="message"><div className="message__meta"><span className="message__author">Continuum</span></div>{stream ? <Markdown rehypePlugins={[rehypeHighlight]}>{stream}</Markdown> : <span className="muted">Обробляю запит…</span>}</article>}
      {!readOnly && chat && messages.some(item => item.role === 'user') && !pending && <IconButton label="Повторити відповідь" onClick={props.onRetry}><RotateCcw size={16} /></IconButton>}
    </div>

    {!readOnly && <form className="composer" onSubmit={props.onSubmit} onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      props.onAttachments([...new Set([...attachments, ...Array.from(event.dataTransfer.files).map(api.attachmentPath).filter(Boolean)])].slice(0, 6));
    }}>
      {(attachments.length > 0 || pastedImages.length > 0 || capture !== 'off') && <div className="composer__attachments">
        {attachments.map(path => <button type="button" key={path} className="chip" onClick={() => props.onAttachments(attachments.filter(item => item !== path))}><File size={13} />{path.split(/[\\/]/u).at(-1)}<X size={12} /></button>)}
        {pastedImages.map(item => <button type="button" key={item.id} className="chip" onClick={() => props.onPastedImages(pastedImages.filter(entry => entry.id !== item.id))}><img className="composer__thumb" src={imageSource(item.data)} alt={item.name} />{item.name}<X size={12} /></button>)}
        {capture !== 'off' && <button type="button" className="chip" onClick={() => props.onCapture('off')}>{capture === 'image' ? 'Скриншот браузера' : 'Дані сторінки'}<X size={12} /></button>}
      </div>}
      <textarea aria-label="Повідомлення" placeholder="Напиши повідомлення або перетягни файл…" value={text} onChange={event => props.onText(event.target.value)} onPaste={event => void handlePaste(event)} onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
      }} />
      <div className="composer__controls"><IconButton label="Додати вкладення" onClick={() => props.onPick(false)}><Paperclip size={18} /></IconButton><span>{props.model}</span>{pending ? <IconButton label="Зупинити генерацію" onClick={() => void api.stop()}><CircleStop size={19} /></IconButton> : <button className="composer__send" type="submit" aria-label="Надіслати" disabled={!text.trim() && !attachments.length && !pastedImages.length && capture === 'off'}><ArrowUp size={20} /></button>}</div>
    </form>}
  </div>;
}
