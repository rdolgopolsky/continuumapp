import { Bell, CheckCircle2, Clock, Pause, Play, Sparkles, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/Button';
import { ProgressBar, StatusIndicator } from '../components/Feedback';
import { SearchInput } from '../components/Input';
import { ListItem } from '../components/ListItem';
import { ScrollPanel } from '../components/ScrollPanel';
import { Toggle } from '../components/Controls';
import { usePrototype } from '../state/store';

export function InboxScreen() {
  const { state, dispatch } = usePrototype();
  const [filterUnread, setFilterUnread] = useState(false);
  const [selectedId, setSelectedId] = useState(state.inbox[0]?.id ?? '');
  const visible = state.inbox.filter(item => (!filterUnread ? true : item.unread));
  const active = visible.find(item => item.id === selectedId) ?? visible[0];

  return (
    <ScrollPanel className="c2-page" data-testid="screen-inbox">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Вхідні</h1>
        <div className="c2-page__toolbar">
          <Button variant={filterUnread ? 'primary' : 'secondary'} size="sm" onClick={() => setFilterUnread(prev => !prev)}>
            Лише непрочитані ({state.inbox.filter(i => i.unread).length})
          </Button>
        </div>
      </div>

      <div className="c2-master-detail">
        <div className="c2-surface">
          {(['Сьогодні', 'Раніше'] as const).map(group => {
            const items = visible.filter(i => i.group === group);
            if (!items.length) return null;
            return (
              <div key={group} style={{ display: 'grid', gap: '4px' }}>
                <span className="c2-input-label">{group}</span>
                {items.map(item => (
                  <ListItem
                    key={item.id}
                    title={item.title}
                    subtitle={`${item.source} · ${item.timestamp}`}
                    icon={<Bell size={14} style={{ color: item.unread ? 'var(--c2-accent)' : 'var(--c2-text-muted)' }} />}
                    selected={active?.id === item.id}
                    trailing={item.unread ? <span className="c2-sidebar__unread-dot" aria-label="Непрочитане" /> : null}
                    onClick={() => {
                      setSelectedId(item.id);
                      if (item.unread) dispatch({ type: 'MARK_INBOX_READ', id: item.id });
                    }}
                  />
                ))}
              </div>
            );
          })}
        </div>

        {active ? (
          <div className="c2-surface">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <strong className="c2-surface__title">{active.title}</strong>
              <span className="c2-badge">{active.timestamp}</span>
            </div>
            <span className="c2-input-hint">Джерело: {active.source}</span>
            <p>{active.preview}</p>
            {active.chatId ? (
              <div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => dispatch({ type: 'SELECT_CHAT', chatId: active.chatId! })}
                >
                  Відкрити пов’язаний чат
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </ScrollPanel>
  );
}

export function TasksScreen() {
  const { state } = usePrototype();
  const [filter, setFilter] = useState<'all' | 'active' | 'queued' | 'paused' | 'completed' | 'failed'>('all');
  const items = state.tasks.filter(t => (filter === 'all' ? true : t.status === filter));

  const statusLabels = {
    active: 'Активне',
    queued: 'Очікує',
    paused: 'Призупинено',
    completed: 'Завершено',
    failed: 'Помилка',
  };

  return (
    <ScrollPanel className="c2-page" data-testid="screen-tasks">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Завдання</h1>
        <div className="c2-page__toolbar">
          {(['all', 'active', 'queued', 'paused', 'completed', 'failed'] as const).map(key => (
            <Button key={key} variant={filter === key ? 'primary' : 'ghost'} size="sm" onClick={() => setFilter(key)}>
              {key === 'all' ? 'Усі' : statusLabels[key]}
            </Button>
          ))}
        </div>
      </div>

      <div className="c2-surface">
        {items.map(task => (
          <div key={task.id} style={{ display: 'grid', gap: '6px', padding: '8px 0', borderBottom: '1px solid var(--c2-border-subtle)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {task.status === 'completed' ? (
                  <CheckCircle2 size={15} style={{ color: 'var(--c2-success)' }} aria-hidden="true" />
                ) : task.status === 'failed' ? (
                  <XCircle size={15} style={{ color: 'var(--c2-danger)' }} aria-hidden="true" />
                ) : task.status === 'paused' ? (
                  <Pause size={15} style={{ color: 'var(--c2-warning)' }} aria-hidden="true" />
                ) : task.status === 'active' ? (
                  <Play size={15} style={{ color: 'var(--c2-accent)' }} aria-hidden="true" />
                ) : (
                  <Clock size={15} style={{ color: 'var(--c2-text-muted)' }} aria-hidden="true" />
                )}
                <strong>{task.title}</strong>
                <span className="c2-badge">{task.project}</span>
              </div>
              <StatusIndicator
                tone={task.status === 'completed' ? 'success' : task.status === 'failed' ? 'danger' : task.status === 'paused' ? 'warning' : 'accent'}
                label={`${statusLabels[task.status]} · ${task.updatedAt}`}
              />
            </div>
            <span className="c2-input-hint">{task.summary}</span>
            <ProgressBar value={task.progress} tone={task.status === 'failed' ? 'danger' : task.status === 'completed' ? 'success' : 'accent'} ariaLabel={task.title} />
          </div>
        ))}
      </div>
    </ScrollPanel>
  );
}

export function MemoryScreen() {
  const { state } = usePrototype();
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'Усі' | 'Глобальна' | 'Проєктна'>('Усі');
  const [selectedId, setSelectedId] = useState(state.memories[0]?.id ?? '');

  const filtered = state.memories.filter(m => {
    if (scopeFilter !== 'Усі' && m.scope !== scopeFilter) return false;
    const q = query.trim().toLowerCase();
    return !q || m.title.toLowerCase().includes(q) || m.content.toLowerCase().includes(q);
  });
  const active = filtered.find(m => m.id === selectedId) ?? filtered[0];

  return (
    <ScrollPanel className="c2-page" data-testid="screen-memory">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Пам’ять</h1>
        <div className="c2-page__toolbar">
          <SearchInput placeholder="Пошук спогадів…" aria-label="Пошук у пам’яті" value={query} onChange={e => setQuery(e.target.value)} />
          {(['Усі', 'Глобальна', 'Проєктна'] as const).map(sc => (
            <Button key={sc} variant={scopeFilter === sc ? 'primary' : 'ghost'} size="sm" onClick={() => setScopeFilter(sc)}>
              {sc}
            </Button>
          ))}
        </div>
      </div>

      <div className="c2-master-detail">
        <div className="c2-surface">
          {filtered.map(item => (
            <ListItem
              key={item.id}
              title={item.title}
              subtitle={`${item.origin} · ${item.scope}${item.projectName ? ` (${item.projectName})` : ''}`}
              selected={active?.id === item.id}
              onClick={() => setSelectedId(item.id)}
            />
          ))}
        </div>
        {active ? (
          <div className="c2-surface">
            <strong className="c2-surface__title">{active.title}</strong>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <span className="c2-badge c2-badge--accent">{active.scope}</span>
              <span className="c2-badge">{active.origin}</span>
              <span className="c2-badge">{active.updatedAt}</span>
            </div>
            <p>{active.content}</p>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {active.tags.map(tag => (
                <span key={tag} className="c2-badge">
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </ScrollPanel>
  );
}

export function SkillsScreen() {
  const { state, dispatch } = usePrototype();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Усі');
  const [selectedId, setSelectedId] = useState(state.skills[0]?.id ?? '');

  const categories = ['Усі', 'Архітектура', 'Фронтенд', 'Тестування', 'Інструменти'];
  const filtered = state.skills.filter(sk => {
    if (category !== 'Усі' && sk.category !== category) return false;
    const q = query.trim().toLowerCase();
    return !q || sk.name.toLowerCase().includes(q) || sk.slug.toLowerCase().includes(q);
  });
  const active = filtered.find(s => s.id === selectedId) ?? filtered[0];

  return (
    <ScrollPanel className="c2-page" data-testid="screen-skills">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Навички (Skills)</h1>
        <div className="c2-page__toolbar">
          <SearchInput placeholder="Пошук навички…" aria-label="Пошук навичок" value={query} onChange={e => setQuery(e.target.value)} />
          {categories.map(cat => (
            <Button key={cat} variant={category === cat ? 'primary' : 'ghost'} size="sm" onClick={() => setCategory(cat)}>
              {cat}
            </Button>
          ))}
        </div>
      </div>

      <div className="c2-master-detail">
        <div className="c2-surface">
          {filtered.map(skill => (
            <ListItem
              key={skill.id}
              title={skill.name}
              subtitle={`$${skill.slug} · ${skill.category}`}
              icon={<Sparkles size={14} style={{ color: skill.enabled ? 'var(--c2-accent)' : 'var(--c2-text-muted)' }} />}
              selected={active?.id === skill.id}
              trailing={<span className={`c2-badge ${skill.enabled ? 'c2-badge--success' : ''}`}>{skill.enabled ? 'Активна' : 'Вимкнена'}</span>}
              onClick={() => setSelectedId(skill.id)}
            />
          ))}
        </div>
        {active ? (
          <div className="c2-surface">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <strong className="c2-surface__title">{active.name}</strong>
              <span className="c2-badge">${active.slug}</span>
            </div>
            <p>{active.description}</p>
            <Toggle
              label="Увімкнути навичку глобально"
              checked={active.enabled}
              onChange={() => dispatch({ type: 'TOGGLE_SKILL_ENABLED', id: active.id })}
            />
            <details className="c2-surface">
              <summary style={{ cursor: 'pointer', fontWeight: 500 }}>Інструкція (SKILL.md)</summary>
              <pre style={{ marginTop: '8px', whiteSpace: 'pre-wrap' }}>{active.markdown}</pre>
            </details>
          </div>
        ) : null}
      </div>
    </ScrollPanel>
  );
}

export function AutonomyScreen() {
  const { state, dispatch } = usePrototype();
  const a = state.autonomy;

  return (
    <ScrollPanel className="c2-page" data-testid="screen-autonomy">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Автономність</h1>
        <Button variant={a.enabled ? 'danger' : 'primary'} onClick={() => dispatch({ type: 'TOGGLE_AUTONOMY' })}>
          {a.enabled ? 'Призупинити автономні цикли' : 'Увімкнути автономні цикли (демо)'}
        </Button>
      </div>

      <div className="c2-master-detail">
        <div className="c2-surface">
          <strong className="c2-surface__title">Загальний стан</strong>
          <div className="c2-kv-row">
            <span className="c2-kv-row__key">Статус</span>
            <StatusIndicator tone={a.enabled ? 'success' : 'warning'} label={a.statusLabel} />
          </div>
          <div className="c2-kv-row">
            <span className="c2-kv-row__key">Наступний цикл</span>
            <span className="c2-kv-row__val">{a.nextCycleLabel}</span>
          </div>
          <div className="c2-kv-row">
            <span className="c2-kv-row__key">Тихі години</span>
            <span className="c2-kv-row__val">{a.quietHours}</span>
          </div>

          <strong className="c2-surface__title" style={{ marginTop: '8px' }}>Обмеження та політики</strong>
          {a.policies.map(pol => (
            <div key={pol.id} className="c2-kv-row">
              <span>{pol.title}</span>
              <span className="c2-badge c2-badge--success">{pol.allowed ? 'Захищено' : 'Вимкнено'}</span>
            </div>
          ))}
        </div>

        <div className="c2-surface">
          <strong className="c2-surface__title">Фонові завдання та останні рішення</strong>
          {a.backgroundTasks.map(task => (
            <div key={task.id} className="c2-kv-row">
              <span>{task.title}</span>
              <span className="c2-badge">{task.status}</span>
            </div>
          ))}
          <strong className="c2-surface__title" style={{ marginTop: '8px' }}>Журнал рішень</strong>
          {a.recentDecisions.map(dec => (
            <div key={dec.id} style={{ padding: '4px 0', borderTop: '1px solid var(--c2-border-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 500 }}>
                <span>{dec.decision}</span>
                <span className="c2-input-hint">{dec.time}</span>
              </div>
              <span className="c2-input-hint">{dec.reason}</span>
            </div>
          ))}
        </div>
      </div>
    </ScrollPanel>
  );
}

export function ExperimentScreen() {
  const { state, dispatch } = usePrototype();

  return (
    <ScrollPanel className="c2-page" data-testid="screen-experiment">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Експеримент</h1>
        <span className="c2-badge c2-badge--accent">Ізольовані демонстраційні функції</span>
      </div>

      <div className="c2-surface">
        {state.experiments.map(exp => (
          <div key={exp.id} style={{ display: 'grid', gap: '6px', padding: '8px 0', borderBottom: '1px solid var(--c2-border-subtle)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <strong>{exp.title}</strong>
              <span className={`c2-badge ${exp.enabled ? 'c2-badge--accent' : ''}`}>{exp.status}</span>
            </div>
            <p className="c2-input-hint">{exp.description}</p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="c2-input-hint">{exp.metricsSummary}</span>
              <Toggle
                label="Активувати у демонстрації"
                checked={exp.enabled}
                onChange={() => dispatch({ type: 'TOGGLE_EXPERIMENT', id: exp.id })}
              />
            </div>
          </div>
        ))}
      </div>
    </ScrollPanel>
  );
}

export function ActivityLogScreen() {
  const { state } = usePrototype();
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<'all' | 'info' | 'success' | 'warning' | 'error'>('all');
  const [selectedId, setSelectedId] = useState(state.auditLogs[0]?.id ?? '');

  const filtered = state.auditLogs.filter(item => {
    if (severity !== 'all' && item.severity !== severity) return false;
    const q = query.trim().toLowerCase();
    return !q || item.message.toLowerCase().includes(q) || item.category.toLowerCase().includes(q);
  });
  const active = filtered.find(i => i.id === selectedId) ?? filtered[0];

  return (
    <ScrollPanel className="c2-page" data-testid="screen-log">
      <div className="c2-page__header">
        <h1 className="c2-page__title">Журнал активності</h1>
        <div className="c2-page__toolbar">
          <SearchInput placeholder="Фільтр подій…" aria-label="Пошук у журналі" value={query} onChange={e => setQuery(e.target.value)} />
          {(['all', 'info', 'success', 'warning', 'error'] as const).map(sev => (
            <Button key={sev} variant={severity === sev ? 'primary' : 'ghost'} size="sm" onClick={() => setSeverity(sev)}>
              {sev === 'all' ? 'Усі' : sev}
            </Button>
          ))}
        </div>
      </div>

      <div className="c2-master-detail">
        <div className="c2-surface">
          {filtered.map(item => (
            <ListItem
              key={item.id}
              title={item.message}
              subtitle={`${item.time} · ${item.category}`}
              selected={active?.id === item.id}
              trailing={<span className={`c2-badge ${item.severity === 'error' ? 'c2-badge--danger' : item.severity === 'warning' ? 'c2-badge--warning' : item.severity === 'success' ? 'c2-badge--success' : ''}`}>{item.severity}</span>}
              onClick={() => setSelectedId(item.id)}
            />
          ))}
        </div>
        {active ? (
          <div className="c2-surface">
            <strong className="c2-surface__title">Деталі події</strong>
            <div className="c2-kv-row">
              <span className="c2-kv-row__key">Час</span>
              <span className="c2-kv-row__val">{active.time}</span>
            </div>
            <div className="c2-kv-row">
              <span className="c2-kv-row__key">Категорія</span>
              <span className="c2-kv-row__val">{active.category}</span>
            </div>
            <p>{active.detail}</p>
          </div>
        ) : null}
      </div>
    </ScrollPanel>
  );
}
