# Аудит поточного UI та мапінг компонентів Continuum UI 2.0

## 1. Підтверджені проблеми поточного інтерфейсу

### Загальний інтерфейс
- Надмірна кількість карток із контрастними рамками (`1px solid var(--line)` навколо кожного вкладеного блоку), що створює візуальний шум і конкуренцію з контентом.
- Великі текстові `.button` (висота `35px` з рамками) застосовано для другорядних дій у файловому дереві, терміналі, браузері та редакторі.
- Невпорядкована візуальна ієрархія на вторинних сторінках (`ProjectView`, `Preferences`, `WorkspaceView`), які нагадують багатосекційні адміністративні вебформи.

### File Explorer (`src/ui/WorkspaceFiles.tsx`)
- Великі текстові кнопки `На рівень вище`, `Створити файл`, `Створити папку`, `Термінал у папці` постійно займають вертикальний простір.
- Другорядні дії вибраного файла (`Перейменувати`, `Видалити`, `Відносний шлях`, `Абсолютний шлях`, `Показати у Провіднику`, `Додати шлях до чату`) рендеряться постійним блоком під деревом.
- Недостатньо виражена візуальна ієрархія вкладеності директорій.

### Terminal (`src/ui/TerminalPanel.tsx`)
- Висота змінюється через `<input type="range">` із текстом `Висота`, що не відповідає desktop IDE.
- Вкладки терміналів і кнопки дій (`Перейменувати`, `Очистити`, `Копіювати`, `Додати виділене до чату`, `Закрити`) утворюють кілька громіздких рядків, зменшуючи висоту xterm viewport.

---

## 2. Таблиця відповідності старих та нових компонентів (актуалізовано для Phase 2)

| Поточний компонент (`src/ui/`) | Нове представлення UI 2.0 | Реалізація / Канонічний модуль | Backend / IPC контракт для перевикористання | Статус Phase 2 |
|---|---|---|---|---|
| `App.tsx` (оболонка) | `AppShell`, `StatusBar`, 4 `Splitter` без `<input type="range">` | `src/ui/App.tsx`, `src/ui/components/StatusBar.tsx`, `shared/ui/components/Splitter.tsx` | `api.state`, `api.metrics`, `api.settings`, `localStorage` профілю | **Integrated** |
| `App.tsx` (Header) | `44px` компактний header із breadcrumbs та швидкими перемикачами | `src/ui/App.tsx` (`.c2-header.topbar`) | `api.newChat`, `onToggleTerminal`, `onOpenBrowser`, `api.emergency` | **Integrated** |
| `ChatLifecycle.tsx` | Ієрархія Проєктів / Звичайних чатів / Архіву, `⋯` і ПКМ `ContextMenu` | `src/ui/ChatLifecycle.tsx`, `shared/ui/components/Overlay.tsx` | `api.newChat`, `api.updateChat`, `api.deleteChat`, `api.exportChat`, `api.createProject`, `api.moveChat` | **Integrated** |
| `Conversation.tsx` (чат) | Центрований діалог, smart scroll + jump-to-bottom, Markdown, retry | `src/ui/Conversation.tsx` (`.c2-chat`, `.c2-msg`) | `api.messages`, `api.onStream`, `api.copyText`, `api.retry`, `api.retryMessage` | **Integrated** |
| `Conversation.tsx` (Composer) | Єдиний рядок `[Paperclip] [Model] [Permissions] [Spacer] [Send/Stop]` | `src/ui/Conversation.tsx` (`.c2-composer`) | `api.send`, `api.stop`, `api.pickAttachments`, `api.chatPermissions` | **Integrated** |
| `ModelSelector.tsx` | Портальний listbox, індикатор сумісності/блокування `ModelExecutionBinding` | `src/ui/ModelSelector.tsx`, `src/ui/OverlayMenu.tsx` | `api.chatModel`, `ModelInventoryItem`, `ModelCompatibility`, `ModelPerformanceProfile` | **Integrated** |
| `ActivityBlock.tsx` & `PlanBlock.tsx` | Компактні картки активності й плану, `ProgressBar`, технічні метрики у `<details>` | `src/ui/ActivityBlock.tsx`, `src/ui/PlanBlock.tsx` | `api.runs`, `api.plans`, `api.onActivity`, `api.onPlan`, `api.pausePlan`, `api.resumePlan`, `api.cancelPlan` | **Integrated** |
| `ChatSettingsPopover.tsx` | Компактний портальний поповер налаштувань папки, пам’яті й Skills чату | `src/ui/ChatSettingsPopover.tsx`, `src/ui/OverlayMenu.tsx` | `api.chatWorkspace`, `api.updateChat`, `api.chatSkills` | **Integrated** |
| `OverlayMenu.tsx` | Портальні поповери, ПКМ `ContextMenu`, focus-trap `Dialog`, `Tooltip` | `shared/ui/components/Overlay.tsx`, `src/ui/OverlayMenu.tsx` | `#continuum-overlay-root` (сумісний із `#c2-overlay-root`) | **Integrated** |
| `WorkspaceInspector.tsx` | Права робоча область із режимами `Файли`, `Редактор`, `Зміни`, `Активність`, `Ресурси` + `Браузер` | `src/ui/WorkspaceInspector.tsx` (`.c2-right`) | `api.metrics`, `api.runs`, `api.tasks`, `api.audit`, `api.gitChanges` | **Integrated** |
| `WorkspaceFiles.tsx` (Explorer) | Однорядковий toolbar, пошук, `F2`/`Delete` `Dialog`, ПКМ `ContextMenu`, `TreeItem`, без зайвих кнопок під деревом | `src/ui/WorkspaceFiles.tsx`, `shared/ui/components/TreeItem.tsx` | `api.chatTree`, `api.chatSearch`, `api.chatFileAction`, `api.chatWatch`, `api.gitChanges` | **Integrated** |
| `WorkspaceFiles.tsx` (Editor) & `Editor.tsx` | IDE-вкладки, breadcrumbs, автозбереження на blur, SHA-256 конфлікти, side-by-side при `>=580px` | `src/ui/WorkspaceFiles.tsx`, `src/ui/Editor.tsx`, `shared/ui/components/Splitter.tsx` | `api.chatFile`, `api.saveChatFile`, `api.trackChatFileDraft`, `api.chatFilePermission` | **Integrated** |
| `WorkspaceFiles.tsx` (Changes) | Перемикач «Операції агента» / «Зміни Git», `+N / -M`, Unified/Side-by-side Monaco Diff | `src/ui/WorkspaceFiles.tsx`, `src/ui/Editor.tsx` | `api.agentFileReview`, `api.gitChanges`, `api.gitFileReview` | **Integrated** |
| `TerminalPanel.tsx` | `34px` toolbar, горизонтальний `Splitter` замість `<input type="range">`, вкладки, ПКМ-меню | `src/ui/TerminalPanel.tsx`, `shared/ui/components/Splitter.tsx` | `api.manualTerminal` (ConPTY в Electron), `api.copyText` | **Integrated** |
| `BrowserView.tsx` | Компактний браузер чату зі збереженням вкладок і згорнутим DOM-інспектором | `src/ui/BrowserView.tsx` | `api.browser` | **Integrated** |
| `ProjectView.tsx` & `CreateProjectDialog` | Базова стилізація діалогів за `--c2-*` токенами без зміни логіки проєктів | `src/ui/ProjectView.tsx`, `src/ui/ChatLifecycle.tsx`, `src/ui/styles/legacy.scss` | `api.createProject`, `api.updateProject`, `api.deleteProject`, `api.pickProjectFolder` | **Preserved legacy** (повне спрощення діалогу за межами Core Phase 2) |
| `Pages.tsx` (`Preferences`, `MemoryPage`, `Inbox`, `Tasks`, `Autonomy`, `Experiment`), `SkillsPage.tsx`, `WorkspaceView.tsx`, `Timeline` | Другорядні екрани адаптовані до нового `AppShell` через `legacy.scss` на токенах `--c2-*` | `src/ui/Pages.tsx`, `src/ui/SkillsPage.tsx`, `src/ui/WorkspaceView.tsx`, `src/ui/styles/legacy.scss` | Усі наявні IPC-канали без змін | **Requires Phase 3** |

**Приймання Phase 2:** Усі компоненти зі статусом **Integrated** прийняті користувачем (`22/22` ручне приймання, `22/22 passed` у Test Center на `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c`: `run-2026-12-07T21-48-25-832Z-76f642`, `run-2026-12-07T21-49-20-278Z-345f81`, `run-2026-12-07T21-50-12-356Z-eb9ffd`). Збережені legacy-екрани (`Preferences`, `Inbox`, `Tasks`, `MemoryPage`, `SkillsPage`, `Autonomy`, `Experiment`, `Timeline`, `WorkspaceView`, `ProjectView`) передано на **Phase 3 — Secondary Screens Integration**.

Попередні детальні примітки аудиту збережено як історичний контекст проєктування UI 2.0. Жодного компонента зі статусом **Blocked** не виявлено.

---

## 3. Повна таблиця відповідності параметрів `settingsSchema` новим 7 категоріям (Phase 1.1)

| Production key (`src/contracts.ts`) | Попереднє розташування | Нове розташування (UI 2.0) | Візуальний компонент | Семантика | Правила збереження |
|---|---|---|---|---|---|
| `ui.language` | Не було (фіксована укр.) | 1. Загальні → Поведінка застосунку | `SettingRow` (read-only badge) | Єдина підтримувана локалізація | Не редагується |
| `tray` | Основні (`Preferences`) | 1. Загальні → Поведінка застосунку | `SettingToggle` | Згортати вікно в системний трей Windows | Автозбереження (`PATCH_SETTINGS`) |
| `autoStart` | Основні (`Preferences`) | 1. Загальні → Поведінка застосунку | `SettingToggle` | Автозапуск при вході у Windows | Автозбереження + статус `Потребує перезапуску` |
| `notifications` | `Autonomy` (`Pages.tsx`) | 1. Загальні → Поведінка застосунку | `SettingToggle` | Системні сповіщення Windows | Автозбереження |
| `browserAutoOpen` | Основні (`Preferences`) | 1. Загальні → Поведінка застосунку | `SettingToggle` | Авто-відкриття панелі браузера агента | Автозбереження |
| `theme` | Основні (`Preferences`) | 1. Загальні → Зовнішній вигляд | `SettingRadioCard` (2 візуальні прев’ю) | Темна або світла тема оформлення | Миттєве застосування й збереження |
| `ui.density` | Прототип UI 2.0 | 1. Загальні → Зовнішній вигляд | `SettingSelect` | Компактна (default) / комфортна щільність | Автозбереження в UI preferences |
| `adaptiveMode` | Система та продуктивність (`Preferences`) | 2. Моделі та продуктивність → Режим продуктивності | 3 `SettingRadioCard` (`economy`, `auto`, `performance`) | Стратегія автоматичного підбору (`manual` через «Для розробників») | Автозбереження, вимикає `developerMode` |
| `allowCpuOffload` | Система та продуктивність (`Preferences`) | 2. Моделі та продуктивність → Великі моделі («Дозволити більші моделі») | `SettingToggle` | Дозвіл використовувати RAM/CPU при нестачі VRAM | Автозбереження |
| `keepModelWarm` | Система та продуктивність (`Preferences`) | 2. Моделі та продуктивність → Великі моделі | `SettingToggle` | Утримання моделі в пам’яті між запитами | Автозбереження |
| `autoCalibrateNewModels` | Контракт `settingsSchema` | 2. Моделі та продуктивність → Великі моделі | `SettingToggle` | Коротке синтетичне калібрування нової моделі | Автозбереження |
| `model` | Основні (`Preferences`) | 2. Моделі та продуктивність → Локальні моделі | `SettingSelect` | Модель за замовчуванням для нових чатів | Автозбереження |
| `embeddingModel` | Основні (`Preferences`) | 3. Пам’ять → Семантичний пошук | `SettingSelect` | Модель векторних embeddings (`embeddinggemma`) | Автозбереження |
| `chat.memoryPolicy` / `retention` | `ChatSettingsPopover` / README | 3. Пам’ять → Довгострокова пам’ять | `SettingRow` (довідка + перехід у Пам’ять) | Політики чату й тимчасових чатів не видаляють усі чати | Індивідуально на чат/проєкт |
| `autonomous` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Керування циклами | `SettingToggle` | Вмикає фонові автономні цикли (нижчий пріоритет за чат) | Автозбереження |
| `gameMode` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Керування циклами | `SettingToggle` | Пауза фонових циклів під час ігор/навантаження | Автозбереження |
| `interval` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Керування циклами | `SettingNumberInput` (`1–60` хв) | Пауза між циклами автономності | Валідація діапазону + автозбереження |
| `quietStart` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Тихі години | `SettingNumberInput` (`0–23` год) | Година початку пропуску циклів | Валідація + автозбереження |
| `quietEnd` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Тихі години | `SettingNumberInput` (`0–23` год) | Година завершення тихих годин | Валідація + автозбереження |
| `dailyLimit` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Тихі години та ліміти | `SettingNumberInput` (`1–25` шт.) | Максимум сповіщень у Вхідні на добу | Валідація + автозбереження |
| `backgroundTokens` | `Autonomy` (`Pages.tsx`) | 4. Автономність → Ресурсні обмеження | `SettingNumberInput` (`64–2048` ток.) | Максимум вихідних токенів на фоновий виклик | Валідація + автозбереження |
| `backgroundMaxCallsPerCycle` | Обмеження завдань (`Preferences`) | 4. Автономність → Ресурсні обмеження | `SettingNumberInput` (`1–20` викл.) | Максимум викликів моделі за цикл | Валідація + автозбереження |
| `ui.autoSaveOnBlur` | `WorkspaceFiles` (`Editor`) | 5. Робоче середовище → Редактор | `SettingToggle` | Автозбереження при втраті фокуса з блокуванням на конфлікті SHA-256 | Автозбереження в UI preferences |
| `ui.followAgent` | `WorkspaceFiles` (`Editor`) | 5. Робоче середовище → Редактор | `SettingToggle` | Авто-відкриття файлу агента без перехоплення введення | Автозбереження в UI preferences |
| `manualTerminal.shell` | `TerminalPanel` | 5. Робоче середовище → Термінал | `SettingRow` (read-only info) | PowerShell 7 / Windows PowerShell (ConPTY в Electron) | Не редагується (без вигаданих оболонок) |
| `permissions.mainProcess` | `WorkspaceView` / `Conversation` | 6. Безпека → Модель дозволів | `SettingRow` (статус) | Перевірка дозволів у main process без глобального bypass | Безперервна серверна перевірка |
| `workspaces.auditLegacy` | `App.tsx` (`spaces`) | 6. Безпека → Внутрішні прив’язки | `SettingRow` + `Button` → `Dialog` | Перевірка застарілих вкладень без надання доступу моделі | Дія діалогу |
| `developerMode` | Розробники (`Preferences`) | 7. Для розробників → Ручний режим | `SettingToggle` | Вмикає ручні overrides (`adaptiveMode = 'manual'`) | Автозбереження + скидання кнопкою |
| `context` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`2048–65536`) | Базовий `num_ctx` у ручному режимі | Активний лише при `developerMode = true` |
| `tokens` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`16–8192`) | Базовий `num_predict` у ручному режимі | Активний лише при `developerMode = true` |
| `minContext` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`2048–65536`) | Нижня межа контексту | Валідація + синхронізація `<= maxContext` |
| `maxContext` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`2048–65536`) | Верхня межа контексту | Валідація + синхронізація `>= minContext` |
| `maxOutputPerCall` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`128–8192`) | Максимум генерації адаптивного виклику | Валідація + автозбереження |
| `temperature` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`0–2`, крок `0.05`) | Температура в ручному режимі | Валідація + автозбереження |
| `minTemperature` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`0–2`) | Нижня межа температури | Валідація + синхронізація `<= maxTemperature` |
| `maxTemperature` | Розробники (`Preferences`) | 7. Для розробників → Контекст та генерація | `SettingNumberInput` (`0–2`) | Верхня межа температури | Валідація + синхронізація `>= minTemperature` |
| `thinkingMode` | Розробники (`Preferences`) | 7. Для розробників → Thinking | `SettingSelect` (`auto`/`on`/`off`) | Поведінка ланцюга міркувань | Активний лише при `developerMode = true` |
| `thinking` | Розробники (`Preferences`) | 7. Для розробників → Thinking | `SettingToggle` | Примусовий `thinking` у ручному режимі | Активний лише при `developerMode = true` |
| `taskBudgetMode` | Обмеження завдань (`Preferences`) | 7. Для розробників → Бюджет завдання | `SettingSelect` (`fixed`/`adaptive`/`unlimited`) | Режим бюджету токенів для `ExecutionPlan` | Активний лише при `developerMode = true` |
| `maxTaskTokens` | Обмеження завдань (`Preferences`) | 7. Для розробників → Бюджет завдання | `SettingNumberInput` (`512–2097152`) | Жорсткий ліміт токенів плану | Блокується при `unlimited` |
| `taskInitialTokens` | Обмеження завдань (`Preferences`) | 7. Для розробників → Бюджет завдання | `SettingNumberInput` (`512–2097152`) | Стартовий бюджет адаптивного плану | Активний лише при `adaptive` |
| `maxTaskSeconds` | Обмеження завдань / Розробники | 7. Для розробників → Бюджет завдання | `SettingNumberInput` (`30–86400` с) | Загальний ліміт часу виконання | Валідація + автозбереження |
| `maxIterations` | Розробники (`Preferences`) | 7. Для розробників → Ітерації та інструменти | `SettingNumberInput` (`1–500`) | Максимум ітерацій циклу агента | Валідація + автозбереження |
| `maxToolCalls` | Розробники (`Preferences`) | 7. Для розробників → Ітерації та інструменти | `SettingNumberInput` (`4–2000`) | Ліміт викликів інструментів | Валідація + автозбереження |
| `maxStageRetries` | Розробники (`Preferences`) | 7. Для розробників → Ітерації та інструменти | `SettingNumberInput` (`0–10`) | Кількість повторів етапу плану | Валідація + автозбереження |
| `vramBudgetMb` | Розробники (`Preferences`) | 7. Для розробників → Пам’ять і фон | `SettingNumberInput` (`1024–65536` МБ) | Програмний орієнтир VRAM (не апаратне блокування) | Явне попередження + валідація |
| `keepAlive` | Розробники (`Preferences`) | 7. Для розробників → Пам’ять і фон | `SettingNumberInput` (`0–1800` с) | Час утримання моделі в Ollama | Валідація + автозбереження |
| `backgroundMaxContext` | Розробники (`Preferences`) | 7. Для розробників → Пам’ять і фон | `SettingNumberInput` (`2048–32768` ток.) | Контекст для циклів автономності | Валідація + автозбереження |
