import { Check, Copy, Folder, Sparkles } from 'lucide-react';
import { useState } from 'react';
import Markdown from 'react-markdown';
import { Button } from '../components/Button';
import { ScrollPanel } from '../components/ScrollPanel';
import { usePrototype } from '../state/store';
import { AgentActivity } from './AgentActivity';
import { MessageComposer } from './MessageComposer';

export function ChatScreen() {
  const { state, dispatch } = usePrototype();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const activeChat = state.chats.find(c => c.id === state.activeChatId);
  const chatMessages = state.messages.filter(m => m.chatId === state.activeChatId);

  const copyMessage = (id: string, text: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(text).catch(() => undefined);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1400);
  };

  return (
    <section className="c2-chat" aria-label="Область розмови">
      <ScrollPanel className="c2-chat__scroll">
        {chatMessages.length === 0 ? (
          <div className="c2-welcome">
            <div className="c2-welcome__mark" aria-hidden="true">
              <Sparkles size={24} />
            </div>
            <h1 className="c2-welcome__title">Чим займемося?</h1>
            <p className="c2-welcome__sub">
              {activeChat?.temporary
                ? 'Тимчасовий чат ізольований від запису в довгострокову пам’ять.'
                : 'Опишіть завдання, прикріпіть демонстраційні файли або оберіть режим роботи.'}
            </p>
            <span className="c2-welcome__pill">
              <Folder size={14} aria-hidden="true" />
              <span>{activeChat?.folderPath ?? 'Без робочої папки (лише розмова)'}</span>
            </span>
          </div>
        ) : (
          <div className="c2-chat__stream">
            {chatMessages.map(msg => (
              <article
                key={msg.id}
                className={`c2-msg ${msg.role === 'user' ? 'c2-msg--user' : 'c2-msg--agent'}`}
                aria-label={msg.role === 'user' ? 'Повідомлення користувача' : 'Відповідь агента'}
              >
                <div className="c2-msg__meta">
                  <span>{msg.role === 'user' ? 'Ви' : 'Continuum'} · {msg.timestamp}</span>
                  <span className="c2-msg__actions">
                    <Button
                      variant="icon"
                      size="sm"
                      label="Скопіювати повідомлення"
                      onClick={() => copyMessage(msg.id, msg.content)}
                    >
                      {copiedId === msg.id ? <Check size={14} /> : <Copy size={14} />}
                    </Button>
                  </span>
                </div>

                {msg.attachments && msg.attachments.length > 0 ? (
                  <div className="c2-composer__attachments">
                    {msg.attachments.map(att => (
                      <span key={att.id} className="c2-badge c2-badge--accent">
                        {att.name}
                      </span>
                    ))}
                  </div>
                ) : null}

                {msg.run ? <AgentActivity run={msg.run} /> : null}

                <div className="c2-msg__body">
                  <Markdown
                    components={{
                      pre: ({ children }) => (
                        <div className="c2-codeblock">
                          <pre>{children}</pre>
                        </div>
                      ),
                      table: ({ children }) => <table className="c2-msg__table">{children}</table>,
                      a: ({ href, children }) => {
                        if (href?.startsWith('c2://file/')) {
                          const targetPath = href.slice('c2://file/'.length);
                          return (
                            <button
                              type="button"
                              style={{ color: 'var(--c2-accent-text)', textDecoration: 'underline' }}
                              onClick={() => dispatch({ type: 'OPEN_EDITOR_FILE', path: targetPath })}
                            >
                              {children}
                            </button>
                          );
                        }
                        return <a href={href}>{children}</a>;
                      },
                    }}
                  >
                    {msg.content}
                  </Markdown>
                </div>
              </article>
            ))}
          </div>
        )}
      </ScrollPanel>
      <MessageComposer />
    </section>
  );
}
