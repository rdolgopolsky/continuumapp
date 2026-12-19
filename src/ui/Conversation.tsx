import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import Markdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Atom,
  Check,
  ChevronDown,
  CircleStop,
  Copy,
  File,
  Folder,
  Paperclip,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { chatPermissionPresets } from '../contracts';
import type {
  AgentRun,
  Chat,
  ChatPermissionPreset,
  ExecutionPlan,
  ExecutionStopReason,
  Message,
  Model,
  ModelCompatibility,
  ModelInventoryItem,
  ModelPerformanceProfile,
  Project,
  Workspace,
  WorkspacePermissions,
} from '../contracts';
import { ActivityBlock } from './ActivityBlock';
import type { CloudContext } from '../contracts';
import { ChatProviderPicker, type Routing } from './ChatProviderPicker';
import { ModelSelector } from './ModelSelector';
import { OverlayMenu } from './OverlayMenu';
import { PlanBlock } from './PlanBlock';
import {
  api,
  chatPresetDescriptions,
  chatPresetShortLabels,
  date,
  IconButton,
  imageSource,
  permissionLabels,
  requestedUiExceedsWorkspace,
  resolveUiEffectivePermissions,
  resolveUiPresetPermissions,
  workspaceBasePermissions,
} from './controls';

export type Capture = 'off' | 'page' | 'image';
export type PastedImage = { id: string; name: string; data: string };

type Props = {
  chat?: Chat;
  project?: Project;
  space?: Workspace;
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
  routing?: Routing;
  switchingModel?:boolean;
  cloudConsent?:{context:CloudContext; change:(patch:Partial<CloudContext>)=>void; target:string; enabled:boolean; toggle:(enabled:boolean)=>void};
  online?: boolean;
  models?: Model[];
  inventory?: ModelInventoryItem[];
  compatibilities?: Record<string, ModelCompatibility>;
  profiles?: Record<string, ModelPerformanceProfile>;
  modelLocked?: boolean;
  onChangeModel?: (model: string) => void;
  onOpenModelSettings: () => void;
  onSubmit: (event: FormEvent) => void;
  onText: (text: string) => void;
  onAttachments: (items: string[]) => void;
  onPastedImages: (items: PastedImage[]) => void;
  onCapture: (capture: Capture) => void;
  onPickFolder: () => void;
  onPickAttachments?: () => void;
  onChangePermissions?: (input: { preset: ChatPermissionPreset; permissions?: WorkspacePermissions; grantWorkspace?: boolean }) => Promise<void>;
  onRetry: () => void;
  onRetryMessage: (message: Message) => void;
  onContinueMessage?: (message: Message) => void;
  activeStreamMessageId?: string;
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

const partialStopLabels: Record<ExecutionStopReason, string> = {
  completed: 'Завершено',
  partial: 'Відповідь зупинено завчасно',
  budget_exhausted: 'Призупинено через бюджет',
  time_limit_reached: 'Досягнуто ліміт часу',
  token_budget_exhausted: 'Вичерпано бюджет токенів',
  model_load_error: 'Помилка завантаження моделі',
  iteration_limit: 'Досягнуто ліміт ітерацій',
  tool_limit: 'Досягнуто ліміт інструментів',
  no_progress: 'Зупинено через відсутність прогресу',
  permission_denied: 'Немає дозволу',
  dependency_unavailable: 'Недоступна залежність',
  execution_error: 'Помилка генерації',
  user_cancelled: 'Зупинено користувачем',
};

function partialReasonText(stopReason?: ExecutionStopReason, detail?: string): string {
  const base = stopReason ? partialStopLabels[stopReason] : 'Часткова відповідь';
  const suffix = detail && detail !== base && !detail.includes(base) ? ` (${detail})` : '';
  return `${base}${suffix}. Часткову відповідь збережено.`;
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

  return (
    <div className="c2-codeblock message__code">
      <div className="c2-codeblock__copy">
        <IconButton label={copied ? 'Скопійовано' : 'Скопіювати код'} onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </IconButton>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

function DeliveredDocument({ path, text }: { path: string; text: string }) {
  const [preview, setPreview] = useState(false);
  const [copied, setCopied] = useState(false);
  const markdown = /\.(md|markdown)$/iu.test(path);
  return <div className="c2-document">
    <div className="c2-document__tools">
      <strong>{path}</strong>
      {markdown && <button className="c2-btn c2-btn--ghost c2-btn--sm" type="button" onClick={() => setPreview(!preview)}>
        {preview ? 'Оригінал' : 'Перегляд Markdown'}
      </button>}
      <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => void api.copyText(text).then(() => setCopied(true), () => setCopied(false))}>
        <Copy size={13} />{copied ? 'Скопійовано' : 'Копіювати оригінал'}
      </button>
    </div>
    {preview ? <Markdown skipHtml disallowedElements={['img', 'a', 'iframe', 'script', 'style']} unwrapDisallowed>{text}</Markdown>
      : <pre className="c2-document__text" data-testid="document-original">{text}</pre>}
    {!text && <span>Порожній файл</span>}
  </div>;
}

export function Conversation(props: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const prevCount = useRef(0);
  const [showScrollJump, setShowScrollJump] = useState(false);
  const { messages, runs, plans, activeRun, stream, thinking, pending, chat, project, space, text, attachments, pastedImages, capture } = props;
  const readOnly = Boolean(chat?.archived || chat?.deleting);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(54, el.scrollHeight))}px`;
  }, [text]);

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

  const inventoryList = props.inventory ?? [];
  const selectedInv = inventoryList.find(item => item.name === props.model || item.name === props.model + ':latest');
  const hasTextAttachment=attachments.some(path=>!/\.(?:png|jpe?g|webp)$/iu.test(path));
  const hasImageAttachment = attachments.some(p => /\.(?:png|jpe?g|webp)$/iu.test(p)) || pastedImages.length > 0 || capture === 'image';
  const visionUnsupported = Boolean(!props.cloudConsent &&
    hasImageAttachment &&
    selectedInv &&
    !selectedInv.capabilities.vision,
  );
  const lockActive = Boolean(
    props.modelLocked ||
    pending ||
    activeRun?.status === 'running' ||
    plans.some(p => ['planning', 'running', 'paused', 'verifying'].includes(p.status)),
  );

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
  const hasInlineStream = Boolean(pending && props.activeStreamMessageId && messages.some(m => m.id === props.activeStreamMessageId));

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const addedMessage = messages.length > prevCount.current;
    prevCount.current = messages.length;
    if (addedMessage || nearBottom.current) {
      el.scrollTop = el.scrollHeight;
      setShowScrollJump(false);
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight > 140) {
      setShowScrollJump(true);
    }
  }, [messages, stream, pending, activeRun?.operations.length, plans]);

  const activeFolderLabel = space
    ? (project ? `${project.name} / ${space.name}` : space.name)
    : null;

  return (
    <section className="c2-chat conversation" aria-label="Область розмови">
      <div
        className="c2-chat__scroll c2-scroll conversation__scroll"
        ref={scroller}
        onScroll={event => {
          const el = event.currentTarget;
          const isNear = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          nearBottom.current = isNear;
          setShowScrollJump(!isNear && el.scrollHeight > el.clientHeight + 80);
        }}
      >
        {!messages.length && !pending && (
          <div className="c2-welcome welcome">
            <div className="c2-welcome__mark welcome__mark"><Sparkles size={24} /></div>
            <h1 className="c2-welcome__title">Чим займемося?</h1>
            <p className="c2-welcome__sub">Постав запитання, обговори ідею або працюй із кодом у підключеному просторі.</p>
            {activeFolderLabel ? (
              <div className="c2-welcome__pill welcome__context" title={space?.root}>
                <Folder size={14} />
                <span>{activeFolderLabel}</span>
              </div>
            ) : (
              <div className="toolbar">
                <button type="button" className="c2-btn c2-btn--secondary button" onClick={props.onPickFolder}>
                  <Folder size={16} />Вибрати папку
                </button>
              </div>
            )}
          </div>
        )}

        <div className="c2-chat__stream">
          {messages.map(item => {
            const isAutonomous = Boolean(item.autonomous || (chat?.autonomous && item.role === 'assistant' && item.autonomous !== false));
            const cls = item.role === 'user'
              ? (item.status === 'failed' ? 'c2-msg c2-msg--user message message--user message--failed' : 'c2-msg c2-msg--user message message--user')
              : isAutonomous
                ? 'c2-msg c2-msg--agent message message--autonomous'
                : 'c2-msg c2-msg--agent message';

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

            const isStreamingThis = Boolean(pending && props.activeStreamMessageId && item.id === props.activeStreamMessageId);
            const diagnostic=item.role==='assistant' && item.errorDetail===item.content;
            const hasPartial=item.partial && !isStreamingThis && Boolean(item.content.trim()) && !diagnostic;
            const displayedContent = isStreamingThis ? (stream || item.content) : item.content;

            return (
              <div key={item.id} style={{ display: 'grid', gap: 'var(--c2-space-2)' }}>
                {preRun && <ActivityBlock run={preRun} onOpenFile={props.onOpenFile} />}
                <article className={cls} data-partial-message={item.partial && !isStreamingThis && !(diagnostic && (item.stopReason==='dependency_unavailable' || item.stopReason==='user_cancelled')) ? 'true' : undefined}>
                  <div className="c2-msg__meta message__meta">
                    <span className="message__author">{item.role === 'user' ? 'Ти' : isAutonomous ? 'Автономне повідомлення' : 'Continuum'}</span>
                    <span className="message__meta-right">
                      {isStreamingThis && <small className="message__status">Генерується…</small>}
                      {!isStreamingThis && item.status === 'sending' && <small className="message__status">Надсилається…</small>}
                      {item.status === 'failed' && <small className="message__status message__status--error">Помилка надсилання</small>}
                      <time className="message__time">{date(item.created)}</time>
                    </span>
                  </div>
                  <div className="c2-msg__body">
                    {item.document ? <DeliveredDocument path={item.document.path} text={item.content} /> : item.sourceQuestion || diagnostic ? <span>{item.content}</span> : <Markdown rehypePlugins={[rehypeHighlight]} components={{ pre: ({ children }) => <CodeBlock>{children}</CodeBlock>, table: ({ children }) => <table className="c2-msg__table">{children}</table> }}>{displayedContent}</Markdown>}
                  </div>
                  {Boolean(item.images?.length) && <div className="message__images">{item.images?.map((image, index) => <img key={item.attachments?.[index]?.attachmentId ?? index} src={imageSource(image)} alt={'Вкладення ' + (index + 1)} />)}</div>}
                  {item.role === 'assistant' && hasPartial && (
                    <div className="c2-msg__partial-bar" role="status">
                      <div className="c2-msg__partial-reason">{partialReasonText(item.stopReason, item.errorDetail)}</div>
                      <div className="c2-msg__partial-actions">
                        {!readOnly && props.onContinueMessage && (
                          <button type="button" className="c2-btn c2-btn--primary c2-btn--sm" data-testid="continue-response-btn" disabled={pending} onClick={() => props.onContinueMessage!(item)}>
                            <Play size={13} />
                            Продовжити відповідь
                          </button>
                        )}
                        {!readOnly && (
                          <button type="button" className="c2-btn c2-btn--secondary c2-btn--sm" data-testid="retry-response-btn" disabled={pending} onClick={props.onRetry}>
                            <RotateCcw size={13} />
                            Повторити генерацію
                          </button>
                        )}
                        <button type="button" className="c2-btn c2-btn--ghost c2-btn--sm" onClick={() => void api.copyText(item.content)}>
                          <Copy size={13} />
                          Копіювати текст
                        </button>
                      </div>
                    </div>
                  )}
                  {item.status === 'failed' && !readOnly && (
                    <div className="message__retry-row">
                      {item.error && <small className="message__status--error">{item.error}</small>}
                      <button type="button" className="c2-btn c2-btn--secondary c2-btn--sm button" onClick={() => props.onRetryMessage(item)}><RotateCcw size={14} />Повторити</button>
                    </div>
                  )}
                </article>
                {postPlans.map(plan => <PlanBlock key={plan.id} plan={plan} onPause={readOnly ? undefined : props.onPausePlan} onResume={readOnly ? undefined : props.onResumePlan} onUpdateBudget={readOnly ? undefined : props.onUpdatePlanBudget} onCancel={readOnly ? undefined : props.onCancelPlan} onOpenFile={(wsId, path) => props.onOpenFile(wsId, path)} />)}
                {postRuns.map(run => <ActivityBlock key={run.id} run={run} onOpenFile={props.onOpenFile} />)}
              </div>
            );
          })}

          {plans.filter(plan => !renderedPlanIds.has(plan.id)).map(plan => <PlanBlock key={plan.id} plan={plan} onPause={readOnly ? undefined : props.onPausePlan} onResume={readOnly ? undefined : props.onResumePlan} onUpdateBudget={readOnly ? undefined : props.onUpdatePlanBudget} onCancel={readOnly ? undefined : props.onCancelPlan} onOpenFile={(wsId, path) => props.onOpenFile(wsId, path)} />)}
          {activeRun && !renderedRunIds.has(activeRun.id) && <ActivityBlock run={activeRun} onOpenFile={props.onOpenFile} />}
          {thinking && <details className="message__thinking"><summary>Технічний потік thinking</summary><pre>{thinking}</pre></details>}
          {pending && !hasInlineStream && <article className="c2-msg c2-msg--agent message"><div className="c2-msg__meta message__meta"><span className="message__author">Continuum</span></div><div className="c2-msg__body">{stream ? <Markdown rehypePlugins={[rehypeHighlight]} components={{ pre: ({ children }) => <CodeBlock>{children}</CodeBlock>, table: ({ children }) => <table className="c2-msg__table">{children}</table> }}>{stream}</Markdown> : <span className="muted">Обробляю запит…</span>}</div></article>}
          {!readOnly && chat && messages.some(item => item.role === 'user') && !pending && <div style={{ justifySelf: 'start' }}><IconButton label="Повторити відповідь" onClick={props.onRetry}><RotateCcw size={16} /></IconButton></div>}
        </div>
      </div>

      {showScrollJump && (
        <button
          type="button"
          className="c2-btn c2-btn--secondary c2-btn--sm conversation__jump"
          aria-label="Прокрутити донизу"
          onClick={() => {
            if (scroller.current) {
              scroller.current.scrollTop = scroller.current.scrollHeight;
              nearBottom.current = true;
              setShowScrollJump(false);
            }
          }}
        >
          <ArrowDown size={14} />
          <span>Донизу</span>
        </button>
      )}

      {!readOnly && (
        <div className="c2-composer-wrap">
          <form
            className="c2-composer composer"
            onSubmit={props.onSubmit}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault();
              props.onAttachments([...new Set([...attachments, ...Array.from(event.dataTransfer.files).map(api.attachmentPath).filter(Boolean)])].slice(0, 6));
            }}
          >
            {(attachments.length > 0 || pastedImages.length > 0 || capture !== 'off') && (
              <div className="c2-composer__attachments composer__attachments">
                {attachments.map(path => {
                  const fileName = path.split(/[\\/]/u).at(-1) ?? path;
                  return (
                    <button
                      type="button"
                      key={path}
                      className="c2-composer__chip chip composer__chip"
                      title={path}
                      onClick={() => props.onAttachments(attachments.filter(item => item !== path))}
                    >
                      <File size={13} />
                      <span className="c2-composer__chip-name composer__chip-name">{fileName}</span>
                      <X size={12} />
                    </button>
                  );
                })}
                {pastedImages.map(item => (
                  <button
                    type="button"
                    key={item.id}
                    className="c2-composer__chip chip composer__chip"
                    title={item.name}
                    onClick={() => props.onPastedImages(pastedImages.filter(entry => entry.id !== item.id))}
                  >
                    <img className="composer__thumb" src={imageSource(item.data)} alt={item.name} />
                    <span className="c2-composer__chip-name composer__chip-name">{item.name}</span>
                    <X size={12} />
                  </button>
                ))}
                {capture !== 'off' && (
                  <button type="button" className="c2-composer__chip chip composer__chip" onClick={() => props.onCapture('off')}>
                    <span className="c2-composer__chip-name composer__chip-name">{capture === 'image' ? 'Скриншот браузера' : 'Дані сторінки'}</span>
                    <X size={12} />
                  </button>
                )}
              </div>
            )}

            {visionUnsupported && (
              <div className="capability-warning" role="status">
                <AlertTriangle size={14} />
                <span>Модель <strong>{props.model}</strong> не підтвердила підтримку зображень (Vision). Оберіть сумісну модель перед відправленням або надішліть текстовий запит.</span>
              </div>
            )}

            <textarea
              ref={textareaRef}
              className="c2-composer__textarea"
              rows={2}
              aria-label="Повідомлення"
              placeholder="Напиши повідомлення або перетягни файл…"
              value={text}
              onChange={event => props.onText(event.target.value)}
              onPaste={event => void handlePaste(event)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />

            {props.cloudConsent && <div className="chat-provider__options">
              <details>
                <summary>Що бачить модель{!props.cloudConsent.context.history?' · без історії':''}{props.cloudConsent.context.memory?' · з пам’яттю':''}</summary>
                <fieldset className="chat-provider__settings" disabled={lockActive}>
                  <label><input type="checkbox" checked={props.cloudConsent.context.history} onChange={e=>props.cloudConsent?.change({history:e.target.checked})}/> Попередні повідомлення цього чату, навіть після зміни моделі</label>
                  <label><input type="checkbox" checked={props.cloudConsent.context.memory} onChange={e=>props.cloudConsent?.change({memory:e.target.checked})}/> Мої записи пам’яті за темою</label>
                  {hasTextAttachment && <label><input type="checkbox" checked={props.cloudConsent.context.agent} onChange={e=>props.cloudConsent?.change({agent:e.target.checked})}/> Аналіз вкладень інструментами (до двох запитів)</label>}
                </fieldset>
              </details>
              {hasTextAttachment && <span>Вибрані текстові файли передаються до {props.cloudConsent.target}{props.cloudConsent.context.agent?' через результати інструментів':''}.</span>}
              {hasImageAttachment && <span>Вибрані зображення передаються до {props.cloudConsent.target}. Перевірте, чи немає на них приватних даних.</span>}
              <label className="chat-provider__consent">
                <input type="checkbox" checked={props.cloudConsent.enabled} disabled={lockActive}
                  onChange={event=>props.cloudConsent?.toggle(event.currentTarget.checked)}/>
                <span>Без підтверджень до виходу з чату · {props.cloudConsent.target} · включно із зображеннями та знімками інструментів · можливі витрати</span>
              </label>
            </div>}
            <div className="c2-composer__bar composer__controls">
              <IconButton
                label="Додати вкладення"
                dataAttr="composer-attach"
                onClick={() => props.onPickAttachments ? props.onPickAttachments() : undefined}
              >
                <Paperclip size={17} />
              </IconButton>

              <ChatProviderPicker locked={lockActive} routing={props.routing}>
              <ModelSelector
                model={props.model}
                models={props.models}
                inventory={props.inventory}
                compatibilities={props.compatibilities}
                profiles={props.profiles}
                online={props.online}
                locked={lockActive}
                chatId={chat?.id}
                onSelectModel={nextModel => props.onChangeModel?.(nextModel)}
                onOpenModelSettings={props.onOpenModelSettings}
              />

              </ChatProviderPicker>
              {props.onChangePermissions && (
                <ChatPermissionPicker
                  chat={chat}
                  space={space}
                  onApply={props.onChangePermissions}
                  onOpenWorkspace={props.onOpenWorkspace}
                  onPickFolder={props.onPickFolder}
                />
              )}

              <div className="c2-composer__spacer composer__spacer" />

              {pending ? (
                <IconButton label="Зупинити генерацію" dataAttr="composer-stop" onClick={() => void api.stop()}>
                  <CircleStop size={18} />
                </IconButton>
              ) : (
                <button
                  className="c2-composer__send composer__send"
                  type="submit"
                  aria-label="Надіслати"
                  title="Надіслати повідомлення"
                  disabled={props.switchingModel || (!text.trim() && !attachments.length && !pastedImages.length && capture === 'off')}
                >
                  <ArrowUp size={18} />
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

function ChatPermissionPicker({
  chat,
  space,
  onApply,
  onOpenWorkspace,
  onPickFolder,
}: {
  chat?: Chat;
  space?: Workspace;
  onApply: (input: { preset: ChatPermissionPreset; permissions?: WorkspacePermissions; grantWorkspace?: boolean }) => Promise<void>;
  onOpenWorkspace: (workspaceId: string) => void;
  onPickFolder: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [customPerms, setCustomPerms] = useState<WorkspacePermissions>(() => resolveUiEffectivePermissions(chat, space));
  const [pendingGrant, setPendingGrant] = useState<{
    preset: ChatPermissionPreset;
    permissions?: WorkspacePermissions;
    missingKeys: string[];
  } | null>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);

  const currentPreset: ChatPermissionPreset = chat?.permissionPolicy?.preset ?? (space ? 'full' : 'none');
  const effective = resolveUiEffectivePermissions(chat, space);
  const granted = workspaceBasePermissions(space);

  useEffect(() => {
    setCustomPerms(resolveUiEffectivePermissions(chat, space));
    setPendingGrant(null);
  }, [chat?.id, chat?.permissionPolicy?.updatedAt, space?.id, space?.mode, space?.permissions]);

  const handleSelectPreset = async (preset: ChatPermissionPreset) => {
    if (!space) return;
    if (preset === 'none' || preset === 'read_only') {
      setPendingGrant(null);
      await onApply({ preset });
      setOpen(false);
      return;
    }
    const targetPerms = preset === 'custom'
      ? customPerms
      : resolveUiPresetPermissions(preset, Boolean(space.directory), customPerms);
    const missing = requestedUiExceedsWorkspace(targetPerms, granted);
    if (missing.length > 0 && preset !== 'ask') {
      setPendingGrant({
        preset,
        permissions: preset === 'custom' ? targetPerms : undefined,
        missingKeys: missing,
      });
      return;
    }
    setPendingGrant(null);
    await onApply({ preset, permissions: preset === 'custom' ? targetPerms : undefined });
    if (preset !== 'custom') setOpen(false);
  };

  const triggerLabel = space ? chatPresetShortLabels[currentPreset] : 'Без доступу';

  return (
    <div className="permission-picker">
      <button
        ref={anchorRef}
        type="button"
        className="button permission-picker__trigger"
        data-chat-permissions-trigger
        aria-label={`Дозволи чату: ${triggerLabel}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={space ? `${triggerLabel} · ${space.name}` : 'Дозволи цього чату (без папки)'}
        onClick={() => setOpen(prev => !prev)}
      >
        <Shield size={14} />
        <span className="permission-picker__label">{triggerLabel}</span>
        <ChevronDown size={13} />
      </button>
      <OverlayMenu
        open={open}
        onClose={() => { setOpen(false); setPendingGrant(null); }}
        anchorRef={anchorRef}
        role="dialog"
        preferredSide="top"
        align="start"
        minWidth={320}
        maxWidth={410}
        ariaLabel="Дозволи чату"
        anchorIdentity={chat?.id ?? 'new'}
        className="permission-picker__menu"
      >
        <div className="permission-picker__header">
          <strong>Дозволи чату</strong>
          {space ? <small>Робоча папка: {space.name}</small> : <small>Робочу папку не прив’язано — активне лише спілкування.</small>}
        </div>
        {!space && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setOpen(false);
              onPickFolder();
            }}
          >
            <Folder size={14} />Вибрати робочу папку
          </button>
        )}
        {space && (
          <>
            <div className="permission-picker__summary">
              <span>Ефективні права:</span>
              <b>
                {[
                  effective.read && 'читання',
                  (effective.create || effective.edit) && 'зміни',
                  (effective.terminal || effective.git || effective.testBuild) && 'команди',
                  effective.delete && 'видалення',
                ].filter(Boolean).join(', ') || 'лише спілкування'}
              </b>
            </div>
            <div className="permission-picker__presets">
              {chatPermissionPresets.map(preset => (
                <button
                  key={preset}
                  type="button"
                  data-permission-preset={preset}
                  className={'overlay-menu__item permission-picker__preset' + (currentPreset === preset ? ' permission-picker__item--active' : '')}
                  onClick={() => {
                    if (preset === 'custom') {
                      void onApply({ preset: 'custom', permissions: customPerms });
                    } else {
                      void handleSelectPreset(preset);
                    }
                  }}
                >
                  <div className="permission-picker__preset-text">
                    <strong>{chatPresetShortLabels[preset]}</strong>
                    <small>{chatPresetDescriptions[preset]}</small>
                  </div>
                  {currentPreset === preset && <Check size={14} />}
                </button>
              ))}
            </div>
            {currentPreset === 'custom' && (
              <div className="permission-picker__custom">
                <div className="permissions-grid">
                  {permissionLabels.map(([key, label, dirOnly]) => {
                    if (dirOnly && !space.directory) return null;
                    return (
                      <label className="card--row" key={key}>
                        <input
                          type="checkbox"
                          checked={Boolean(customPerms[key])}
                          onChange={event => {
                            const next = { ...customPerms, [key]: event.target.checked };
                            setCustomPerms(next);
                          }}
                        />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => void handleSelectPreset('custom')}
                >
                  Застосувати користувацькі права
                </button>
              </div>
            )}
            {pendingGrant && (
              <div className="permission-picker__confirm" role="alertdialog" aria-label="Підтвердження розширення прав простору">
                <p>Вибраний режим перевищує поточні права робочого простору ({pendingGrant.missingKeys.join(', ')}). Розширити дозвіл простору?</p>
                <div className="toolbar">
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => {
                      const next = pendingGrant;
                      setPendingGrant(null);
                      void onApply({ preset: next.preset, permissions: next.permissions, grantWorkspace: true }).then(() => setOpen(false));
                    }}
                  >
                    Підтвердити розширення
                  </button>
                  <button type="button" className="button" onClick={() => setPendingGrant(null)}>
                    Скасувати
                  </button>
                </div>
              </div>
            )}
            <p className="permission-picker__notice">
              У Windows команди термінала виконуються без ОС-пісочниці з правами поточного користувача. Зниження або відкликання прав діє миттєво.
            </p>
            <div className="permission-picker__footer">
              <button
                type="button"
                className="overlay-menu__item"
                onClick={() => {
                  setOpen(false);
                  onOpenWorkspace(space.id);
                }}
              >
                Детальні права ({space.name})
              </button>
              <button
                type="button"
                className="overlay-menu__item overlay-menu__item--danger"
                onClick={() => void onApply({ preset: 'none' }).then(() => setOpen(false))}
              >
                Відкликати доступ до простору
              </button>
            </div>
          </>
        )}
      </OverlayMenu>
    </div>
  );
}
