import { RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { StatusIndicator } from '../components/Feedback';
import { Dialog } from '../components/Overlay';
import {
  SettingNumberInput,
  SettingRadioCard,
  SettingRow,
  SettingSelect,
  SettingsSaveStatus,
  SettingToggle,
} from '../components/settings/SettingRow';
import { SettingsLayout } from '../components/settings/SettingsLayout';
import { SettingsNavigation } from '../components/settings/SettingsNavigation';
import { SettingsSearch } from '../components/settings/SettingsSearch';
import {
  SettingsAdvancedSection,
  SettingsGroup,
  SettingsSection,
} from '../components/settings/SettingsSection';
import { SETTINGS_CATEGORIES } from '../fixtures/settings-meta';
import type { SettingMetadataEntry } from '../fixtures/settings-meta';
import { usePrototype } from '../state/store';
import type {
  DemoSettings,
  ResourceMode,
  SettingsCategoryId,
  SettingsSaveState,
  TaskBudgetMode,
  ThemeMode,
  ThinkingMode,
} from '../state/types';

function readInitialSettingsParams(): {
  section: SettingsCategoryId;
  search: string;
  devOverride?: boolean;
} {
  if (typeof window === 'undefined') return { section: 'general', search: '' };
  const params = new URLSearchParams(window.location.search);
  const rawSec = params.get('section') as SettingsCategoryId | null;
  const valid = SETTINGS_CATEGORIES.some(c => c.id === rawSec);
  const dev = params.get('dev');
  return {
    section: valid && rawSec ? rawSec : 'general',
    search: params.get('search') ?? '',
    devOverride: dev === 'on' ? true : dev === 'off' ? false : undefined,
  };
}

export function SettingsScreen() {
  const { state, dispatch } = usePrototype();
  const initialRef = useRef(readInitialSettingsParams());
  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(initialRef.current.section);
  const [searchQuery, setSearchQuery] = useState(initialRef.current.search);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SettingsSaveState>('idle');
  const [legacyAuditOpen, setLegacyAuditOpen] = useState(false);
  const [hwRefreshing, setHwRefreshing] = useState(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const s = state.settings;

  useEffect(() => {
    const dev = initialRef.current.devOverride;
    if (dev !== undefined) {
      dispatch({
        type: 'PATCH_SETTINGS',
        patch: { developerMode: dev, resourceMode: dev ? 'manual' : 'auto' },
      });
    }
    return () => {
      if (saveTimerRef.current !== undefined) window.clearTimeout(saveTimerRef.current);
    };
  }, [dispatch]);

  const patchSettings = (patch: Partial<DemoSettings>, requiresRestart = false) => {
    dispatch({ type: 'PATCH_SETTINGS', patch });
    setSaveStatus(requiresRestart ? 'restart_required' : 'saved');
    if (saveTimerRef.current !== undefined) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      setSaveStatus('idle');
    }, 2600);
  };

  const handleValidityChange = (valid: boolean) => {
    if (!valid) setSaveStatus('invalid');
  };

  const handleSearchSelect = (entry: SettingMetadataEntry) => {
    setActiveCategory(entry.categoryId);
    setHighlightedId(entry.id);
    window.setTimeout(() => {
      const targetRow = document.getElementById(entry.id);
      if (!targetRow) return;
      targetRow.scrollIntoView({ block: 'nearest' });
      const focusable = targetRow.querySelector<HTMLElement>(
        'button, input, select, [tabindex]:not([tabindex="-1"])',
      );
      focusable?.focus();
    }, 30);
  };

  const eligibleModels = state.models.filter(m => m.selectable);
  const performanceCardValue: Exclude<ResourceMode, 'manual'> =
    s.resourceMode === 'economy' || s.resourceMode === 'performance' ? s.resourceMode : 'auto';

  return (
    <SettingsLayout
      searchBar={
        <SettingsSearch
          query={searchQuery}
          onQueryChange={setSearchQuery}
          onSelectResult={handleSearchSelect}
        />
      }
      saveStatus={<SettingsSaveStatus status={saveStatus} />}
      navigation={<SettingsNavigation activeCategory={activeCategory} onSelect={setActiveCategory} />}
    >
      {activeCategory === 'general' ? (
        <SettingsSection
          title="Загальні"
          description="Системна поведінка застосунку та налаштування зовнішнього вигляду."
        >
          <SettingsGroup title="Поведінка застосунку">
            <SettingRow
              settingId="setting-language"
              label="Мова інтерфейсу"
              description="Єдина підтримувана локалізація інтерфейсу та документації Continuum."
              highlighted={highlightedId === 'setting-language'}
              control={<span className="c2-badge">Українська (read-only)</span>}
            />
            <SettingToggle
              settingId="setting-tray"
              label="Згортати у системний трей"
              description="Замість повного виходу при закритті вікна залишає застосунок у системному треї Windows."
              checked={s.tray}
              highlighted={highlightedId === 'setting-tray'}
              onChange={tray => patchSettings({ tray })}
            />
            <SettingToggle
              settingId="setting-autostart"
              label="Автозапуск при вході у Windows"
              description="Запускати Continuum автоматично після входу користувача в систему."
              checked={s.autoStart}
              highlighted={highlightedId === 'setting-autostart'}
              onChange={autoStart => patchSettings({ autoStart }, true)}
            />
            <SettingToggle
              settingId="setting-notifications"
              label="Системні сповіщення Windows"
              description="Показувати нативні сповіщення про завершення фонових завдань і повідомлення у Вхідні."
              checked={s.notifications}
              highlighted={highlightedId === 'setting-notifications'}
              onChange={notifications => patchSettings({ notifications })}
            />
            <SettingToggle
              settingId="setting-browser-auto"
              label="Автоматично відкривати панель браузера агента"
              description="Перемикає праву область у вбудований браузер, коли агент відкриває вебвкладку."
              checked={s.browserAutoOpen}
              highlighted={highlightedId === 'setting-browser-auto'}
              onChange={browserAutoOpen => patchSettings({ browserAutoOpen })}
            />
            <SettingRow
              label="Ярлик на робочому столі Windows"
              description="Створює ярлик запуску Continuum із поточної директорії застосунку."
              control={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    dispatch({
                      type: 'PUSH_TOAST',
                      toast: { tone: 'info', message: 'Ізольований режим: створення ярлика доступне в desktop Windows.' },
                    })
                  }
                >
                  Створити ярлик (демо)
                </Button>
              }
            />
          </SettingsGroup>

          <SettingsGroup title="Зовнішній вигляд">
            <SettingRow
              settingId="setting-theme"
              label="Тема оформлення"
              description="Миттєво застосовується до всього інтерфейсу Continuum зі збереженням фіолетового акценту."
              highlighted={highlightedId === 'setting-theme'}
              verticalControl
              control={
                <SettingRadioCard<ThemeMode>
                  ariaLabel="Вибір теми оформлення"
                  columns={2}
                  value={state.theme}
                  onChange={theme => patchSettings({ defaultTheme: theme })}
                  options={[
                    {
                      value: 'dark',
                      label: 'Темна',
                      description: 'Комфортна контрастність для тривалої роботи з кодом та терміналом.',
                      preview: (
                        <div className="c2-theme-mini c2-theme-mini--dark" aria-hidden="true">
                          <div className="c2-theme-mini__side">
                            <div className="c2-theme-mini__bar" />
                            <div className="c2-theme-mini__bar" />
                          </div>
                          <div className="c2-theme-mini__main">
                            <div className="c2-theme-mini__bar" style={{ width: '72%' }} />
                            <div className="c2-theme-mini__accent" />
                          </div>
                        </div>
                      ),
                    },
                    {
                      value: 'light',
                      label: 'Світла',
                      description: 'Денна палітра з делікатними поверхнями та високою читабельністю.',
                      preview: (
                        <div className="c2-theme-mini c2-theme-mini--light" aria-hidden="true">
                          <div className="c2-theme-mini__side">
                            <div className="c2-theme-mini__bar" />
                            <div className="c2-theme-mini__bar" />
                          </div>
                          <div className="c2-theme-mini__main">
                            <div className="c2-theme-mini__bar" style={{ width: '72%' }} />
                            <div className="c2-theme-mini__accent" />
                          </div>
                        </div>
                      ),
                    },
                  ]}
                />
              }
            />

            <SettingSelect
              settingId="setting-density"
              label="Щільність інтерфейсу"
              description="Визначає компактність списків, рядків навігації та робочих панелей."
              value={s.density}
              highlighted={highlightedId === 'setting-density'}
              options={[
                { value: 'compact', label: 'Компактна (за замовчуванням)' },
                { value: 'comfortable', label: 'Комфортна' },
              ]}
              onChange={val => patchSettings({ density: val as 'compact' | 'comfortable' })}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {activeCategory === 'models' ? (
        <SettingsSection
          title="Моделі та продуктивність"
          description="Керування локальними моделями Ollama, ресурсами та автоматичним підбором параметрів."
        >
          <SettingsGroup
            title="Обладнання"
            description="У прототипі показано демонстраційні показники, а не живу системну телеметрію."
          >
            <div className="c2-settings-hw" aria-label="Демонстраційна конфігурація обладнання">
              <div className="c2-settings-hw__cell">
                <span className="c2-settings-hw__label">CPU (fixture)</span>
                <span className="c2-settings-hw__val">8 ядер / 16 потоків</span>
              </div>
              <div className="c2-settings-hw__cell">
                <span className="c2-settings-hw__label">GPU (fixture)</span>
                <span className="c2-settings-hw__val">Demo RTX 4070</span>
              </div>
              <div className="c2-settings-hw__cell">
                <span className="c2-settings-hw__label">RAM (fixture)</span>
                <span className="c2-settings-hw__val">32.0 ГБ</span>
              </div>
              <div className="c2-settings-hw__cell">
                <span className="c2-settings-hw__label">VRAM (fixture)</span>
                <span className="c2-settings-hw__val">12.0 ГБ Dedicated</span>
              </div>
              <div className="c2-settings-hw__cell">
                <span className="c2-settings-hw__label">Стан Ollama</span>
                <StatusIndicator
                  tone={state.ollamaOnline ? 'success' : 'danger'}
                  label={state.ollamaOnline ? 'Онлайн (fixture)' : 'Офлайн (fixture)'}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="c2-badge c2-badge--accent">Демо-дані обладнання (fixture)</span>
              <Button
                variant="secondary"
                size="sm"
                loading={hwRefreshing}
                onClick={() => {
                  setHwRefreshing(true);
                  window.setTimeout(() => {
                    setHwRefreshing(false);
                    dispatch({ type: 'PUSH_TOAST', toast: { tone: 'info', message: 'Оновлено демонстраційний знімок обладнання.' } });
                  }, 250);
                }}
              >
                <RefreshCw size={13} /> Оновити (демо)
              </Button>
            </div>
          </SettingsGroup>

          <SettingsGroup title="Режим продуктивності">
            {s.developerMode ? (
              <div className="c2-settings-banner">
                <span>Активний ручний режим розробника (`manual`) — вибір картки поверне автоматичне керування.</span>
                <Button variant="ghost" size="sm" onClick={() => setActiveCategory('developer')}>
                  Відкрити «Для розробників»
                </Button>
              </div>
            ) : null}

            <SettingRow
              settingId="setting-adaptive-mode"
              label="Стратегія автоматичного підбору"
              description="Continuum автоматично підбирає розмір контексту та кроки виконання відповідно до обладнання і моделі."
              highlighted={highlightedId === 'setting-adaptive-mode'}
              verticalControl
              control={
                <SettingRadioCard<Exclude<ResourceMode, 'manual'>>
                  ariaLabel="Режим продуктивності"
                  columns={3}
                  value={performanceCardValue}
                  onChange={mode => patchSettings({ resourceMode: mode, developerMode: false })}
                  options={[
                    {
                      value: 'economy',
                      label: 'Економний',
                      description: 'Менший контекст і знижене навантаження на VRAM для стабільної роботи у фоні.',
                    },
                    {
                      value: 'auto',
                      label: 'Збалансований',
                      description: 'Оптимальний баланс швидкості, точності та пам’яті для більшості завдань.',
                    },
                    {
                      value: 'performance',
                      label: 'Максимальна продуктивність',
                      description: 'Ширший контекст і агресивніше використання доступної відеопам’яті.',
                    },
                  ]}
                />
              }
            />
          </SettingsGroup>

          <SettingsGroup title="Великі моделі та кешування">
            <SettingToggle
              settingId="setting-cpu-offload"
              label="Дозволити більші моделі"
              technicalKey="allowCpuOffload"
              description="Використовувати оперативну пам'ять і процесор, якщо відеопам'яті недостатньо. Це може знизити швидкість роботи."
              checked={s.allowCpuOffload}
              highlighted={highlightedId === 'setting-cpu-offload'}
              onChange={allowCpuOffload => patchSettings({ allowCpuOffload })}
            />
            <SettingToggle
              settingId="setting-keep-warm"
              label="Утримувати модель у пам’яті"
              technicalKey="keepModelWarm"
              description="Зменшує затримку між послідовними запитами, утримуючи модель завантаженою в Ollama."
              checked={s.keepModelWarm}
              highlighted={highlightedId === 'setting-keep-warm'}
              onChange={keepModelWarm => patchSettings({ keepModelWarm })}
            />
            <SettingToggle
              settingId="setting-auto-calibrate"
              label="Автоматичне калібрування нових моделей"
              technicalKey="autoCalibrateNewModels"
              description="Після виявлення нової моделі виконує коротку синтетичну перевірку швидкості та контексту."
              checked={s.autoCalibrateNewModels}
              highlighted={highlightedId === 'setting-auto-calibrate'}
              onChange={autoCalibrateNewModels => patchSettings({ autoCalibrateNewModels })}
            />
            <div className="c2-settings-banner">
              <span>
                Програмний орієнтир VRAM (`vramBudgetMb`) винесено до розділу «Для розробників» і не є апаратним блокуванням драйвера GPU.
              </span>
              <Button variant="ghost" size="sm" onClick={() => setActiveCategory('developer')}>
                Перейти до параметрів розробника
              </Button>
            </div>
          </SettingsGroup>

          <SettingsGroup title="Локальні моделі">
            <SettingSelect
              settingId="setting-default-model"
              label="Модель за замовчуванням для нових чатів"
              technicalKey="model"
              description="Підставляється при створенні нового незалежного чату; проєкт може задавати власну модель."
              value={s.defaultModel}
              highlighted={highlightedId === 'setting-default-model'}
              options={eligibleModels.map(m => ({ value: m.id, label: `${m.shortName} (${m.id})` }))}
              onChange={defaultModel => patchSettings({ defaultModel })}
            />

            <div className="c2-settings-models" aria-label="Список локальних моделей (fixture)">
              {state.models.map(m => (
                <div key={m.id} className="c2-settings-model">
                  <div className="c2-settings-model__info">
                    <div className="c2-settings-model__title">
                      <strong>{m.shortName}</strong>
                      <code>{m.fullTag}</code>
                      <span className="c2-badge">{m.compatibility}</span>
                      <span className="c2-badge">{m.calibration}</span>
                    </div>
                    <span className="c2-settings-model__meta">
                      {m.quantization} · Можливості: {m.capabilities.join(', ')} · {m.fixtureNote}
                    </span>
                  </div>
                  <div className="c2-settings-model__actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!m.selectable || !state.ollamaOnline}
                      onClick={() => dispatch({ type: 'SIMULATE_MODEL_CALIBRATION', modelId: m.id })}
                    >
                      {m.calibration === 'Відкалібровано' ? 'Перекалібрувати' : 'Калібрувати'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {activeCategory === 'memory' ? (
        <SettingsSection
          title="Пам’ять"
          description="Семантичний пошук, модель embeddings та чинні політики збереження пам’яті."
        >
          <SettingsGroup title="Семантичний пошук">
            <SettingSelect
              settingId="setting-embedding-model"
              label="Модель embeddings"
              technicalKey="embeddingModel"
              description="Використовується для індексації та пошуку релевантних спогадів у довгостроковій пам’яті."
              value={s.embeddingModel}
              highlighted={highlightedId === 'setting-embedding-model'}
              options={[
                { value: 'embeddinggemma', label: 'embeddinggemma (рекомендовано)' },
                { value: 'nomic-embed-text', label: 'nomic-embed-text (fixture)' },
              ]}
              onChange={embeddingModel => patchSettings({ embeddingModel })}
            />
          </SettingsGroup>

          <SettingsGroup title="Довгострокова пам’ять та зберігання">
            <SettingRow
              settingId="setting-memory-policies"
              label="Політики пам’яті чатів і проєктів"
              description="Політика пам’яті («Читання й запис», «Тільки читання», «Тільки запис», «Ізольована») та терміни зберігання тимчасових чатів (ручне, 1 год, 24 год, 7 днів, після завдання) налаштовуються індивідуально для чату й проєкту та не видаляють усю історію чи глобальну пам’ять автоматично."
              highlighted={highlightedId === 'setting-memory-policies'}
              control={
                <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'SET_SCREEN', screen: 'memory' })}>
                  Відкрити розділ Пам’ять
                </Button>
              }
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {activeCategory === 'autonomy' ? (
        <SettingsSection
          title="Автономність"
          description="Фонові цикли автономної роботи, розклад і добові квоти."
        >
          <div className="c2-settings-banner">
            <span>
              Активні запити користувача завжди мають вищий пріоритет у ResourceScheduler і миттєво переривають фонову роботу. Автономність не має доступу до термінала, dev-серверів або архівних проєктів.
            </span>
          </div>

          <SettingsGroup title="Керування фоновими циклами">
            <SettingToggle
              settingId="setting-autonomous"
              label="Увімкнути фонові автономні цикли"
              technicalKey="autonomous"
              description="Дозволяє періодично виконувати схвалені фонові перевірки, коли обладнання вільне."
              checked={s.autonomous}
              highlighted={highlightedId === 'setting-autonomous'}
              onChange={autonomous => patchSettings({ autonomous })}
            />
            <SettingToggle
              settingId="setting-game-mode"
              label="Ігровий режим (призупинення фонової роботи)"
              technicalKey="gameMode"
              description="Блокує старт нових фонових циклів під час ресурсомістких програм або ігор."
              checked={s.gameMode}
              highlighted={highlightedId === 'setting-game-mode'}
              onChange={gameMode => patchSettings({ gameMode })}
            />
            <SettingNumberInput
              settingId="setting-interval"
              label="Інтервал між циклами"
              technicalKey="interval"
              description="Мінімальна пауза між запусками фонового циклу."
              value={s.interval}
              min={1}
              max={60}
              unit="хв"
              highlighted={highlightedId === 'setting-interval'}
              onCommit={interval => patchSettings({ interval })}
              onValidityChange={handleValidityChange}
            />
          </SettingsGroup>

          <SettingsGroup title="Тихі години та ресурсні обмеження">
            <SettingNumberInput
              settingId="setting-quiet-start"
              label="Початок тихих годин"
              technicalKey="quietStart"
              description="Година доби, з якої автономні цикли пропускаються."
              value={s.quietStart}
              min={0}
              max={23}
              unit="год"
              highlighted={highlightedId === 'setting-quiet-start'}
              onCommit={quietStart => patchSettings({ quietStart })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-quiet-end"
              label="Завершення тихих годин"
              technicalKey="quietEnd"
              description="Година доби, коли відновлюється розклад автономних циклів."
              value={s.quietEnd}
              min={0}
              max={23}
              unit="год"
              highlighted={highlightedId === 'setting-quiet-end'}
              onCommit={quietEnd => patchSettings({ quietEnd })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-daily-limit"
              label="Добовий ліміт сповіщень"
              technicalKey="dailyLimit"
              description="Максимальна кількість автономних повідомлень у Вхідні за добу."
              value={s.dailyLimit}
              min={1}
              max={25}
              unit="шт."
              highlighted={highlightedId === 'setting-daily-limit'}
              onCommit={dailyLimit => patchSettings({ dailyLimit })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-bg-tokens"
              label="Фоновий ліміт генерації"
              technicalKey="backgroundTokens"
              description="Максимум токенів відповіді за один фоновий виклик."
              value={s.backgroundTokens}
              min={64}
              max={2048}
              unit="ток."
              highlighted={highlightedId === 'setting-bg-tokens'}
              onCommit={backgroundTokens => patchSettings({ backgroundTokens })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-bg-calls"
              label="Фонових викликів за цикл"
              technicalKey="backgroundMaxCallsPerCycle"
              description="Обмежує кількість звернень до моделі за один автономний цикл."
              value={s.backgroundMaxCallsPerCycle}
              min={1}
              max={20}
              unit="викл."
              highlighted={highlightedId === 'setting-bg-calls'}
              onCommit={backgroundMaxCallsPerCycle => patchSettings({ backgroundMaxCallsPerCycle })}
              onValidityChange={handleValidityChange}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {activeCategory === 'workspace' ? (
        <SettingsSection
          title="Робоче середовище"
          description="Поведінка редактора файлів і конфігурація інтегрованого термінала."
        >
          <SettingsGroup title="Редактор">
            <SettingToggle
              settingId="setting-autosave"
              label="Автозбереження при втраті фокуса"
              description="Зберігає незбережені правки при перемиканні вкладки або фокуса. Якщо файл змінено зовні (SHA-256 не збігається), автозбереження блокується і відкривається вирішення конфлікту."
              checked={state.layout.autoSaveOnBlur}
              highlighted={highlightedId === 'setting-autosave'}
              onChange={autoSaveOnBlur => {
                dispatch({ type: 'PATCH_LAYOUT', patch: { autoSaveOnBlur } });
                patchSettings({ editorAutoSave: autoSaveOnBlur });
              }}
            />
            <SettingToggle
              settingId="setting-follow-agent"
              label="Стежити за активним файлом агента"
              description="Автоматично відкриває файл, який змінює агент, але не перехоплює редактор під час введення тексту чи наявності незбережених змін."
              checked={state.layout.followAgent}
              highlighted={highlightedId === 'setting-follow-agent'}
              onChange={followAgent => dispatch({ type: 'PATCH_LAYOUT', patch: { followAgent } })}
            />
            <SettingRow
              label="Обмеження розміру файлів редактора"
              description="Текстові UTF-8 файли до 1 МіБ; прев’ю зображень до 4 МіБ."
              control={<span className="c2-badge">1 МіБ / 4 МіБ</span>}
            />
          </SettingsGroup>

          <SettingsGroup title="Термінал">
            <SettingRow
              settingId="setting-terminal-shell"
              label="Поточна конфігурація оболонки"
              description="У Windows Electron використовує PowerShell 7 або Windows PowerShell через ізольований ConPTY; у прототипі команди симулюються без запуску shell."
              highlighted={highlightedId === 'setting-terminal-shell'}
              control={<span className="c2-badge">{s.terminalShell}</span>}
            />
            <SettingRow
              label="Розміри панелей робочого середовища"
              description="Ширина дерева, редактора та висота термінала змінюються перетягуванням розділювачів або клавіатурою без HTML range slider."
              control={<span className="c2-badge">Splitters</span>}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {activeCategory === 'security' ? (
        <SettingsSection
          title="Безпека"
          description="Перевірка прав у main process, межі робочого простору та захист небезпечних операцій."
        >
          <SettingsGroup title="Модель дозволів">
            <SettingRow
              settingId="setting-security-permissions"
              label="Обов’язкова перевірка в main process"
              description="Ефективні дозволи обчислюються перед кожним інструментом як перетин політики чату та прав проєкту. Вибір дозволів поточного чату знаходиться в MessageComposer."
              highlighted={highlightedId === 'setting-security-permissions'}
              control={<span className="c2-badge c2-badge--success">Завжди активно</span>}
            />
            <SettingRow
              label="Розділення ручного термінала та агента"
              description="Користувацький PowerShell працює з правами облікового запису Windows незалежно від обмежень агентних інструментів."
              control={<span className="c2-badge">Ізольовано</span>}
            />
          </SettingsGroup>

          <SettingsGroup title="Контроль доступу та захищені дії">
            <SettingRow
              label="Небезпечні та незворотні операції"
              description="Команди git push, git reset --hard, npm publish та масове видалення понад 10 файлів вимагають окремого явного підтвердження. Доступ до .env, ключів і Windows junctions заблоковано."
              warning="Модель не може обійти Permission Engine чи перезаписати захищені файли."
              control={<ShieldAlert size={18} style={{ color: 'var(--c2-warning)' }} aria-hidden="true" />}
            />
          </SettingsGroup>

          <SettingsGroup title="Внутрішні прив’язки та аудит">
            <SettingRow
              settingId="setting-security-audit"
              label="Перевірка застарілих вкладень і прив’язок"
              description="Переглядає історичні записи вкладень без автоматичного надання моделі доступу до папок."
              highlighted={highlightedId === 'setting-security-audit'}
              control={
                <Button variant="secondary" size="sm" onClick={() => setLegacyAuditOpen(true)}>
                  Перевірити застарілі вкладення
                </Button>
              }
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}

      {activeCategory === 'developer' ? (
        <SettingsSection
          title="Для розробників"
          description="Continuum автоматично визначає оптимальні параметри роботи локальної моделі. Ручне налаштування необхідне лише для спеціальних сценаріїв і діагностики."
          actions={
            <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'RESET_DEVELOPER_SETTINGS' })}>
              <RotateCcw size={13} /> Скинути до автоматичного режиму
            </Button>
          }
        >
          <SettingsGroup title="Ручний режим">
            <SettingToggle
              settingId="setting-developer-mode"
              label="Увімкнути ручний режим розробника"
              technicalKey="developerMode"
              description="При вимкненому режимі збережені нижче ручні значення не застосовуються, а Continuum використовує автоматичні адаптивні профілі."
              checked={s.developerMode}
              highlighted={highlightedId === 'setting-developer-mode'}
              onChange={checked =>
                patchSettings({
                  developerMode: checked,
                  resourceMode: checked ? 'manual' : 'auto',
                })
              }
            />

            {!s.developerMode ? (
              <div className="c2-settings-hw" aria-label="Фактичні автоматичні параметри (fixture)">
                <div className="c2-settings-hw__cell">
                  <span className="c2-settings-hw__label">Активний режим</span>
                  <span className="c2-settings-hw__val">Авто ({s.resourceMode})</span>
                </div>
                <div className="c2-settings-hw__cell">
                  <span className="c2-settings-hw__label">Авто-контекст (fixture)</span>
                  <span className="c2-settings-hw__val">8192–16384 ток.</span>
                </div>
                <div className="c2-settings-hw__cell">
                  <span className="c2-settings-hw__label">Авто-температура (fixture)</span>
                  <span className="c2-settings-hw__val">0.20–0.65</span>
                </div>
                <div className="c2-settings-hw__cell">
                  <span className="c2-settings-hw__label">Thinking (fixture)</span>
                  <span className="c2-settings-hw__val">{s.thinkingMode}</span>
                </div>
              </div>
            ) : null}
          </SettingsGroup>

          <SettingsAdvancedSection
            title="Контекст та генерація"
            description={
              s.developerMode
                ? 'Активні ручні параметри одного виклику моделі та адаптивних діапазонів.'
                : 'Заблоковано — увімкніть «Ручний режим розробника», щоб змінити ці значення.'
            }
            disabled={!s.developerMode}
          >
            <SettingNumberInput
              settingId="setting-context"
              label="Контекст одного виклику"
              technicalKey="context"
              description="Базовий розмір контекстного вікна (num_ctx)."
              value={s.context}
              min={2048}
              max={65536}
              unit="ток."
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-context'}
              onCommit={context => patchSettings({ context })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-tokens"
              label="Максимум генерації за виклик"
              technicalKey="tokens"
              description="Ліміт вихідних токенів (num_predict) у ручному режимі."
              value={s.tokens}
              min={16}
              max={8192}
              unit="ток."
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-tokens'}
              onCommit={tokens => patchSettings({ tokens })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-min-context"
              label="Мінімальний контекст"
              technicalKey="minContext"
              description="Нижня межа контексту для адаптивних профілів."
              value={s.minContext}
              min={2048}
              max={65536}
              unit="ток."
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-min-context'}
              onCommit={minContext => patchSettings({ minContext, maxContext: Math.max(minContext, s.maxContext) })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-max-context"
              label="Максимальний контекст"
              technicalKey="maxContext"
              description="Верхня межа контексту при ескалації етапу."
              value={s.maxContext}
              min={2048}
              max={65536}
              unit="ток."
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-context'}
              onCommit={maxContext => patchSettings({ maxContext, minContext: Math.min(s.minContext, maxContext) })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-max-output-per-call"
              label="Макс. генерація адаптивного виклику"
              technicalKey="maxOutputPerCall"
              description="Верхня межа токенів відповіді в адаптивних профілях."
              value={s.maxOutputPerCall}
              min={128}
              max={8192}
              unit="ток."
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-output-per-call'}
              onCommit={maxOutputPerCall => patchSettings({ maxOutputPerCall })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-temperature"
              label="Температура генерації"
              technicalKey="temperature"
              description="Впливає на детермінованість або варіативність відповідей."
              value={s.temperature}
              min={0}
              max={2}
              step={0.05}
              integer={false}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-temperature'}
              onCommit={temperature => patchSettings({ temperature })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-min-temperature"
              label="Мінімальна температура"
              technicalKey="minTemperature"
              description="Нижня межа температури в діапазоні профілів."
              value={s.minTemperature}
              min={0}
              max={2}
              step={0.05}
              integer={false}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-min-temperature'}
              onCommit={minTemperature =>
                patchSettings({ minTemperature, maxTemperature: Math.max(minTemperature, s.maxTemperature) })
              }
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-max-temperature"
              label="Максимальна температура"
              technicalKey="maxTemperature"
              description="Верхня межа температури в діапазоні профілів."
              value={s.maxTemperature}
              min={0}
              max={2}
              step={0.05}
              integer={false}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-temperature'}
              onCommit={maxTemperature =>
                patchSettings({ maxTemperature, minTemperature: Math.min(s.minTemperature, maxTemperature) })
              }
              onValidityChange={handleValidityChange}
            />
          </SettingsAdvancedSection>

          <SettingsAdvancedSection title="Thinking" disabled={!s.developerMode}>
            <SettingSelect
              settingId="setting-thinking-mode"
              label="Режим Thinking"
              technicalKey="thinkingMode"
              description="Визначає поведінку ланцюга міркувань у сумісних моделях."
              value={s.thinkingMode}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-thinking-mode'}
              options={[
                { value: 'auto', label: 'Автоматично' },
                { value: 'on', label: 'Увімкнено' },
                { value: 'off', label: 'Вимкнено' },
              ]}
              onChange={val => patchSettings({ thinkingMode: val as ThinkingMode })}
            />
            <SettingToggle
              settingId="setting-thinking"
              label="Thinking у ручному режимі"
              technicalKey="thinking"
              description="Явно вмикає або вимикає параметр thinking при виклику Ollama."
              checked={s.thinking}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-thinking'}
              onChange={thinking => patchSettings({ thinking })}
            />
          </SettingsAdvancedSection>

          <SettingsAdvancedSection title="Бюджет завдання" disabled={!s.developerMode}>
            <SettingSelect
              settingId="setting-task-budget-mode"
              label="Режим бюджету завдання"
              technicalKey="taskBudgetMode"
              description="Керує обмеженням токенів для багатокрокових ExecutionPlan."
              value={s.taskBudgetMode}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-task-budget-mode'}
              options={[
                { value: 'fixed', label: 'Фіксований' },
                { value: 'adaptive', label: 'Адаптивний' },
                { value: 'unlimited', label: 'Без загального ліміту токенів' },
              ]}
              onChange={val => patchSettings({ taskBudgetMode: val as TaskBudgetMode })}
            />
            <SettingNumberInput
              settingId="setting-max-task-tokens"
              label="Жорсткий ліміт токенів завдання"
              technicalKey="maxTaskTokens"
              description="Максимальний бюджет токенів одного плану виконання."
              value={s.maxTaskTokens}
              min={512}
              max={2097152}
              unit="ток."
              disabled={!s.developerMode || s.taskBudgetMode === 'unlimited'}
              highlighted={highlightedId === 'setting-max-task-tokens'}
              onCommit={maxTaskTokens => patchSettings({ maxTaskTokens })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-task-initial-tokens"
              label="Стартовий бюджет токенів"
              technicalKey="taskInitialTokens"
              description="Початковий бюджет перед адаптивним розширенням плану."
              value={s.taskInitialTokens}
              min={512}
              max={2097152}
              unit="ток."
              disabled={!s.developerMode || s.taskBudgetMode !== 'adaptive'}
              highlighted={highlightedId === 'setting-task-initial-tokens'}
              onCommit={taskInitialTokens => patchSettings({ taskInitialTokens })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-max-task-seconds"
              label="Ліміт часу завдання"
              technicalKey="maxTaskSeconds"
              description="Максимальна тривалість виконання завдання."
              value={s.maxTaskSeconds}
              min={30}
              max={86400}
              unit="с"
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-task-seconds'}
              onCommit={maxTaskSeconds => patchSettings({ maxTaskSeconds })}
              onValidityChange={handleValidityChange}
            />
          </SettingsAdvancedSection>

          <SettingsAdvancedSection title="Ітерації, інструменти, пам’ять і фон" disabled={!s.developerMode}>
            <SettingNumberInput
              settingId="setting-max-iterations"
              label="Максимум ітерацій агента"
              technicalKey="maxIterations"
              description="Найбільша кількість ітерацій циклу моделі."
              value={s.maxIterations}
              min={1}
              max={500}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-iterations'}
              onCommit={maxIterations => patchSettings({ maxIterations })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-max-tool-calls"
              label="Ліміт викликів інструментів"
              technicalKey="maxToolCalls"
              description="Максимум викликів інструментів у межах завдання."
              value={s.maxToolCalls}
              min={4}
              max={2000}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-tool-calls'}
              onCommit={maxToolCalls => patchSettings({ maxToolCalls })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-max-stage-retries"
              label="Повторні спроби етапу"
              technicalKey="maxStageRetries"
              description="Кількість дозволених повторів при помилці етапу."
              value={s.maxStageRetries}
              min={0}
              max={10}
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-max-stage-retries'}
              onCommit={maxStageRetries => patchSettings({ maxStageRetries })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-vram-budget"
              label="Програмний орієнтир VRAM"
              technicalKey="vramBudgetMb"
              description="Орієнтир для вибору контексту та зупинки надлишкової ескалації."
              warning="Це програмний орієнтир Continuum, а не апаратне блокування пам’яті драйвера GPU."
              value={s.vramBudgetMb}
              min={1024}
              max={65536}
              unit="МБ"
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-vram-budget'}
              onCommit={vramBudgetMb => patchSettings({ vramBudgetMb })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-keep-alive"
              label="Утримання моделі в пам’яті"
              technicalKey="keepAlive"
              description="Час утримання моделі після відповіді (0–1800 с)."
              value={s.keepAlive}
              min={0}
              max={1800}
              unit="с"
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-keep-alive'}
              onCommit={keepAlive => patchSettings({ keepAlive })}
              onValidityChange={handleValidityChange}
            />
            <SettingNumberInput
              settingId="setting-bg-max-context"
              label="Фоновий ліміт контексту"
              technicalKey="backgroundMaxContext"
              description="Максимальний контекст для фонової автономності."
              value={s.backgroundMaxContext}
              min={2048}
              max={32768}
              unit="ток."
              disabled={!s.developerMode}
              highlighted={highlightedId === 'setting-bg-max-context'}
              onCommit={backgroundMaxContext => patchSettings({ backgroundMaxContext })}
              onValidityChange={handleValidityChange}
            />
          </SettingsAdvancedSection>
        </SettingsSection>
      ) : null}

      <Dialog
        open={legacyAuditOpen}
        onClose={() => setLegacyAuditOpen(false)}
        title="Перевірка застарілих вкладень (демо)"
        footer={
          <div className="c2-dialog__footer-group" style={{ marginLeft: 'auto' }}>
            <Button variant="primary" onClick={() => setLegacyAuditOpen(false)}>
              Закрити
            </Button>
          </div>
        }
      >
        <p>
          У демонстраційному сховищі підозрілих або непідтверджених legacy-прив’язок вкладень не виявлено. Усі проєктні папки перевіряються строго як директорії (`directory === 1`).
        </p>
      </Dialog>
    </SettingsLayout>
  );
}
