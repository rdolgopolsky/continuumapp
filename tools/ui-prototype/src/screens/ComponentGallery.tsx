import { Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Button } from '../components/Button';
import { Checkbox, RadioGroup, Toggle } from '../components/Controls';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  ProgressBar,
  Separator,
  StatusIndicator,
} from '../components/Feedback';
import { Input, SearchInput, Textarea } from '../components/Input';
import { ListItem } from '../components/ListItem';
import { ContextMenu, Dialog } from '../components/Overlay';
import { ScrollPanel } from '../components/ScrollPanel';
import { Tabs } from '../components/Tabs';
import { TreeItem } from '../components/TreeItem';
import { usePrototype } from '../state/store';

const SWATCH_TOKENS = [
  ['--c2-bg-app', 'App background'],
  ['--c2-bg-sidebar', 'Sidebar'],
  ['--c2-bg-panel', 'Panel'],
  ['--c2-bg-elevated', 'Elevated'],
  ['--c2-bg-hover', 'Hover'],
  ['--c2-bg-selected', 'Selected'],
  ['--c2-accent', 'Accent'],
  ['--c2-success', 'Success'],
  ['--c2-warning', 'Warning'],
  ['--c2-danger', 'Danger'],
];

export function ComponentGallery() {
  const { state, dispatch } = usePrototype();
  const [tab, setTab] = useState<'all' | 'forms' | 'overlays'>('all');
  const [toggleOn, setToggleOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [radio, setRadio] = useState('ask');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchorRef = useRef<HTMLButtonElement>(null);

  return (
    <ScrollPanel className="c2-page" data-testid="component-gallery">
      <div className="c2-page__header">
        <div>
          <h1 className="c2-page__title">Component Gallery — Continuum UI 2.0</h1>
          <span className="c2-input-hint">Ізольована демонстрація токенів, компонентів та станів (не є частиною production-навігації).</span>
        </div>
        <div className="c2-page__toolbar">
          <Button
            variant="secondary"
            onClick={() => dispatch({ type: 'SET_THEME', theme: state.theme === 'dark' ? 'light' : 'dark' })}
          >
            {state.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            <span>Тема: {state.theme === 'dark' ? 'Темна' : 'Світла'}</span>
          </Button>
          <Button variant="primary" onClick={() => dispatch({ type: 'SET_SCREEN', screen: 'chat' })}>
            Повернутися до прототипу
          </Button>
        </div>
      </div>

      <div className="c2-surface">
        <strong className="c2-surface__title">Семантичні кольори та акценти</strong>
        <div className="c2-gallery-swatches">
          {SWATCH_TOKENS.map(([token, label]) => (
            <div key={token} className="c2-swatch">
              <div className="c2-swatch__color" style={{ background: `var(${token})` }} />
              <strong>{label}</strong>
              <span className="c2-input-hint">{token}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="c2-gallery-grid">
        <div className="c2-surface">
          <strong className="c2-surface__title">Button (варіанти та стани)</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="icon" label="Іконкова кнопка">
              <Plus size={16} />
            </Button>
            <Button variant="primary" loading>Loading</Button>
            <Button variant="secondary" disabled>Disabled</Button>
          </div>
          <Separator />
          <Tabs
            ariaLabel="Демонстраційні вкладки"
            activeId={tab}
            onSelect={setTab}
            items={[
              { id: 'all', label: 'Усі' },
              { id: 'forms', label: 'Поля' },
              { id: 'overlays', label: 'Overlay', badge: '2' },
            ]}
          />
          <Breadcrumbs items={[{ id: '1', label: 'Continuum Arcade', onClick: () => undefined }, { id: '2', label: 'src/player.ts' }]} />
        </div>

        <div className="c2-surface">
          <strong className="c2-surface__title">Input, Search, Textarea, Validation</strong>
          <Input label="Звичайне поле" placeholder="Введіть значення…" />
          <SearchInput placeholder="Пошук компонентів…" aria-label="Пошук у галереї" />
          <Input label="Помилка валідації" defaultValue="некоректний шлях/" error="Назва не повинна містити /" />
          <Input label="Read-only" defaultValue="Тільки для читання" readOnly />
          <Textarea label="Багаторядкове поле" defaultValue="Демонстраційний текст" />
        </div>

        <div className="c2-surface">
          <strong className="c2-surface__title">Controls, Status, Progress</strong>
          <Toggle label="Автозбереження редактора" checked={toggleOn} onChange={setToggleOn} />
          <Checkbox label="Стежити за агентом" checked={checked} onChange={setChecked} />
          <RadioGroup
            name="gallery-perm"
            value={radio}
            onChange={setRadio}
            options={[
              { value: 'read', label: 'Тільки читання', description: 'Безпечний перегляд' },
              { value: 'ask', label: 'За дозволом', description: 'Підтвердження змін' },
            ]}
          />
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <StatusIndicator tone="success" label="Онлайн" />
            <StatusIndicator tone="warning" label="Увага" />
            <StatusIndicator tone="danger" label="Помилка" />
            <StatusIndicator tone="accent" label="Активний" />
          </div>
          <ProgressBar value={68} ariaLabel="Прогрес у галереї" />
        </div>

        <div className="c2-surface">
          <strong className="c2-surface__title">Tree, List, Overlays & States</strong>
          <div role="tree" aria-label="Демонстраційне дерево">
            <TreeItem name="src" path="src" depth={0} isFolder expanded onClick={() => undefined} />
            <TreeItem
              name="player.ts"
              path="src/player.ts"
              depth={1}
              isFolder={false}
              selected
              gitStatus="M"
              agentActivity={{ kind: 'editing', label: 'Редагує', active: true }}
              onClick={() => undefined}
            />
          </div>
          <ListItem title="Приклад рядка списку" subtitle="Додатковий опис" selected />
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button buttonRef={menuAnchorRef} variant="secondary" size="sm" onClick={() => setMenuOpen(prev => !prev)}>
              Context Menu
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setDialogOpen(true)}>
              Modal Dialog
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => dispatch({ type: 'PUSH_TOAST', toast: { tone: 'success', message: 'Toast зі стеку UI 2.0' } })}
            >
              Показати Toast
            </Button>
          </div>
          <EmptyState title="Empty State" description="Компактне повідомлення порожнього стану." />
          <LoadingState label="Loading State…" />
          <ErrorState message="Error State: демонстрація повідомлення про збій." />
        </div>
      </div>

      <ContextMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchorRef={menuAnchorRef}
        ariaLabel="Демонстраційне контекстне меню"
        items={[
          { id: '1', label: 'Стандартна дія', onSelect: () => undefined },
          { id: '2', label: 'Видалити', icon: <Trash2 size={14} />, danger: true, separatorBefore: true, onSelect: () => undefined },
        ]}
      />

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Демонстраційний діалог"
        footer={
          <div className="c2-dialog__footer-group" style={{ marginLeft: 'auto' }}>
            <Button variant="primary" onClick={() => setDialogOpen(false)}>
              Зрозуміло
            </Button>
          </div>
        }
      >
        <p>Перевірка focus trap, Escape, повернення фокуса та семантичної поверхні діалогу.</p>
      </Dialog>
    </ScrollPanel>
  );
}
