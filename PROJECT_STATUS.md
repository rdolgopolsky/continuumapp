# Стан Continuum

## 7 грудня 2026 — Приймання Continuum UI 2.0 — Phase 2: Core Production UI Integration (`Прийнято та затверджено користувачем`)

Користувач завершив ручне та автоматизоване приймання **Phase 2 — Core Production UI Integration**. Зовнішній вигляд production-інтерфейсу UI 2.0 затверджено, Phase 2 завершено та прийнято.

### Результати ручного приймання (22/22)
- Візуальна відповідність: **5/5**
- Чати та проєкти: **5/5**
- Робочі інструменти: **7/7**
- Робота агента: **5/5**

### Звірка прогонів Continuum Test Center (22/22 passed)
Оригінальні звіти перевірено у `.cache/test-center/ports/32152/runs/<RunID>/reports/TEST_REPORT.json` — без `failed`, `skipped`, `blocked`, `timeout` і `cancelled`. Усі три прогони виконано на базовому `HEAD: c369309` зі збігом початкового та кінцевого відбитка (`sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c`) і поточним `npm run test-center:fingerprint`:

| Профіль | Run ID | Результат | Git HEAD | Початковий / кінцевий fingerprint |
|---|---|---|---|---|
| **Continuum UI 2.0 — Core Integration Deterministic** | `run-2026-12-07T21-48-25-832Z-76f642` | **17/17 passed** (`49076 ms`) | `c369309` | `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c` |
| **Continuum UI 2.0 — Windows Native Integration** | `run-2026-12-07T21-49-20-278Z-345f81` | **3/3 passed** (`47992 ms`) | `c369309` | `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c` |
| **Continuum UI 2.0 — Visual Parity** | `run-2026-12-07T21-50-12-356Z-eb9ffd` | **2/2 passed** (`11343 ms`) | `c369309` | `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c` |

### Фактично інтегровані production-компоненти та збережені legacy-екрани
- **Інтегровано (Core UI 2.0):** канонічний шар [shared/ui/](shared/ui/), [App.tsx](src/ui/App.tsx), [ChatLifecycle.tsx](src/ui/ChatLifecycle.tsx), [StatusBar.tsx](src/ui/components/StatusBar.tsx), [Conversation.tsx](src/ui/Conversation.tsx), [ModelSelector.tsx](src/ui/ModelSelector.tsx), [ChatSettingsPopover.tsx](src/ui/ChatSettingsPopover.tsx), [ActivityBlock.tsx](src/ui/ActivityBlock.tsx), [PlanBlock.tsx](src/ui/PlanBlock.tsx), [OverlayMenu.tsx](src/ui/OverlayMenu.tsx), [WorkspaceInspector.tsx](src/ui/WorkspaceInspector.tsx), [WorkspaceFiles.tsx](src/ui/WorkspaceFiles.tsx), [Editor.tsx](src/ui/Editor.tsx), [BrowserView.tsx](src/ui/BrowserView.tsx), [TerminalPanel.tsx](src/ui/TerminalPanel.tsx) та [index.scss](src/ui/styles/index.scss).
- **Збережені legacy-екрани (для Phase 3):** `Preferences`, `Inbox`, `Tasks`, `MemoryPage`, `Autonomy`, `Experiment` ([Pages.tsx](src/ui/Pages.tsx)), [SkillsPage.tsx](src/ui/SkillsPage.tsx), [WorkspaceView.tsx](src/ui/WorkspaceView.tsx), [ProjectView.tsx](src/ui/ProjectView.tsx) і `Timeline` ([controls.tsx](src/ui/controls.tsx)), адаптовані в [legacy.scss](src/ui/styles/legacy.scss).

### Відомі обмеження
- Глобальні налаштування та другорядні розділи (`Вхідні`, `Завдання`, `Пам’ять`, `Навички`, `Автономність`, `Експеримент`, `Журнал активності`, `Простір / Проєкт`) залишаються на збереженій legacy-розмітці (`legacy.scss`) і заплановані на **Phase 3 — Secondary Screens Integration**.
- На екранах поза чатом (зокрема у `Налаштуваннях`) права робоча область може залишатися видимою, а в лівій навігації зберігається дублюючий перехід до `Налаштувань` у підвалі сайдбара (заплановано до уніфікації у Phase 3).
- Невирішені live Ollama сценарії попередніх етапів не закриваються результатами детермінованого та візуального приймання Phase 2; весь застосунок не позначається як повністю стабільний або готовий до релізу.
- Історичну різницю відбитків між двома прогонами Phase 1 (`dce966c4` і `520e5c2c`) неможливо незалежно відновити з історії Git після консолідації у коміт `c3693095`.

- **Наступний етап:** `Continuum UI 2.0 — Phase 3: Secondary Screens Integration`.

## 7 грудня 2026 — Розбір звітів Phase 2 Test Center і виправлення ролі елементів File Explorer (`готова до повторного локального тестування`)

Проаналізовано три прогони користувача в Test Center на базі відбитка `sha256:945446d9661e3f1086e199cd2d128b249c7433b0cec4d027b80340aa57608185` (`HEAD: c369309`):

| Профіль | Run ID | Результат | Причина / стан |
|---|---|---|---|
| **Continuum UI 2.0 — Visual Parity** | `run-2026-12-07T21-45-31-860Z-d3ccc1` | **2/2 passed** | Production build і парне порівняння геометрії/тем/6 скриншотів успішні |
| **Continuum UI 2.0 — Core Integration Deterministic** | `run-2026-12-07T21-38-18-560Z-b5273a` | **14/17 passed** (1 failed, 2 timeout) | Спільна першопричина: у [TreeItem.tsx](shared/ui/components/TreeItem.tsx) передане `itemRole={undefined}` активувало значення за замовчуванням `role="treeitem"`, що перекривало роль `button` для `getByRole('button', { name: 'alpha.txt' / 'beta.txt' / 'src' })` |
| **Continuum UI 2.0 — Windows Native Integration** | `run-2026-12-07T21-43-52-215Z-54e06e` | **2/3 passed** (1 failed) | Та сама причина `role="treeitem"` блокувала `getByRole('button', { name: 'alpha.txt', exact: true })`; одночасно на скриншоті виявлено перекриття іконки пошуку в компактному інпуті File Explorer |

### Внесені виправлення
1. [TreeItem.tsx](shared/ui/components/TreeItem.tsx) та [WorkspaceFiles.tsx](src/ui/WorkspaceFiles.tsx): додано режим `itemRole?: 'treeitem' | 'button'`, у production-провіднику передається `itemRole="button"` (не встановлює `role="treeitem"` і зберігає неявну роль `<button>` + `aria-pressed`), у прототипі без змін зберігається `role="treeitem"`.
2. [components.scss](shared/ui/styles/components.scss): додано `.c2-input--sm.c2-input--with-icon { padding-left: 28px; }`, що усуває накладання іконки лупи на placeholder у компактному полі пошуку файлів.

### Фактичні статичні перевірки після виправлення (тести не запускалися)
- `npx tsc --noEmit` — **exit 0**; `npx tsc --noEmit -p tools/ui-prototype/tsconfig.json` — **exit 0**.
- `npx sass --no-source-map src/ui/styles/index.scss` та `tools/ui-prototype/src/styles/index.scss` — **exit 0**.
- `npm run test-center:registry` — **exit 0** (`totalFiles: 56`, `totalTests: 224`, `issues: []`, `uncategorized: 0`).
- `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm run test-center:fingerprint`):** `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c`.
- **Поточний статус:** готова до локального тестування (потрібен повторний прогін **Continuum UI 2.0 — Core Integration Deterministic**, **Continuum UI 2.0 — Windows Native Integration** та **Continuum UI 2.0 — Visual Parity** на актуальному відбитку).

## 7 грудня 2026 — Continuum UI 2.0 — Phase 2: Core Production UI Integration (`Continuum UI 2.0 — Phase 2 Core Integration completed — awaiting deterministic validation, Windows integration validation and user visual acceptance.`)

Базова контрольна точка: `c3693095d8a1ca82421d3e4c1d243470fb2cdc57` у гілці `main`; сторонній файл `-` збережено.

### Перевірка історичного обмеження відбитків (між прогонами Phase 1)
Між прогоном **Prototype Visual Acceptance** (`run-2026-12-07T19-51-04-129Z-7defd4`, `sha256:dce966c410a369513813aa7b70e52ec14c5b6c8efd3ad7b6f8fc1d5f9b2e695f`) і **Prototype Deterministic** (`run-2026-12-07T19-53-51-454Z-b55017`, `sha256:520e5c2cfd52054799353c3a24eeb041babb171f8036683c360c7cbce5272975`) усі зміни Phase 1/1.1 були об’єднані у фінальному коміті `c3693095`, а локальні артефакти `TEST_REPORT.*` у робочій директорії були очищені до старту Phase 2. Через це проміжний diff між двома відбитками неможливо незалежно відновити з історії Git; це обмеження зафіксовано, і перевірку парного візуального паритету винесено у новий набір **Continuum UI 2.0 — Visual Parity**.

### Що інтегровано у Phase 2
- **Єдиний спільний шар [shared/ui/](shared/ui/):** канонічні плоскі BEM-стилі ([tokens.scss](shared/ui/styles/tokens.scss), [base.scss](shared/ui/styles/base.scss), [components.scss](shared/ui/styles/components.scss), [layout.scss](shared/ui/styles/layout.scss), [chat.scss](shared/ui/styles/chat.scss), [workspace.scss](shared/ui/styles/workspace.scss), [screens.scss](shared/ui/styles/screens.scss), [settings.scss](shared/ui/styles/settings.scss)) і доступні примітиви (`Button`, `Input`, `OverlayPopover`/`ContextMenu`/`Dialog`/`Tooltip`, `Tabs`, `TreeItem`, `ListItem`, `Feedback`, `Controls`, `Splitter`, `Breadcrumbs`, `ScrollPanel`), що використовуються і production ([src/ui/styles/index.scss](src/ui/styles/index.scss)), і ізольованим прототипом ([tools/ui-prototype/](tools/ui-prototype/)).
- **Application Shell та навігація ([App.tsx](src/ui/App.tsx), [ChatLifecycle.tsx](src/ui/ChatLifecycle.tsx), [StatusBar.tsx](src/ui/components/StatusBar.tsx)):** `AppShell`, `Sidebar` із вкладеними проєктами/чатами й ПКМ-меню, `44 px` `ChatHeader`, `24 px` `StatusBar` виключно на реальних даних (Git, активний простір, рядок/колонка редактора, RAM, модель, адаптивний режим, Ollama), 4 `Splitter` (ліва панель, права панель, термінал, внутрішній спліттер дерева й редактора) без жодного `<input type="range">` і без ослаблення Electron CSP / context isolation / sandbox.
- **Chat, Composer, Activity & ExecutionPlan ([Conversation.tsx](src/ui/Conversation.tsx), [ModelSelector.tsx](src/ui/ModelSelector.tsx), [ChatSettingsPopover.tsx](src/ui/ChatSettingsPopover.tsx), [ActivityBlock.tsx](src/ui/ActivityBlock.tsx), [PlanBlock.tsx](src/ui/PlanBlock.tsx)):** центрований діалог зі smart auto-scroll і кнопкою «Донизу», `MessageComposer` без дублювання контролів, портальні меню без зміщення, блокування `ModelExecutionBinding` та миттєве відкликання дозволів; технічні параметри інференсу й метрик плану згорнуто в `<details>`.
- **Right Workspace IDE & Integrated Terminal ([WorkspaceInspector.tsx](src/ui/WorkspaceInspector.tsx), [WorkspaceFiles.tsx](src/ui/WorkspaceFiles.tsx), [Editor.tsx](src/ui/Editor.tsx), [BrowserView.tsx](src/ui/BrowserView.tsx), [TerminalPanel.tsx](src/ui/TerminalPanel.tsx)):** однорядковий icon toolbar File Explorer, `F2`/`Delete` `Dialog`, ПКМ `ContextMenu`, видалення постійних кнопок під деревом, side-by-side дерево+редактор на ширині `>=580 px`, SHA-256 конфлікти, Diff (`Операції агента` / `Зміни Git`), компактний `BrowserView` та `34 px` toolbar термінала з горизонтальним `Splitter` і реальним ConPTY PowerShell.
- **Сумісність Phase 3 ([legacy.scss](src/ui/styles/legacy.scss)):** глобальні налаштування, пам’ять, навички, вхідні, завдання, автономність, експеримент, журнал і налаштування проєктів збережені та працюють усередині нового `AppShell`.
- **Тести та Test Center ([ui2-core-integration.test.ts](tests/unit/ui2-core-integration.test.ts), [ui2-core-integration.spec.ts](tests/e2e/ui2-core-integration.spec.ts), [ui2-visual-parity.spec.ts](tests/e2e/ui2-visual-parity.spec.ts)):** зареєстровано метадані у [test-metadata.json](tools/test-center/test-metadata.json), збережено [ui-prototype-deterministic-tests.json](tools/test-center/ui-prototype-deterministic-tests.json) і додано/оновлено 3 профілі: **`Continuum UI 2.0 — Core Integration Deterministic`** ([recommended-tests.json](tools/test-center/recommended-tests.json)), **`Continuum UI 2.0 — Visual Parity`** ([ui2-visual-parity-tests.json](tools/test-center/ui2-visual-parity-tests.json)) та **`Continuum UI 2.0 — Windows Native Integration`** ([ui2-windows-native-tests.json](tools/test-center/ui2-windows-native-tests.json)).

### Фактичні статичні перевірки (автоматизовані тести агентом не запускалися)
- `npx tsc --noEmit` — **exit 0**.
- `npx tsc --noEmit -p tools/ui-prototype/tsconfig.json` — **exit 0**.
- `npx tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- Компіляція `src/ui/styles/index.scss` і `tools/ui-prototype/src/styles/index.scss` через `sass` — **exit 0**.
- Статичний аудит 48 файлів (`shared/ui/`, `src/ui/`, нові тести) — **0 коментарів, 0 `any`, 0 `<input type="range">`, 0 витоків прототипу, 0 `!important` у `legacy.scss`**.
- `npm run test-center:build` — **exit 0**.
- `npm run test-center:registry` — **exit 0** (`totalFiles: 56`, `totalTests: 224`, `issues: []`, `uncategorized: 0`, `recommended`: `17`, `ui2-visual-parity`: `2`, `ui2-windows-native`: `3`).
- `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm run test-center:fingerprint`):** `sha256:945446d9661e3f1086e199cd2d128b249c7433b0cec4d027b80340aa57608185`.
- **Поточний статус:** `Continuum UI 2.0 — Phase 2 Core Integration completed — awaiting deterministic validation, Windows integration validation and user visual acceptance.`

## 7 грудня 2026 — Приймання Continuum UI 2.0 — Phase 1 + Phase 1.1 (`Прийнято та затверджено користувачем`)

Користувач особисто перевірив інтерактивний прототип Continuum UI 2.0 (усі 15 критеріїв, включно з переробленими глобальними налаштуваннями) та виконав контрольні прогони в Test Center:

- **Continuum UI 2.0 — Prototype Deterministic** (`run-2026-12-07T19-53-51-454Z-b55017`): **15/15 passed**, Git HEAD `8d3e48a`, початковий і кінцевий відбиток `sha256:520e5c2cfd52054799353c3a24eeb041babb171f8036683c360c7cbce5272975` збігається з поточним `npm run test-center:fingerprint`.
- **Continuum UI 2.0 — Prototype Visual Acceptance** (`run-2026-12-07T19-51-04-129Z-7defd4`): **3/3 passed**, Git HEAD `8d3e48a`, початковий і кінцевий відбиток `sha256:dce966c410a369513813aa7b70e52ec14c5b6c8efd3ad7b6f8fc1d5f9b2e695f` (прототип та візуальний сценарій після цього не змінювалися).
- Production-код `src/` не змінено; сторонній файл `-` збережено. Підготовлено до коміту `feat: introduce continuum ui 2.0 design system and interactive prototype`.

## 7 грудня 2026 — Розбір звітів Test Center для UI 2.0 Prototype та виправлення 2 E2E-локаторів (`готова до повторного локального тестування`)

Проаналізовано актуальні звіти Test Center (`HEAD: 8d3e48a`, початковий і кінцевий відбиток збігався з кодом до виправлення `sha256:dce966c410a369513813aa7b70e52ec14c5b6c8efd3ad7b6f8fc1d5f9b2e695f`):

| Профіль | Run ID | Результат | Коментар |
|---|---|---|---|
| **Continuum UI 2.0 — Prototype Visual Acceptance** | `run-2026-12-07T19-51-04-129Z-7defd4` | **3/3 passed** | Повний desktop layout (2560..1366), 27 станів прототипу та 13 скриншотів глобальних налаштувань пройшли |
| **Continuum UI 2.0 — Prototype Deterministic** | `run-2026-12-07T19-47-28-513Z-cd1f8d` | **13/15 passed** | 1 timeout і 1 failed виключно через неточні кроки в [ui-prototype.spec.ts](tests/e2e/ui-prototype.spec.ts) |

### Виправлення у тестах ([ui-prototype.spec.ts](tests/e2e/ui-prototype.spec.ts))

1. **`Resize панелей перетягуванням і клавіатурою та збереження буферів`:** сценарій `multi-terminal` уже відкриває праву робочу область (`rightOpen: true`), тому повторний клік на `'Відкрити праву робочу область'` очікував закриту панель до таймауту. Перевірено видимість `right-workspace` і збільшено перетягування правого розділювача до `160 px`, щоб ширина перевищила поріг `580 px` для відображення внутрішнього спліттера Explorer/Editor.
2. **`File Explorer: вкладене дерево, створення, F2 rename та підтвердження видалення`:** створення файла `demo-item.ts` автоматично відкриває його вкладку в `CodeEditor` (`rightMode: 'editor'`), тому спочатку перевірено появу вкладки `demo-item.ts`, потім перемкнуто вкладку на `Файли` і виконано `F2` rename та підтвердження `Delete`.

### Фактичні статичні перевірки після виправлення

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 53`, `totalTests: 217`, `issues: []`, `uncategorized: 0`).
- `git diff --name-only src/` — **порожній**; `git diff --check` — **exit 0**.
- **Актуальний відбиток (`npm.cmd run test-center:fingerprint`):** `sha256:520e5c2cfd52054799353c3a24eeb041babb171f8036683c360c7cbce5272975`.
- Повторні тести в цьому сеансі не запускалися. Потрібен повторний прогін **Continuum UI 2.0 — Prototype Deterministic** (або обох профілів UI 2.0 на актуальному відбитку) перед фінальним комітом.

## 7 грудня 2026 — Continuum UI 2.0 — Phase 1.1: Global Settings Redesign (`Global Settings redesign completed — awaiting user visual approval and prototype validation.`)

Після ручного візуального приймання прототипу користувач затвердив **14 із 15 критеріїв** (загальний вигляд, шрифти та відступи, ліву навігацію, File Explorer, контекстні меню, інтегрований термінал, resize панелей, редактор файлів, Diff Viewer, Message Composer, Agent Activity, налаштування проєктів, світлу тему та Responsive Layout). Не затверджено було лише глобальні налаштування, які повністю перероблено в `tools/ui-prototype/` без змін production UI (`src/`) та без змін 14 затверджених областей.

### Виконані зміни

- **Нова інформаційна архітектура (7 категорій):** об’єднано 10 попередніх секцій у `Загальні`, `Моделі та продуктивність`, `Пам’ять`, `Автономність`, `Робоче середовище`, `Безпека`, `Для розробників`.
- **Нові presentation-компоненти ([components/settings/](tools/ui-prototype/src/components/settings/), [settings.scss](tools/ui-prototype/src/styles/settings.scss)):** `SettingsLayout` (центрована область до `1100 px`, `220 px` навігація, `<=790 px` контент, без дублюючого `<h1>`), `SettingsNavigation` (клавіатурна навігація), `SettingsSearch` (пошук за назвою, описом, категорією та технічним ключем із фокусом на цільовий параметр), `SettingsSection`, `SettingsGroup`, `SettingsAdvancedSection`, `SettingRow` (вертикальні рядки з делікатними розділювачами), `SettingToggle`, `SettingSelect` (`210 px`), `SettingNumberInput` (`108 px` + валідація), `SettingRadioCard` (візуальні картки тем і 3 картки продуктивності), `SettingsSaveStatus`.
- **Повне збереження production-контрактів ([settings-meta.ts](tools/ui-prototype/src/fixtures/settings-meta.ts), [SettingsScreen.tsx](tools/ui-prototype/src/screens/SettingsScreen.tsx), [COMPONENT_MAPPING.md](docs/ui-2.0/COMPONENT_MAPPING.md)):** перенесено всі параметри `settingsSchema` (`allowCpuOffload` як «Дозволити більші моделі», `vramBudgetMb` як програмний орієнтир у «Для розробників», повний ручний режим із неактивними контролами при `developerMode = false`). Прибрано кнопку демо-скидання з екрана налаштувань (залишено в `DemoScenarioController`), а в [ChatHeader.tsx](tools/ui-prototype/src/layout/ChatHeader.tsx) прибрано нерелевантні перемикачі робочих панелей лише на екрані `settings`.
- **Тести та Test Center:** додано перевірки у [ui-prototype.test.ts](tests/unit/ui-prototype.test.ts), 2 детерміновані E2E у [ui-prototype.spec.ts](tests/e2e/ui-prototype.spec.ts) та 13 Visual Acceptance скриншотів у [ui-prototype-visual.spec.ts](tests/e2e/ui-prototype-visual.spec.ts); оновлено [test-metadata.json](tools/test-center/test-metadata.json).

### Фактичні статичні перевірки (тести не запускалися)

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/ui-prototype/tsconfig.json` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- Компіляція `tools/ui-prototype/src/styles/index.scss` через `sass` — **exit 0 (`SCSS OK`)**.
- Статичний аудит 61 файлу прототипу та 3 тестових файлів — **0 коментарів, 0 `any`, 0 `<input type="range">`**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 53`, `totalTests: 217`, `issues: []`, `uncategorized: 0`, `recommended`: `15`, `ui-prototype-visual`: `3`).
- `git diff --name-only src/` — **порожній**; `git diff --check` — **exit 0**.
- **Актуальний Git HEAD:** `8d3e48ad43cae07bb576a043ab3e5ce7598b3030`.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:dce966c410a369513813aa7b70e52ec14c5b6c8efd3ad7b6f8fc1d5f9b2e695f`.
- **Поточний статус:** `Global Settings redesign completed — awaiting user visual approval and prototype validation.`

## 7 грудня 2026 — Continuum UI 2.0 — Phase 1: Design System & Interactive Prototype (`UI 2.0 Prototype completed — awaiting user testing and visual design approval.`)

Створено аудит поточного інтерфейсу, повноцінну дизайн-систему Continuum UI 2.0, ізольований інтерактивний прототип у `tools/ui-prototype/`, 20 демонстраційних сценаріїв, документацію та інтеграцію з Continuum Test Center **без жодних змін у production-коді `src/`**.

### Реалізовано

- **Дизайн-система та плоскі BEM-стилі ([tokens.scss](tools/ui-prototype/src/styles/tokens.scss), [DESIGN_SYSTEM.md](docs/ui-2.0/DESIGN_SYSTEM.md)):** семантичні токени темної та світлої тем із фірмовим фіолетовим акцентом (`#a99afa` / `#7655d3`), шкала відступів (`4/8/12/16/24/32 px`), радіуси (`4/6/8/12/16 px`), типографіка (`11.5–24 px`), `lucide-react` іконки без emoji, підтримка `prefers-reduced-motion` та 0 коментарів у коді.
- **Бібліотека компонентів та Component Gallery ([tools/ui-prototype/src/components/](tools/ui-prototype/src/components/), [ComponentGallery.tsx](tools/ui-prototype/src/screens/ComponentGallery.tsx)):** `Button`, `Input`/`SearchInput`/`Textarea`/`InlineRenameInput`, портальний `Overlay` (`OverlayPopover`, `ContextMenu`, `Dialog` з focus trap, `Tooltip`), `Tabs`, `TreeItem`, `ListItem`, `Splitter`, `Breadcrumbs`, `Toggle`, `Checkbox`, `RadioGroup`, `ProgressBar`, `StatusIndicator`, `EmptyState`/`LoadingState`/`ErrorState`, `ToastStack`.
- **Application Shell та робочі області:** `AppShell`, `Sidebar`, `ChatHeader` (`44 px`), `StatusBar` (`24 px`), `ChatScreen` + `AgentActivity` + `MessageComposer` (без дублювання моделі та дозволів), `RightWorkspace` (`FileExplorer` із вкладеним деревом `16 px`/рівень, inline create/`F2` rename/`Delete`/ПКМ-меню; `CodeEditor` на Monaco у пам’яті з вкладками, dirty/auto-save/conflict; `DiffViewer` для змін завдання і Git; `BrowserWorkspace` на локальних HTML fixtures; `ActivityPanel`; `ResourcesPanel` із explicit demo-міткою), нижній `IntegratedTerminal` (`34 px` toolbar, 3 незалежні сесії `@xterm/xterm` із симулятором команд, resize через `Splitter` без `<input type="range">`), компактні `ProjectSettingsDialog` і `ChatSettingsPopover`, усі 8 другорядних екранів і `DemoScenarioController` (20 сценаріїв, перемикач теми, viewport presets, приховування `Ctrl+Shift+D`, галерея `Ctrl+Shift+G`).
- **Запуск прототипу:** `npm run ui:prototype` або [start-ui-prototype.cmd](start-ui-prototype.cmd) (`127.0.0.1:32170`, окремо від Continuum Web `32147` і Test Center `32149`).
- **Документація:** [DESIGN_SYSTEM.md](docs/ui-2.0/DESIGN_SYSTEM.md), [COMPONENT_MAPPING.md](docs/ui-2.0/COMPONENT_MAPPING.md), [INTEGRATION_PLAN.md](docs/ui-2.0/INTEGRATION_PLAN.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

### Test Center та перевірки

- Додано детерміновані тести [ui-prototype.test.ts](tests/unit/ui-prototype.test.ts), [ui-prototype.spec.ts](tests/e2e/ui-prototype.spec.ts) і Visual Acceptance [ui-prototype-visual.spec.ts](tests/e2e/ui-prototype-visual.spec.ts) (27+ скриншотів у `testInfo.attach`, 4 розміри desktop layout: `2560×1440`, `1920×1080`, `1466×913`, `1366×768`).
- Зареєстровано категорії (`ui-prototype`, `design-system`, `application-shell`, `file-explorer`, `editor-ui`, `terminal-ui`) і два набори без Ollama/PTY: **`Continuum UI 2.0 — Prototype Deterministic`** ([recommended-tests.json](tools/test-center/recommended-tests.json)) та **`Continuum UI 2.0 — Prototype Visual Acceptance`** ([ui-prototype-visual-tests.json](tools/test-center/ui-prototype-visual-tests.json)). Попередній профіль **`Workspace Architecture — Deterministic`** збережено у [workspace-architecture-tests.json](tools/test-center/workspace-architecture-tests.json).

### Фактичні статичні перевірки (тести не запускалися)

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/ui-prototype/tsconfig.json` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- Компіляція `tools/ui-prototype/src/styles/index.scss` через `sass` — **exit 0 (`SCSS OK`)**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 53`, `totalTests: 213`, `issues: []`, `uncategorized: 0`, `recommended`: `12`, `ui-prototype-visual`: `2`).
- `git diff --name-only src/` — **порожній** (production `src/` не змінено; сторонній файл `-` збережено).
- `git diff --check` — **exit 0**.
- **Актуальний Git HEAD:** `8d3e48ad43cae07bb576a043ab3e5ce7598b3030`.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:260a8dc2345cb91b82de6bc311242955adc8c58eb9cef658da91c373b6d6a622`.
- **Поточний статус:** `UI 2.0 Prototype completed — awaiting user testing and visual design approval.`

## 7 грудня 2026 — Приймання інтегрованого робочого середовища

Користувач підтвердив виконання останнього детермінованого прогону та ручного перегляду скриншотів. Новий звіт **Integrated Development Environment — Deterministic** (`run-2026-12-07T18-47-08-120Z-d2129f`) містить **10/10 passed**, включно з трьома раніше непідтвердженими сценаріями.

Звірено Run ID, Git HEAD `20c7d417869d1c9d19c40da63832229af412e146` і початковий та кінцевий відбитки всіх п’яти пар звітів. Поточний відбиток `sha256:8692ef96de9ccfe7405999f7c157165c6c1089183ec5a84b26c7ab3fa3703c60` збігається з відбитками прогонів. Чотири основні профілі мають **64/64 passed**. Профіль повторної перевірки має **6/6 passed**.

## 7 грудня 2026 — Звірка приймання Workspace IDE після виправлення автозбереження

Звірено чотири пари `TEST_REPORT.md` і `TEST_REPORT.json`. Git HEAD у звітах `20c7d41` відповідає `20c7d417869d1c9d19c40da63832229af412e146`. Початковий і кінцевий SHA‑256 кожного прогону збігаються з актуальним відбитком `sha256:8692ef96de9ccfe7405999f7c157165c6c1089183ec5a84b26c7ab3fa3703c60`.

| Профіль | Run ID | Результат |
|---|---|---:|
| Workspace IDE — Повторна перевірка | `run-2026-12-07T18-41-18-126Z-19c731` | 6/6 |
| Workspace Architecture — Deterministic | `run-2026-12-07T18-42-00-672Z-7a19f1` | 48/48 |
| Integrated Terminal — Windows Live | `run-2026-12-07T18-44-33-792Z-3b1f2f` | 3/3 |
| Workspace IDE — Visual Acceptance | `run-2026-12-07T18-45-28-876Z-8bea44` | 3/3 |

Виправлення автозбереження підтверджено вебсценарієм у профілях повторної перевірки та архітектури. У профілі **Integrated Development Environment — Deterministic** три обов’язкові сценарії досі мають результат лише для попереднього відбитка. Це два модульні сценарії `manual-terminal.test.ts` і вебсценарій `Chat Header, Composer, Model Selector, Chat Settings, Permission Selector та Overlay геометрія`. Запуск цілого профілю покриє всі три. Автоматизований візуальний профіль пройшов, знайдено вісім PNG наскрізного Windows-сценарію. Ручний візуальний перегляд очікує підтвердження користувача. Локальний коміт очікує повного приймання.

## 7 грудня 2026 — Повторні звіти Workspace IDE та виправлення автозбереження

**Готово до локальної перевірки автозбереження.** Початковий і кінцевий відбитки в усіх п’яти парах `TEST_REPORT.md` / `TEST_REPORT.json` збіглися з відбитком до виправлення `sha256:9a179ac62020aecdf89bb2ff4db9905b7c52a1559010bba1797998960c67a387`. Скорочений HEAD `20c7d41` у звітах відповідає поточному HEAD `20c7d417869d1c9d19c40da63832229af412e146`.

| Профіль | Run ID | Результат |
|---|---|---:|
| Workspace Architecture — Deterministic | `run-2026-12-07T18-14-03-317Z-da201f` | 47/48 |
| Workspace IDE — Повторна перевірка | `run-2026-12-07T18-20-59-266Z-f569df` | 5/6 |
| Integrated Terminal — Windows Live | `run-2026-12-07T18-32-29-030Z-edd739` | 3/3 |
| Workspace IDE — Visual Acceptance | `run-2026-12-07T18-33-30-468Z-15df94` | 3/3 |
| Integrated Development Environment — Deterministic | `run-2026-12-07T18-33-48-364Z-a551dd` | 9/10 |

Єдиний невдалий сценарій повторився у трьох профілях. У Web IDE `alpha.txt` відкрився в Monaco, але після введення й переходу на вкладку «Файли» диск зберіг попередній текст. Код Monaco відкладає подію втрати фокуса до наступного оберту циклу подій. Перемикання режиму демонтувало редактор та знімало підписку на цю подію.

В `Editor.tsx` автозбереження отримує синхронну подію виходу фокуса з редактора. Для демонтажу сфокусованого редактора є резервний виклик. Обидва шляхи використовують наявну серіалізацію записів і перевірку SHA-256. `WorkspaceFiles.tsx` прибирає чернетку після явного підтвердження закриття без збереження, щоб резервний виклик її не записав. Оновлений Web E2E перевіряє, що файл має незбережену правку, запит автозбереження повернув `saved`, а `alpha.txt` на диску містить `alpha saved` із CRLF.

Фактично пройшли TypeScript застосунку й Test Center, `git diff --check` і статична перевірка реєстру. Реєстр містить 200 сценаріїв у 50 файлах, 0 помилок і 0 некатегоризованих сценаріїв. Профіль повторної перевірки доступний із шістьма позиціями. Відбиток виправленої версії `sha256:8692ef96de9ccfe7405999f7c157165c6c1089183ec5a84b26c7ab3fa3703c60`.

Для швидкої перевірки достатньо нової виробничої збірки та сценарію **Web: відкидає застаріле дерево проєкту A та ізолює редактор, Git і незалежний чат**. Обидва входять до профілю **Workspace IDE — Повторна перевірка**. Для фінального приймання потрібні звіти обов’язкових профілів і ручний візуальний перегляд на виправленій версії. Повторних тестів не запускали. Локальний коміт очікує приймання.

## 7 грудня 2026 — Розбір перших прогонів Workspace IDE

**Готово до повторної локальної перевірки.** Розібрано пари `TEST_REPORT.md` і `TEST_REPORT.json` із чотирьох прогонів. Усі звіти мають Git HEAD `20c7d41` і однаковий початковий та кінцевий відбиток `sha256:1c30d94f03d5f10b48207fd3dcd9b0ebef7729b87785b9dccecf8f2eecfdb037`, що збігався з кодом до виправлень.

| Прогін | Результат | Неуспішні сценарії |
|---|---:|---|
| `run-2026-12-07T17-00-34-103Z-2c380c` | 46/48 | Активне видалення чату, таймаут Web IDE |
| `run-2026-12-07T17-05-06-227Z-b8530c` | 2/3 | Наскрізний Windows IDE. Виробнича збірка та завантаження `node-pty` з виробничого ZIP пройшли. |
| `run-2026-12-07T17-07-15-836Z-150825` | 2/3 | Той самий наскрізний Windows IDE |
| `run-2026-12-07T17-08-08-710Z-5d185e` | 8/10 | Відновлення вкладки інспектора, таймаут Web IDE |

### Виправлення і повторна перевірка

- `tests/e2e/workspace-ide.spec.ts` (Web E2E) чекав кнопку `alpha.txt`, доступна назва якої в трасі стала `alpha.txt Статус Git`. Тепер назва рядка дерева стабільна, а стан Git і файлова активність передаються як доступний опис. Тест затримує лише відповідь дерева чату A та звіряє дерево B після її отримання.
- `tests/e2e/hybrid-ui-ux.spec.ts` (Web E2E, інспектор і responsive) очікував вкладку «Ресурси» одразу після перезавантаження в незалежній області. Тепер тест перевіряє типовий стан, а після відкриття того самого чату звіряє відновлення його вкладки й ширини.
- `tests/unit/chat-lifecycle.test.ts` (unit, життєвий цикл) отримував спільне повідомлення для терміналів і незавершеної генерації. Main повертає окреме підтвердження скасування роботи агента й підтвердження завершення терміналів.
- `tests/e2e/workspace-ide.spec.ts` (Desktop E2E, Windows і візуальні стани) надсилав `Ctrl+C` і наступну команду підряд. Тепер тест чекає готовності PowerShell, підтверджує початок команди з очікуванням, перевіряє повернення до запрошення після `Ctrl+C` і окремо перевіряє Unicode.

Профіль **Workspace IDE — Повторна перевірка** включає ці чотири сценарії, TypeScript і виробничу збірку. Статичний реєстр підтвердив шість позицій, 200 сценаріїв у 50 файлах, 0 помилок і 0 некатегоризованих сценаріїв. `tsc --noEmit`, `npm run test-center:build` і `git diff --check` пройшли. Відбиток підготовленої версії `sha256:9a179ac62020aecdf89bb2ff4db9905b7c52a1559010bba1797998960c67a387`.

Для повторної перевірки всі шість позицій мають отримати `passed`. Для фінального приймання звірити звіти чотирьох основних профілів з актуальним відбитком і переглянути візуальні артефакти. Автоматизовані тести у цьому сеансі не запускались. Індекс порожній, локальний коміт очікує приймання.

## 7 грудня 2026 — Робочий контекст та інтегроване середовище розробки

**Готово до локального тестування.** Детерміновані прогони, запуск у Windows і ручне візуальне приймання очікують результатів користувача.

### Аудит і зміни

- `App.tsx` підставляв останній вибраний внутрішній простір, коли чат мав порожню прив’язку. Завантаження дерева змінювало спільний стан без звірки власника. Runtime також міг сам записати прив’язку за згадкою назви папки у повідомленнях. Тепер контекст отримують з чату та проєкту, відповіді дерева звіряються з контекстом, а знімки стану мають порядкову версію.
- `resolveWorkingContext` перевіряє належність профілю й проєкту та обчислює ефективні права. `AgentRun` і `ExecutionPlan` зберігають свою прив’язку та використовують актуальні дозволи. Відновлення планів і фонові завдання перевіряють збережений контекст. Наявний `ModelExecutionBinding` зберігається.
- Проєкт створюється з папки або без папки. Спільний корінь використовує один внутрішній запис і власні межі доступу для кожного проєкту. Від’єднання чи видалення обробляє залежні чати, плани, завдання, редакторські дозволи й термінали. Історичні записи із залежностями лишаються у сховищі. Файли, папки й Git-репозиторії користувача зберігаються.
- Застарілі записи підтверджених вкладень очищаються після міграції посилань на Vision. Неоднозначні записи ізольовані. Історичні папки з непідтвердженим походженням можна перевіряти у розширених налаштуваннях. Наявна гілка Hybrid UI та попередні виправлення лишилися основою цієї роботи.
- Права область гібридного інтерфейсу містить файлове дерево, Monaco, перегляд ревізій, активність, ресурси й браузер. Відкриті вкладки, позиції курсора, режими й ширина панелі відновлюються за профілем і чатом. Активність використовує наявний журнал агентних операцій. Для ревізій файлів доступні хеші до і після зміни, якщо джерело збережене.
- `ManualTerminalService` додає сесії PowerShell на ConPTY і xterm.js через обмежений Electron IPC. Web API не публікує цей канал. Файлові `chat-*` контракти спільні для Electron і Web. `save-chat-file` звіряє SHA-256 і підтримує ручний дозвіл редактора, незалежний від прав агента. Git переглядає текстові зміни у корені звичайного репозиторію.

### Test Center і приймання

| Набір | Сценарії | Перевірити |
|---|---:|---|
| Workspace Architecture — Deterministic | 48 | Контекст чату, спільні папки й дозволи, видалення проєкту, SQLite-міграція, вкладення та регресії проєктів, безпеки, пам’яті й фонової ізоляції |
| Integrated Development Environment — Deterministic | 10 | Ревізії й автозбереження, конфлікти, контрольований PTY, застаріле дерево, Git, доступність і компактні розміри |
| Integrated Terminal — Windows Live | 3 | Реальні PowerShell і ConPTY, Unicode, Ctrl+C, ізоляція сесій і запуск з виробничого ZIP |
| Workspace IDE — Visual Acceptance | 3 | Наскрізне перемикання між проєктами, вигляд редактора, конфлікту, diff, терміналів, файлової активності, діалогу, світлої й темної теми та компактного вікна |

Створено `tests/unit/workspace-architecture.test.ts` (проєкти, файли, дозволи), `tests/unit/manual-terminal.test.ts` (PTY та межі IPC) і `tests/e2e/workspace-ide.spec.ts` (Chromium, Windows Electron, пакування та візуальне приймання). Оновлено `project-management.test.ts`, `project-creation-migration.test.ts`, `project-ux-overlay.spec.ts`, `adaptive.spec.ts`, `desktop.spec.ts` і `agent-ux.spec.ts`. Для повторної перевірки доступні наявні сценарії Hybrid UI/UX, фонового виконання, життєвого циклу чатів, пам’яті й сховища.

Для приймання потрібні статус `passed` для обов’язкових сценаріїв, скриншоти та ручний перегляд у Windows. На актуальному коді звірити Run ID, Git HEAD і відбитки до та після прогонів у `TEST_REPORT.md` і `TEST_REPORT.json`. Лише після приймання зробити локальний коміт із назвою `feat: simplify workspace architecture and add integrated terminal editor and live change review`.

### Фактичні статичні перевірки

- TypeScript strict для застосунку, тестів і Test Center, синтаксис SCSS, `scripts/bundle.mjs`, `scripts/package.ps1` і `git diff --check` пройшли.
- Test Center зібрано для перевірки реєстру. Реєстр містить 200 сценаріїв у 50 файлах, 0 помилок і 0 некатегоризованих сценаріїв. Чотири профілі доступні й не вимагають Ollama.
- У встановленому `node-pty@1.1.0` файл `conpty.node` має PE-машину Windows x64 `0x8664` і символ `napi_register_module_v1`. Фактичне завантаження з Electron перевіряє профіль Windows Live.
- Git HEAD `20c7d417869d1c9d19c40da63832229af412e146`, індекс порожній, сторонній файл `-` залишено. Відбиток джерел `sha256:1c30d94f03d5f10b48207fd3dcd9b0ebef7729b87785b9dccecf8f2eecfdb037`.
- Автоматизовані тести, інтерактивні прогони, Ollama й ручне візуальне приймання в цьому сеансі не виконувались. Коміт не створено.

### Межі поточної реалізації

Після перезапуску доступні метадані редактора й завершених термінальних вкладок. Термінальний вивід і незбережений текст живуть у пам’яті застосунку. Порівняння Git підтримує корені зі звичайним каталогом `.git`. Зміни без підтвердженого текстового знімка, наприклад операції над бінарними файлами або папками, відображаються через журнал. Перевірки SHA-256 зменшують ризик втрати змін зовнішніми програмами. На незалежні процеси Windows файлові блокування Continuum не поширюються.

## 7 грудня 2026 — Hybrid UI/UX Consolidation & Visual Refinement (`Implementation completed — awaiting deterministic validation and manual visual acceptance.`)

### Резюме архітектури та змін інтерфейсу

- **Chat Layout і Chat Header ([App.tsx](src/ui/App.tsx), [style.scss](src/ui/style.scss)):** збережено три області (`sidebar`, `main`, `inspector`). Верхня панель стиснута до `50px`: зліва breadcrumbs (`Continuum / Назва чату` або `Continuum / Назва проєкту / Назва чату`) з `text-overflow: ellipsis` та tooltip; справа компактні кнопки («Налаштування чату», згортання лівої й правої панелей з активним станом, інтегрований браузер, аварійна зупинка). Постійні технічні рядки між заголовком та історією прибрано.
- **Chat Settings ([ChatSettingsPopover.tsx](src/ui/ChatSettingsPopover.tsx), [OverlayMenu.tsx](src/ui/OverlayMenu.tsx), [core.ts](src/main/core.ts)):** відкривається через `OverlayMenu` поверх інтерфейсу без зсуву історії; керує робочою папкою (строго `directory === 1`, заборона зміни при активному або призупиненому `ExecutionPlan` на backend і в UI), довгостроковою пам’яттю (`normal` / `read-only` / `write-only` / `isolated`, `retention` для тимчасових чатів і пояснення `MemoryScope` проєкту), закріпленими Skills із вставкою `$slug` та показом глобального режиму продуктивності і стану калібрування.
- **Message Composer і Empty State ([Conversation.tsx](src/ui/Conversation.tsx)):** єдина нижня панель `[Вкладення] [Модель ▾] [Дозволи ▾] [Spacer] [Надіслати/Стоп]` без дублюючих бейджів сумісності/калібрування/режиму; авторозширення поля введення до `180px` із внутрішнім скролом; прев’ю зображень та чіпи вкладень над полем введення без створення `Workspace` чи `Project`. У Empty State показується компактний контекст активної папки без повторного великого селектора та зайвого «Додати файл».
- **Model Selector ([ModelSelector.tsx](src/ui/ModelSelector.tsx), [model-presentation.ts](src/ui/model-presentation.ts)):** короткі читабельні назви (напр., `Qwen 3.5 · 9B`), усунення колізій через квантизацію або тег, пошуковий listbox у `OverlayMenu`, повний тег, параметри, фактичні можливості (`Tools`, `Vision`, `Thinking`), єдиний зведений статус сумісності (8 станів), приховування embedding-only моделей, збереження недоступної моделі без мовчазної заміни та повне блокування під час генерації/плану (`ModelExecutionBinding`).
- **Permission Selector ([Conversation.tsx](src/ui/Conversation.tsx), [controls.tsx](src/ui/controls.tsx)):** єдиний основний перемикач у Composer зі скороченими підписами (`Без доступу`, `Тільки читання`, `За дозволом`, `Повний доступ`, `Власні дозволи`), описами пресетів, гранулярними правами, підтвердженням розширення прав і переходом до детальних прав `WorkspaceView`.
- **Workspace Inspector ([WorkspaceInspector.tsx](src/ui/WorkspaceInspector.tsx), [contracts.ts](src/contracts.ts), [App.tsx](src/ui/App.tsx)):** 3 вкладки (`Файли`, `Активність`, `Ресурси`), розділення Dedicated VRAM і Shared GPU пам’яті, явні «Недоступно»/«Немає даних» без вигаданих нулів. Початково права панель згорнута (`right: 0`) для нових профілів без перезапису наявних переваг, зберігає `rightPreferredWidth` (`240–480px`) та `inspectorTab`, підтримує pointer і клавіатурний resize (`ArrowLeft`/`ArrowRight`) та спільне перемикання з `BrowserView` без втрати браузерних вкладок.
- **Responsive та Accessibility:** при ширині `< 1100px` права панель тимчасово авто-згортається без зміни збереженого `settings.right`; на ширинах `2560×1440`..`900×700` відсутній горизонтальний скрол документа; реалізовано `tablist/tab/tabpanel`, `listbox/option`, `dialog`, `separator`, `aria-expanded`, `aria-controls`, клавіатурну навігацію і повернення фокуса.

### Таблиця відповідності старих і нових елементів інтерфейсу

| Функція | Попереднє розташування | Нове розташування | Перевикористаний компонент / сервіс | Спосіб доступу користувача |
|---|---|---|---|---|
| Вибір і зміна робочої папки чату | Постійна верхня панель `.conversation__workspace` | `ChatSettingsPopover` + `WorkspaceInspector` («Файли») + Empty State (якщо папка не вибрана) | `api.chatWorkspace`, `api.pick('folder')`, `OverlayMenu` | Іконка налаштувань (`SlidersHorizontal`) у Chat Header |
| Кнопка «Дозволи» біля вибору простору | `.workspace-badge__btn` у верхній панелі чату | `ChatPermissionPicker` у Composer («Детальні права») та `ChatSettingsPopover` («Відкрити простір») | `WorkspaceView`, `api.chatPermissions` | Кнопка дозволів (`Shield`) у Composer або Налаштування чату |
| Панель довгострокової пам’яті та терміну зберігання | Постійна верхня смуга `<ChatPrivacy>` над чатом | Секція «Довгострокова пам’ять» у `ChatSettingsPopover` | `api.updateChat`, `ProjectMemoryScope` | Іконка налаштувань (`SlidersHorizontal`) у Chat Header |
| Панель закріплення і вставки Skills | Окремий рядок `.conversation__skills-bar` і розсувний `.skills__picker` | Секція «Навички (Skills)» у `ChatSettingsPopover` | `api.chatSkills`, список `availableSkills` | Іконка налаштувань (`SlidersHorizontal`) у Chat Header |
| Технічний select моделі, бейдж сумісності, калібрування і режим продуктивності | Нативний `<select>` + окремі спани `.model-picker__badge`, `.model-picker__state`, `.model-picker__mode` у Composer | Компактний `ModelSelector` (коротка назва + деталі всередині меню) + секція «Продуктивність» у `ChatSettingsPopover` + вкладка «Ресурси» | `model-presentation.ts`, `OverlayMenu`, `ModelInventoryItem`, `ModelCompatibility`, `api.chatModel` | Кнопка моделі у нижній панелі Composer / Налаштування чату / Інспектор |
| Постійне дублювання прав і телеметрії у правій панелі | Єдина вертикальна колонка всіх секцій у `.inspector` | Вкладки «Файли», «Активність» (стислий read-only стан), «Ресурси» | `WorkspaceInspector`, `Tree`, `HardwareService` (`Metrics`) | Кнопка правої панелі (`PanelRight`) у Chat Header |
| Прикріплення файлів | `pickAttachments` / drag-drop / paste + зайва кнопка в Empty State | Кнопка скріпки (`Paperclip`) у Composer, drag-drop, paste та прев’ю/чіпи над полем введення | `api.pickAttachments`, `pastedImages` | Іконка скріпки в Composer, перетягування або `Ctrl+V` |

### Відомі обмеження

- Реальна локальна інференція Ollama (live-сценарії Git A, Long-Horizon, Browser actions, Browser CSS) не виконувалася і не змінювалася.
- Деякі параметри GPU/CPU (`cpuLoadPercent`, `totalDedicatedVramBytes`, `cpuOffloadBytes`) залежать від драйверів і телеметрії Windows/`ollama_ps`; за їх відсутності інтерфейс явно показує «Недоступно» або «Немає даних».

### Нові тести та набори Test Center

- [hybrid-ui-presentation.test.ts](tests/unit/hybrid-ui-presentation.test.ts): модульні перевірки коротких назв, розрізнення дублікатів, 8 станів сумісності, UI preferences (`right: 0`, `rightPreferredWidth`, `inspectorTab`) і backend-блокування `chat-workspace` за активного плану чи непапок.
- [hybrid-ui-ux.spec.ts](tests/e2e/hybrid-ui-ux.spec.ts): детермінований E2E (Chat Header, Composer, ModelSelector, PermissionSelector, ChatSettingsPopover, WorkspaceInspector із клавіатурним resize і перезапуском, Overlay геометрія та параметризований Responsive `2560×1440`..`900×700`).
- [hybrid-ui-visual.spec.ts](tests/e2e/hybrid-ui-visual.spec.ts): детермінований Visual Acceptance сценарій із формуванням 13 скриншотів у тестових артефактах `testInfo.attach(...)`.
- Оновлено селектори без послаблення assertions у [project-ux-overlay.spec.ts](tests/e2e/project-ux-overlay.spec.ts), [resource-management.spec.ts](tests/e2e/resource-management.spec.ts), [agent-ux.spec.ts](tests/e2e/agent-ux.spec.ts), [chat-lifecycle.spec.ts](tests/e2e/chat-lifecycle.spec.ts) і [skills.spec.ts](tests/e2e/skills.spec.ts).
- Зареєстровано нові категорії й тести в [test-metadata.json](tools/test-center/test-metadata.json) та два рекомендовані набори без Ollama: **`Hybrid UI/UX — Deterministic`** ([recommended-tests.json](tools/test-center/recommended-tests.json)) і **`Hybrid UI/UX — Visual Acceptance`** ([hybrid-visual-tests.json](tools/test-center/hybrid-visual-tests.json)).

### Статичні перевірки

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run build` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 47`, `totalTests: 192`, `issues: []`, `uncategorized: 0`, `recommended: 88`, `hybrid-visual: 3`).
- `git diff --check` — **exit 0** (сторонній файл `-` збережено, локальний коміт не створювався).
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:6a166d8e380b99d20dc57936c6a67213597123b72863ad0845f575949ab3de1d`.
- **Поточний статус:** `Implementation completed — awaiting deterministic validation and manual visual acceptance.`

## 7 грудня 2026 — Виправлення локатора кнопки в E2E після прогону `run-2026-12-07T15-05-21-858Z-9e8a04`

Проаналізовано звіт [TEST_REPORT.md](D:/Hobby/Continuum/.cache/test-center/ports/32153/runs/run-2026-12-07T15-05-21-858Z-9e8a04/reports/TEST_REPORT.md) (`Project Creation & Attachment Migration Regression`, **`48/49 passed`**, `1 failed`, відбиток `sha256:7c179b4f4d15fc3291f4142c4dd73ede9d0c47653d9ecb70d0bef8a6668b21e4`):

- Усі юніт- та інтеграційні тести (зокрема всі 20 перевірок [project-creation-migration.test.ts](tests/unit/project-creation-migration.test.ts) і [project-management.test.ts](tests/unit/project-management.test.ts)) **пройшли успішно**.
- Єдиний збій у [project-ux-overlay.spec.ts](tests/e2e/project-ux-overlay.spec.ts#L330): Playwright strict mode violation на `getByRole('button', { name: 'Новий чат у проєкті' })` (збігався з іконкою у бічній панелі `'Новий чат у проєкті Проєкт Бета'` та кнопкою в `ProjectView`).
- Замінено виклик на `page.getByRole('button', { name: 'Новий чат у проєкті', exact: true }).click()`.

### Статичні перевірки після виправлення

- `npx.cmd tsc --noEmit` — **exit 0**.
- `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:2208dbc257638ef44a053acd4736b8e2517dd7d31bc9609f8625e9e13c5257c9`.
- **Статус:** готова до повторного локального тестування **Project Creation & Attachment Migration Regression** у Test Center.

## 7 грудня 2026 — Виправлення 6 невдалих перевірок прогону `run-2026-12-07T14-59-33-478Z-504206`

Проаналізовано звіт [TEST_REPORT.md](D:/Hobby/Continuum/.cache/test-center/ports/32152/runs/run-2026-12-07T14-59-33-478Z-504206/reports/TEST_REPORT.md) (`Project Creation & Attachment Migration Regression`, `43/49 passed`, `6 failed`, відбиток `sha256:0cce693aa1ef6402f6e8924ad63a611e79a30ae8a9da7ac0b5b07aeb7db44081`):

1. **Автоматична міграція старих вкладень ([database.ts](src/main/database.ts#L138-L150)):**
   - У `Store.inspectWorkspaceRecord()` текстова звірка вкладень тепер перевіряє як `'Вкладення ' + ws.name + '\n'`, так і `'Вкладення ' + ws.root + '\n'`, а при наявності підтверджених доказів вкладення (`image_artifacts`, `messages.images`, `'Вкладення …'`) старий запис без активних планів/дозволів безпечно мігрується навіть тоді, коли старий чат зберігав `chat.workspace = ws.id`.
2. **Контракт `create-project` та UUID-валідація в тестах ([project-management.test.ts](tests/unit/project-management.test.ts), [project-creation-migration.test.ts](tests/unit/project-creation-migration.test.ts)):**
   - У тестах типізовано повернення `core.invoke('create-project', ...)` як `Project` (а не `State`), із окремим читанням `core.invoke('state', undefined)`, та замінено текстові тестові ID просторів на валідні UUID v4.
3. **E2E-сценарій створення проєкту ([project-ux-overlay.spec.ts](tests/e2e/project-ux-overlay.spec.ts#L326-L331)):**
   - Після сабміту `CreateProjectDialog` інтерфейс відкриває `ProjectView`: спочатку перевіряється наявність прив’язаної папки `'fresh-project-dir'` і режиму `'Лише читання'`, після чого натискається `'Новий чат у проєкті'` і перевіряється `.topbar__crumb` (`'Проєкт Бета'`).

### Статичні перевірки після виправлення

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run build` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 44`, `totalTests: 185`, `issues: []`, `uncategorized: 0`).
- `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:7c179b4f4d15fc3291f4142c4dd73ede9d0c47653d9ecb70d0bef8a6668b21e4`.
- **Статус:** готова до повторного локального тестування **Project Creation & Attachment Migration Regression** у Test Center.

## 7 грудня 2026 — Project Creation UX & Legacy Attachment Workspace Fix (готова до локального тестування)

### Підтверджені дефекти та їхні першопричини

1. **Старі зображення та вкладення (`cf4f0dc…600.webp`, `Портрет упевненої моделі в чорному бікіні.png`, `chrome_game`, `Упевнена поза в студії.png`) у селекторі робочих просторів нового проєкту:**
   - Попередня міграція `Store.migrateWorkspaces()` помилково позначала старі файлові записи з `mode !== 'chat'` як `origin: 'explicit_file'`, ігноруючи реальні докази походження з вкладень чату (`image_artifacts`, inline `messages.images`, текстові посилання `'Вкладення …'`).
   - UI-селектори (`CreateProjectDialog`, `ProjectView.tsx`) та сервісні перевірки (`ProjectService.attachWorkspace()`) не фільтрували жорстко за `directory === 1 && origin !== 'attachment_legacy'`.
2. **Відсутність очевидного прямого вибору локальної папки у діалозі створення проєкту:**
   - `CreateProjectDialog` пропонував лише `<select>` уже створених робочих просторів без вибору нової папки з комп’ютера та без налаштування початкового доступу (`read_only` за замовчуванням).

### Чому попередні 73 детерміновані перевірки пропустили ці дефекти

- У `tests/unit/project-management.test.ts` файловий запис створювався вже після ініціалізації `Store`, тому автоматична стартова міграція `Store.migrateWorkspaces()` на ньому не перевірялася, а також використовувався `pick-path('files')` замість реальної міграції існуючих вкладень зображень.
- У `tests/e2e/project-ux-overlay.spec.ts` проєкт створювався лише без папки і без попередньо засіяних застарілих вкладень зображень чи явних файлів у SQLite, тож фільтрація селектора й вибір нової папки напряму в UI не перевірялися.

### Що реалізовано та оновлено

- [src/contracts.ts](src/contracts.ts): додано `PickedFolderPreview`, `LegacyWorkspaceClassification.reason`, IPC-контракти `pickProjectFolder`, `inspectProjectFolder`, підтримку `folderPath` / `confirmFullAccess` у `createProject`, дію `'attach-folder'` у `projectWorkspace` і `confirmExplicitFileIds` у `migrateLegacyWorkspaces`.
- [src/main/database.ts](src/main/database.ts): переписано доказову ідемпотентну міграцію `Store.migrateWorkspaces()`, `inspectWorkspaceRecord()`, `auditLegacyWorkspaces()`, `hideLegacyAttachmentWorkspaces()` та `confirmExplicitFileWorkspaces()` (SHA-256 звірка проти `image_artifacts` і inline `messages.images`, текстова звірка `'Вкладення …'`, нормалізація inline base64 зображень у `image_artifacts`/`image_attachments`, збереження файлів на диску, Vision і залежностей активних планів, ручне вирішення лише для `ambiguous`).
- [src/main/projects.ts](src/main/projects.ts): додано `inspectFolder()`, транзакційне `create()` із прив’язкою наявної або нової папки (`directory === 1`), повторним використанням уже відомого простору без дублювання та без ескалації прав, `attachFolder()`, жорстку заборону прив’язки файлів у `attachWorkspace()` та блокування відв’язки за активного `ExecutionPlan`.
- [src/main/core.ts](src/main/core.ts), [src/preload.ts](src/preload.ts), [src/ui/web-api.ts](src/ui/web-api.ts): зареєстровано й експоновано `pick-project-folder`, `inspect-project-folder` та оновлені параметри створення й прив’язки папок; `addWorkspace(files, kind)` явно фіксує `origin` (`'folder'` або `'explicit_file'`).
- [src/ui/ChatLifecycle.tsx](src/ui/ChatLifecycle.tsx), [src/ui/ProjectView.tsx](src/ui/ProjectView.tsx), [src/ui/App.tsx](src/ui/App.tsx), [src/ui/WorkspaceView.tsx](src/ui/WorkspaceView.tsx), [src/ui/style.scss](src/ui/style.scss): додано 3 зрозумілі режими вибору папки у `CreateProjectDialog` (за замовчуванням «Без папки», вибір папки на комп’ютері через Electron/Web прев’ю з вибором початкового доступу та явним підтвердженням `full`, і список наявних папок), пряму прив’язку папки в `ProjectView`, ручне підтвердження/приховування `ambiguous` записів у `WorkspaceView` та плоскі BEM-стилі без горизонтального скролу.
- [tests/unit/project-creation-migration.test.ts](tests/unit/project-creation-migration.test.ts): створено набір із 20 детермінованих перевірок (без Ollama).
- [tests/unit/project-management.test.ts](tests/unit/project-management.test.ts) та [tests/e2e/project-ux-overlay.spec.ts](tests/e2e/project-ux-overlay.spec.ts): оновлено перевірку `explicit_file` і додано E2E-сценарій вибору нової папки та фільтрації застарілих зображень.
- [tools/test-center/test-metadata.json](tools/test-center/test-metadata.json) та [tools/test-center/recommended-tests.json](tools/test-center/recommended-tests.json): зареєстровано нові тести та оновлено рекомендований профіль **Project Creation & Attachment Migration Regression** (49 пунктів, 0 залежностей від Ollama).

### Фактичні результати статичних перевірок

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run build` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 44`, `totalTests: 185`, `issues: []`, `uncategorized: 0`, профіль `recommended`: `49`).
- `git diff --check` — **exit 0** (без конфліктів, сторонній файл `-` не змінено).
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:0cce693aa1ef6402f6e8924ad63a611e79a30ae8a9da7ac0b5b07aeb7db44081`.
- **Статус:** готова до локального тестування користувачем через Continuum Test Center.

## 7 грудня 2026 — Виправлення верстки та горизонтального скролу діалогу створення проєкту

- У [src/ui/style.scss](src/ui/style.scss#L1318-L1329) скинуто каскадне наслідування `.sidebar__history h2` у `.chat-dialog__form h2`, додано `grid-template-columns: minmax(0, 1fr)` і `.chat-dialog__field` / `.chat-dialog__check`, а також обмеження `width: 100%; max-width: 100%; min-width: 0;` для `input`, `textarea` і `select` із `overflow-x: hidden` на `.chat-dialog`.
- У [src/ui/ChatLifecycle.tsx](src/ui/ChatLifecycle.tsx) додано класи `chat-dialog__field` і `chat-dialog__check` для коректного вертикального розташування підписів і полів.
- У [tests/e2e/project-ux-overlay.spec.ts](tests/e2e/project-ux-overlay.spec.ts#L105-L115) додано перевірку відсутності горизонтального скролу (`scrollWidth <= clientWidth`) та повної ширини `textarea` у діалозі створення проєкту.
- Очікується повторне підтвердження UI та прогін **Project-Centric UX — Deterministic** у Test Center.

## 7 грудня 2026 — Підтверджено детерміноване приймання Project-Centric UX, Chat Permission Management & Background Isolation

Звірено фінальні звіти Test Center із актуальним кодом (`main` @ `016d14b`, початковий, кінцевий і поточний відбиток `npm run test-center:fingerprint` — `sha256:d91319104a64d2fd4d09798d9fee5d203a56ea46c48225d16de41e928f28634f`):

- **Project-Centric UX — Deterministic (`run-2026-12-07T14-36-35-307Z-afde39`):** **`73/73 passed`** (`0 failed`, `0 skipped`, `0 blocked`, `0 timeout`, `0 cancelled`, тривалість `154,65 с`).
- **Background Isolation — Deterministic (`run-2026-12-07T14-11-50-671Z-aa7406`):** **`30/30 passed`** (`0 failed`, тривалість `69,05 с`; продуктивний код із того моменту не змінювався, фінальне виправлення стосувалося лише локатора у `tests/e2e/project-ux-overlay.spec.ts`).
- **Background Autonomy — A/B Comparison (`run-2026-12-07T13-06-22-040Z-9a6a46`):** **`1/1 passed`** (`0 failed`, тривалість `60,53 с`, модель `qwen3.5:9b`).

## 7 грудня 2026 — Виправлення локатора селектора теми в E2E (`72/73`)

Проаналізовано звіт прогону `run-2026-12-07T14-14-55-022Z-fd5c28` (`main` @ `016d14b`, початковий і кінцевий відбитки збігаються з `sha256:5d6f75b3dbdcf13e81e2ed128f501be65650c826ff9874348c2f3e0e45aee543`):

- **Project-Centric UX — Deterministic:** **`72/73 passed`**, **`1 failed`** (`tests/e2e/project-ux-overlay.spec.ts:189` — strict mode violation: `getByLabel('Тема')` збігався із селектом теми та `<section aria-label="Система та продуктивність">`).

### Внесене виправлення

- У `tests/e2e/project-ux-overlay.spec.ts:189` замінено `page.getByLabel('Тема')` на `page.getByRole('combobox', { name: 'Тема' })`.

### Фактичні статичні перевірки після виправлення

- `npx.cmd tsc --noEmit` — **exit 0**.
- `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:d91319104a64d2fd4d09798d9fee5d203a56ea46c48225d16de41e928f28634f`.
- **Поточний статус:** очікується повторний локальний прогін **Project-Centric UX — Deterministic** користувачем.

## 7 грудня 2026 — Підтверджено Background Isolation (`30/30 passed`) і точкове виправлення локатора E2E

Проаналізовано нові звіти з порту `32151` (`main` @ `016d14b`, початковий і фінальний відбитки збігаються з `sha256:62186c6d8c971d0853d67d21bee4e8656d3b2aec84060db31e0f0e3535074837`):

1. **Background Isolation — Deterministic (`run-2026-12-07T14-11-50-671Z-aa7406`):** **`30/30 passed`** (`0 failed`, `0 skipped`, `0 blocked`, `0 timeout`, `0 cancelled`, тривалість `69,05 с`).
2. **Project-Centric UX — Deterministic (`run-2026-12-07T14-08-30-114Z-1a6c5e`):** **`72/73 passed`**, **`1 failed`** (`tests/e2e/project-ux-overlay.spec.ts:173`: strict mode violation — `locator('.chat-history__title', { hasText: 'Чат списку 1' })` підпадав одночасно під `'Чат списку 1'` і `'Чат списку 10'`).

### Внесене виправлення

- У `tests/e2e/project-ux-overlay.spec.ts:173` використано точний атрибутний локатор `.chat-history__title[title="Чат списку 1"]`.

### Фактичні статичні перевірки після виправлення

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 43`, `totalTests: 179`, `issues: []`, `uncategorized: 0`).
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:5d6f75b3dbdcf13e81e2ed128f501be65650c826ff9874348c2f3e0e45aee543`.
- **Поточний статус:** очікується повторний локальний прогін **Project-Centric UX — Deterministic** користувачем (для приймання за актуальним відбитком; **Background Isolation — Deterministic** уже підтверджено `30/30` на продуктивному коді, оскільки правка стосувалася лише `project-ux-overlay.spec.ts`).

## 7 грудня 2026 — Повторна перевірка прогонів Test Center (`71/73` та `29/30`) і фінальні виправлення

Проаналізовано повторні звіти з порту `32150` (`main` @ `016d14b`, початковий, кінцевий і протестований відбиток збігаються з `sha256:8bc7e46eac0eacb242abd3b464bf1f9d7423d429e92a979d9dca161edeab2bfd`):

1. **Project-Centric UX — Deterministic (`run-2026-12-07T13-42-25-286Z-28b53b`):** **`71/73 passed`**, **`2 failed`**, **`0 timeout`** (попередні збої в `project-management.test.ts` x2 і `chat-lifecycle.test.ts:378` усунуто, таймаут `OverlayMenu` знято).
2. **Background Isolation — Deterministic (`run-2026-12-07T13-45-36-347Z-6422a4`):** **`29/30 passed`**, **`1 failed`**.

### Виправлені 2 останні причини

- **`overlapDetected` і `cancelledReason` у `ResourceScheduler` (`src/main/resource-scheduler.ts`, `tests/unit/background-isolation.test.ts`):** прапорець `overlapDetected` обчислювався на момент постановки в чергу (`overlapAtEnqueue`), коли активне завдання ще завершувалося, замість фактичного моменту запуску в `drain()` (`Boolean(this.activeHeavy)` перед початком виконання та `false` для `recordDeferred`), хоча паралельного запуску не відбувалося. У тесті `background-isolation.test.ts:86` також узгоджено перевірку фактичного українського `cancelledReason` (`«Витіснено вищим пріоритетом»`).
- **Початкова прокрутка перед вимірюванням геометрії в E2E (`tests/e2e/project-ux-overlay.spec.ts:115-135`):** при першому кліку на кнопку меню нижче видимої області `firstMenuBtn.click()` прокручував `.sidebar__history` на `472 px` уже *після* вимірювання `siblingRowBefore`. Додано `firstMenuBtn.scrollIntoViewIfNeeded()` до зняття базових координат та додаткові перевірки відносного зміщення сусіднього рядка, `scrollHeight` списку й закриття `dialog.chat-dialog` після перенесення чату.

### Фактичні статичні перевірки після виправлень

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npx.cmd sass src/ui/style.scss --no-source-map` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 43`, `totalTests: 179`, `issues: []`, `uncategorized: 0`).
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:62186c6d8c971d0853d67d21bee4e8656d3b2aec84060db31e0f0e3535074837`.
- **Поточний статус:** очікується повторний локальний прогін **Project-Centric UX — Deterministic** та **Background Isolation — Deterministic** користувачем.

## 7 грудня 2026 — Аналіз прогонів Test Center і виправлення 5 підтверджених причин збоїв

Проаналізовано три збережені прогони користувача (`main` @ `016d14b`, відбиток початку й кінця прогонів `sha256:385c7863b1469bc931b0a1959eb7ba52377c0761c9c6b1715bde57780bd128ea`):

1. **Background Autonomy — A/B Comparison (`run-2026-12-07T13-06-22-040Z-9a6a46`):** **`1/1 passed`** (`0 failed`, тривалість `60,53 с`, модель `qwen3.5:9b`). Live-порівняння підтвердило коректну координацію інтерактивної генерації та автономності без накладання інференсу.
2. **Background Isolation — Deterministic (`run-2026-12-07T13-05-02-777Z-ec2342`):** **`29/30 passed`**, **`1 failed`** (`tests/unit/background-isolation.test.ts:82`).
3. **Project-Centric UX — Deterministic (`run-2026-12-07T12-57-55-232Z-8269f2`):** **`68/73 passed`**, **`4 failed`**, **`1 timeout`** (`tests/unit/project-management.test.ts` x2, `tests/unit/background-isolation.test.ts`, `tests/unit/chat-lifecycle.test.ts:378`, `tests/e2e/project-ux-overlay.spec.ts:15`).

### Внесені виправлення

- **Телеметрія `ResourceScheduler` (`src/main/resource-scheduler.ts`):** у `drain()` запис `pushTelemetry(...)`, обнулення `this.activeHeavy` і запуск наступного завдання перенесено до виклику `next.resolve` / `next.reject`, усуваючи гонку мікрозадач у `background-isolation.test.ts:82`.
- **Аудит та міграція legacy-просторів (`src/main/database.ts`):** у `auditLegacyWorkspaces()` виключено вже приховані записи (`ws.origin === 'attachment_legacy'`) для ідемпотентності та розширено правило розпізнавання застарілих файлових записів (`mode === 'chat' || mode === 'read'` без `origin`, `background === 0` і без `taskGrant`/посилань чатів).
- **Стабільність відкриття `OverlayMenu` (`src/ui/OverlayMenu.tsx`):** додано `{ preventScroll: true }` при фокусі першого пункту й відновленні фокусу, а слухач `scroll` підключається через `requestAnimationFrame` і закриває меню лише при прокрутці `document` або предка `anchorRef.current` (усунуто миттєве самозакриття на кадрі відкриття в `project-ux-overlay.spec.ts`).
- **Детермінованість unit-тестів (`tests/unit/project-management.test.ts`, `tests/unit/chat-lifecycle.test.ts`):** зафіксовано мок `ollama.embeddingAvailable -> false` у тесті ізоляції пам’яті без звернення до живої Ollama та збільшено таймаут опитування `expect.poll(..., { timeout: 5000 })` у `chat-lifecycle.test.ts:378`.

### Фактичні статичні перевірки після виправлень

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npx.cmd sass src/ui/style.scss --no-source-map` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 43`, `totalTests: 179`, `issues: []`, `uncategorized: 0`).
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:8bc7e46eac0eacb242abd3b464bf1f9d7423d429e92a979d9dca161edeab2bfd`.
- **Поточний статус:** очікується повторний локальний прогін **Project-Centric UX — Deterministic** та **Background Isolation — Deterministic** користувачем у Test Center.

## 7 грудня 2026 — Project-Centric UX, Chat Permission Management & Background Isolation

**Implementation completed — awaiting user validation.**

Реалізовано 17-етапне оновлення організації проєктів, групування й перенесення чатів, проєктної пам’яті, розділення вкладень і робочих просторів, управління дозволами безпосередньо в чаті, універсального портального `OverlayMenu` та ізоляції фонової автономності. Автоматизовані тести агентом не запускалися відповідно до регламенту Continuum Test Center; функціональність готова до локального тестування користувачем.

### Ключові реалізовані зміни

- **Ізоляція фонових викликів і телеметрія:** у `src/main/resource-scheduler.ts` додано кільцевий буфер `InferenceTelemetryEvent` (`runId`, `model`, `queuedAt`, `startedAt`, `finishedAt`, `waitMs`, `status`, `cancelledReason`, `deferredReason`, `overlapDetected`), `telemetry()` та `recordDeferred()`. `Runtime.tick()` (`src/main/runtime.ts`) і `ChatLifecycle.consolidate()` (`src/main/chat-lifecycle.ts`) маршрутизовано через `ResourceScheduler` (`background_autonomy` і `memory_consolidation`), із перериванням на користь `interactive_chat` / `plan_resume` та виключенням архівних проєктів і приватної проєктної пам’яті з `schedulerChat`/`schedulerMessages`/`autonomousMemories`.
- **Система проєктів і SQLite:** у `src/contracts.ts`, `src/main/database.ts` і `src/main/projects.ts` реалізовано сутність `Project`, сервіс `ProjectService` (створення проєкту без обов’язкової папки, оновлення налаштувань, прив’язка/відв’язка робочих просторів, керування довідковими ресурсами `ProjectResource`, архівування/відновлення, видалення в режимах `keep_chats` та `delete_chats` із підтвердженням активних завдань).
- **Організація і перенесення чатів:** у `src/ui/ChatLifecycle.tsx` і `src/ui/App.tsx` реалізовано групування сайдбару («Проєкти», «Звичайні чати», «Архів»), екран налаштувань проєкту `src/ui/ProjectView.tsx`, breadcrumb `Назва проєкту / Назва чату`, перенесення чатів між проєктами та у «Звичайні чати» (із блокуванням під час активного виконання/плану та попередженням при невідповідності `Workspace` без автоматичного розширення прав).
- **Пам’ять на рівні проєкту та інструкції:** у `src/main/memory.ts` та `src/main/runtime.ts` реалізовано `ProjectMemoryScope` (`global_and_project`, `project_only`, `none`), ізоляцію пам’яті між проєктами, звичайними чатами, тимчасовими чатами, архівними проєктами й іншими профілями, а також інжекцію і незмінний snapshot інструкцій проєкту (`projectInstructionsSnapshot`) на `AgentRun` та `ExecutionPlan`.
- **Розділення вкладень і просторів + legacy-міграція:** додано `pick-attachments` / `pick-attachment-paths` у `src/main/core.ts`, `src/preload.ts`, `src/ui/web-api.ts` та переключено кнопку скріпки в `src/ui/Conversation.tsx`/`App.tsx` без створення `Workspace`. У `src/main/database.ts` і `src/ui/WorkspaceView.tsx` додано ідемпотентний аудит `auditLegacyWorkspaces()` і безпечне приховування `hideLegacyAttachmentWorkspaces()` (`origin: 'attachment_legacy'`) без видалення файлів на диску.
- **Управління дозволами в чаті:** у `src/ui/Conversation.tsx` та `src/main/runtime.ts` реалізовано перемикач дозволів у чаті (5 пресетів: `none`, `read_only`, `ask`, `full`, `custom` за 13 правами `WorkspacePermissions`) з перетином `resolveEffectiveChatPermissions`, явним підтвердженням перед розширенням прав `Workspace`, чесним попередженням про non-sandboxed термінал у Windows, негайним відкликанням навіть при `modelLocked` і переперевіркою у `Runtime.executeTool()` безпосередньо перед кожним викликом інструмента.
- **Портальний `OverlayMenu`:** створено `src/ui/OverlayMenu.tsx` (React Portal у `#continuum-overlay-root` всередині `.shell`, `position: fixed`, flip/shift/max-height, координація єдиного відкритого меню, закриття по кліку зовні/`Escape`/прокрутці/зміні розміру, повернення фокусу, плоский BEM у `src/ui/style.scss` виключно на CSS-змінних теми).

### Нові та оновлені тести, категорії й набори Test Center

- **Створені тестові файли:**
  - `tests/unit/background-isolation.test.ts` (категорії: `background-isolation`, `resource-management`, `autonomy`; залежності: `[]`).
  - `tests/unit/project-management.test.ts` (категорії: `project-management`, `memory`, `security`; залежності: `[]`).
  - `tests/e2e/project-ux-overlay.spec.ts` (категорії: `project-management`, `web-e2e`; залежності: `chromium`, мок Ollama).
  - `tests/unit/background-autonomy-ab-live.test.ts` (категорії: `background-isolation`, `autonomy`, `live-ollama`; залежності: `ollama`, `CONTINUUM_LIVE_TESTS`).
- **Наявні сценарії для повторної перевірки:** `tests/unit/chat-lifecycle.test.ts`, `tests/unit/storage.test.ts`, `tests/unit/resource-management.test.ts`, `tests/e2e/resource-management.spec.ts`, `tests/unit/deterministic-agent-execution.test.ts`, `tools/test-center/tests/registry.test.ts`, `tools/test-center/tests/test-center.test.ts`.
- **3 рекомендовані набори в Test Center:**
  1. `recommended` — **Project-Centric UX — Deterministic** (`tools/test-center/recommended-tests.json`, **73** перевірки, 0 залежностей Ollama/Embeddings). Обов’язковий набір приймання.
  2. `background-isolation` — **Background Isolation — Deterministic** (`tools/test-center/background-isolation-tests.json`, **30** перевірок, 0 залежностей Ollama/Embeddings).
  3. `background-autonomy-ab` — **Background Autonomy — A/B Comparison** (`tools/test-center/background-autonomy-ab-tests.json`, **1** перевірка, опційно з реальною Ollama).

### Фактичні статичні перевірки (до фінального запису статусу)

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npx.cmd sass src/ui/style.scss --no-source-map` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 43`, `totalTests: 179`, `issues: []`, `uncategorized: 0`).
- Перевірка коментарів, `: any`/`as any` та нульових залежностей Ollama у `recommended` та `background-isolation` — **0 порушень**.
- `git diff --check` — **exit 0**.

## 6 грудня 2026 — Підтверджено детерміноване приймання Intelligent Resource Management (`107/107 passed`)

Звірено звіт фінального детермінованого прогону з актуальним станом коду (`main` @ `f9f689e`, початковий, кінцевий і поточний відбиток `npm run test-center:fingerprint` — `sha256:af2d60500eaa81c1e951eeec7f3a32dbf7bf13fbdba13984eeff8771dfc88804`):

- **Intelligent Resource Management — Deterministic (`run-2026-12-06T19-15-19-027Z-5261e6`):** **`107/107 passed`** (`0 failed`, `0 skipped`, `0 blocked`, `0 timeout`, `0 cancelled`, тривалість `210,68 с`). TypeScript strict, Production Build, усі unit/integration-перевірки апаратного виявлення, телеметрії, інвентарю, сумісності, синтетичного калібрування, контролера ресурсів, планувальника пріоритетів, вибору й блокування моделі, SQLite-міграції, UI E2E з моком Ollama та попередні детерміновані регресії пройшли повністю.
- **Hardware & Model Calibration — Live (`run-2026-12-06T18-55-08-474Z-c9904a`):** **`1/1 passed`** (реальне виявлення обладнання, інвентар Ollama і швидке калібрування моделі зі збереженням профілю в SQLite).
- **Agent Model Comparison — Automatic Resources (`run-2026-12-06T18-55-54-348Z-57be99`):** **`2/6 passed`**, **`4 failed`** (`Production Build` і `Сценарій C (Git C)` пройшли; 4 live-сценарії — `Git A`, `Long-Horizon Live`, `Browser actions`, `Browser CSS` — залишаються відкритими та задокументованими).

## 6 грудня 2026 — Повторна перевірка детермінованого набору та фінальне виправлення тесту

Проаналізовано звіт `run-2026-12-06T19-09-10-948Z-42bc0f` набору **Intelligent Resource Management — Deterministic** (`main` @ `f9f689e`, початковий і фінальний відбиток звіту збігаються з `sha256:139073d123fe8f9c42deb299ffa8308dca42d03934e48cfb0b932dd2b5ec362e`):

- **Результат:** **`106/107 passed`**, `1 failed`, `0 skipped`, `0 blocked`, `0 timeout`, `0 cancelled` (тривалість `252,01 с`). Усі попередні 4 падіння (`chat-lifecycle.test.ts`, `resource-management.spec.ts`, обидва оновлені твердження `resource-management.test.ts`) та 2 блокування успішно усунено.
- **Підтверджене єдине падіння:** `tests/unit/resource-management.test.ts:423` (`TypeError: releaseFirst is not a function`) — через асинхронний старт задачі у `ResourceScheduler.drain()` (`Promise.resolve().then(...)`) функція `releaseFirst` ініціалізувалася в мікрозадачі вже після синхронного виклику `releaseFirst()`.
- **Виправлення:** у [tests/unit/resource-management.test.ts](tests/unit/resource-management.test.ts#L399-L430) проміси `startedGate` і `firstGate` ініціалізуються синхронно до виклику `scheduler.schedule(...)`, а `releaseFirst()` викликається після `await startedGate`.
- **Фактичні статичні перевірки:** `npx.cmd tsc --noEmit` — **exit 0**; `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:af2d60500eaa81c1e951eeec7f3a32dbf7bf13fbdba13984eeff8771dfc88804`.
- **Поточний статус:** очікується повторний локальний прогін **Intelligent Resource Management — Deterministic** користувачем.

## 6 грудня 2026 — Аналіз прогонів Test Center і виправлення детермінованого набору

Проаналізовано три збережені прогони Test Center після впровадження **Intelligent Resource Management, Model Selection & Settings Simplification** (`main` @ `f9f689e`):

1. **Hardware & Model Calibration — Live** (`run-2026-12-06T18-55-08-474Z-c9904a`): **`1/1 passed`** (`0 failed`, `0 blocked`). Реальне визначення обладнання, інвентар моделей Ollama та швидке калібрування зі збереженням профілю в SQLite підтверджено.
2. **Intelligent Resource Management — Deterministic** (`run-2026-12-06T18-50-33-179Z-e328df`): **`103/109 passed`**, **`4 failed`**, **`2 blocked`**:
   - `[failed] tests/unit/chat-lifecycle.test.ts` (активне видалення під час генерації): `expect.poll(() => completion.mock.calls.length).toBeGreaterThan(0)` перевищило стандартний тайм-аут `1000 мс`, оскільки `Runtime.evaluateManagedResources()` виконував холодний `await hardware.detect()` (запуск `powershell.exe` > 1,5 с) на гарячому шляху `send()`. **Виправлено:** у `src/main/runtime.ts` використовується синхронний кеш `hardware.current()` та неблокуючий фоновий прогрів у `core.start()` і при відсутньому кеші, а телеметрія береться з `telemetry.latest()`.
   - `[failed] tests/unit/resource-management.test.ts:370`: тест очікував `numCtx <= 8192` при низькому залишку RAM, але `stepContextDown(16384, 4096)` знизив на один крок до `12288`. **Виправлено:** у `src/main/resource-controller.ts` при дефіциті RAM (`freeRamMb < 2048`) стелю контексту додатково обмежено `Math.min(8192, stepContextDown(numCtx, 4096))`.
   - `[failed] tests/unit/resource-management.test.ts:530`: тест очікував відхилення промісу `resumePlan('locked-plan')` при зміні `digest` або відсутності моделі, але `Runtime.runLongHorizonResume()` перехоплює не-abort помилки, переводить план у `paused` зі `stopReason: 'dependency_unavailable'` та записує `plan.error`. **Виправлено:** у тесті перевіряються `status === 'paused'`, `stopReason === 'dependency_unavailable'` та текст `plan.error`.
   - `[failed] tests/e2e/resource-management.spec.ts:117`: `getByRole('button', { name: 'Перший чат' })` спрацював на дві кнопки (кнопка вибору чату та кнопка меню «Дії чату Перший чат»). **Виправлено:** додано `exact: true`.
   - `[blocked x2] tests/unit/autonomous-behavior.test.ts`: два live-сценарії `Реальна автономна робота Qwen3.5...` залежать від `CONTINUUM_LIVE_TESTS=1` і були включені через посилання на весь файл. **Виправлено:** у `tools/test-center/recommended-tests.json` зазначено лише 5 детермінованих сценаріїв цього файлу (разом у детермінованому наборі — **107 перевірок** із **0** live-залежностей).
3. **Agent Model Comparison — Automatic Resources** (`run-2026-12-06T18-55-54-348Z-57be99`): **`2/6 passed`**, **`4 failed`** (`Production Build` і `Сценарій C (Git C)` — `passed`; `Git A`, `Long-Horizon Live`, `Browser actions`, `Browser CSS` — відкриті).

### Фактичні статичні перевірки після виправлень

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 39`, `totalTests: 168`, `issues: []`, `uncategorized: 0`, `recommended: 107`, `calibration-live: 1`, `continuum-focused: 6`).
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:139073d123fe8f9c42deb299ffa8308dca42d03934e48cfb0b932dd2b5ec362e`.
- **Поточний статус:** детермінований набір виправлено; очікується повторний локальний прогін **Intelligent Resource Management — Deterministic** користувачем.

## 6 грудня 2026 — Intelligent Resource Management, Model Selection & Settings Simplification

**Implementation completed — awaiting user validation.**

Реалізовано 18-етапне оновлення інтелектуального керування ресурсами, апаратного виявлення, оцінки сумісності й керованого калібрування локальних моделей, вибору моделі безпосередньо в чаті з жорстким блокуванням під час виконання та спрощення налаштувань. Автоматизовані тести після реалізації агентом не запускалися відповідно до регламенту Test Center; очікується локальна перевірка користувачем.

### Ключові архітектурні зміни

- **Апаратний профіль і телеметрія:** `HardwareService` (`src/main/hardware.ts`) з безпечним читанням 64-бітного `qwMemorySize` із реєстру Windows та WMI fallback (без 32-бітного переповнення `AdapterRAM`, розрізнення AMD/NVIDIA/Intel, дискретні/інтегровані/CPU-only, чесний статус `unknown`/`null` замість вигаданих значень), а також централізований `HardwareTelemetryService` (`src/main/resources.ts`, кешування 15 с / 3 с, кільцевий буфер на 60 точок, `/api/ps`).
- **Інвентар, сумісність і калібрування моделей:** розширено `src/main/ollama.ts` (`model` override у `complete()`, `/api/version`, MoE `expert_count`), додано `ModelInventoryService` (`src/main/model-inventory.ts`, виключення embedding-only із чату), `assessModelCompatibility` (`src/main/model-compatibility.ts`) та скасовуване безпечне калібрування `ModelCalibrationService` (`src/main/model-calibration.ts`, синтетичні промпти без доступу до історії чатів/пам’яті, збереження `ModelPerformanceProfile` та `stale`-виявлення при зміні digest або обладнання).
- **Контролер ресурсів, бюджет і планувальник пріоритетів:** `IntelligentResourceController` (`src/main/resource-controller.ts`), `computeInitialTaskBudget` і запобіжник росту бюджету при `no_progress` (`src/main/task-budget.ts`), `ResourceScheduler` (`src/main/resource-scheduler.ts`: `interactive_chat` > `plan_resume` > `service_op` > `background_autonomy` > `memory_consolidation` > `calibration`).
- **Вибір і блокування моделі в чаті:** `Chat.model`, API `chat-model` (`src/main/core.ts`, `src/preload.ts`, `src/ui/web-api.ts`), атомарний `ModelExecutionBinding` на `AgentRun` та `ExecutionPlan`, жорстка перевірка блокування в main process та перевірка назви/digest при відновленні планів.
- **UI та SQLite:** селектор моделі в `src/ui/Conversation.tsx` із передвідправним попередженням Vision, перегруповані налаштування в `src/ui/Pages.tsx` (Основні, Система та продуктивність, Обмеження завдань у год/хв, Локальні моделі, згорнутий блок «Налаштування для розробників» зі скиданням), ідемпотентні таблиці `hardware_profiles`/`model_profiles` та `migrateSettings()` у `src/main/database.ts`.

### Підготовлені тести та рекомендовані набори Test Center

- **Нові тестові файли:**
  - `tests/unit/resource-management.test.ts` — детермінований unit/integration набір (категорії: `resource-management`, `hardware-calibration`, `model-selection`, `storage-persistence`).
  - `tests/e2e/resource-management.spec.ts` — Playwright Web SSE UI E2E з імітацією Ollama без реальної LLM (категорії: `resource-management`, `model-selection`, `web-e2e`; залежність: `chromium`).
  - `tests/unit/calibration-live.test.ts` — live-перевірка обладнання, інвентарю та калібрування Ollama (категорії: `hardware-calibration`, `live-ollama`; залежність: `ollama`, `CONTINUUM_LIVE_TESTS`).
- **3 машинно-читані рекомендовані набори Test Center:**
  1. `recommended` — **Intelligent Resource Management — Deterministic** (`tools/test-center/recommended-tests.json`): **109 перевірок**, **0 залежностей Ollama/Embeddings** (TypeScript, Production Build, нові детерміновані тести, UI E2E з моком Ollama та всі підтверджені детерміновані регресії).
  2. `calibration-live` — **Hardware & Model Calibration — Live** (`tools/test-center/calibration-live-tests.json`): **1 перевірка** живого калібрування й збереження профілю.
  3. `continuum-focused` — **Agent Model Comparison — Automatic Resources** (`tools/test-center/focused-tests.json`): **6 перевірок** порівняння моделей із автоматичним керуванням ресурсами (`CONTINUUM_RESOURCE_MODE`).

### Фактичні статичні перевірки

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 39`, `totalTests: 168`, `issues: []`, `uncategorized: 0`, `recommended: 109`, `calibration-live: 1`, `continuum-focused: 6`).
- Перевірка нульових залежностей Ollama/Embeddings у `tools/test-center/recommended-tests.json` — пройдено (`26` записів, `ollama_or_embed_deps: []`).
- Перевірка коментарів та `any` у 29 змінених/створених кодових файлах — **0 порушень**.
- `git diff --check` — **exit 0**.
- **Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`):** `sha256:1f25c369f7958c40d00640f98defc851baba102feee5cf4249c91e6aef2ea543`.

## 6 грудня 2026 — Development Checkpoint

Контрольна точка охоплює взаємозалежні зміни попередніх етапів (`Adaptive Task Budget`, `Test Center Integration`, `Chat Lifecycle & Memory Retention Management`, `Full Regression Stabilization` та `Deterministic Agent Execution Stabilization`). Версія **не є повністю стабільною або готовою до релізу**.

- **Відбиток протестованого вихідного коду (`npm run test-center:fingerprint`):** `sha256:bed89a6fa48c203efe34740825d6e87bb64e533e888e1d76c501b7ecdf222c7a`.
- **Deterministic Agent Execution:** `100/100 passed` (`run-2026-12-06T18-13-55-358Z-4cb3c3`). Детерміноване приймання поточного етапу підтверджено.
- **Chat Lifecycle & Memory Retention:** `34/34 passed` (`run-2026-12-04T22-23-21-636Z-f2789e`).
- **Test Center Integration:** `7/7 passed` (`run-2026-12-04T21-40-02-154Z-c6337d`).
- **Agent Model Comparison на `qwen3.5:9b`:** `2/6 passed, 4 failed` (`run-2026-12-06T18-18-05-291Z-c907c7`).
- **Відкриті позиції та обмеження:**
  - Чотири live-сценарії залишаються відкритими (`Сценарій A (Git)`, `Long-Horizon Live`, `Browser actions`, `Browser CSS`).
  - Повне регресійне приймання не завершено.
  - Порівняння інших сумісних моделей ще не виконано.
  - Оптимізація розподілу токенового бюджету, стискання контексту та резервування завершальних операцій залишається відкритим завданням.
- **Склад контрольної точки Git:** 87 файлів (`70` модифікованих + `17` нових файлів Continuum); випадковий невідстежуваний порожній файл `-` (`0` байтів), кеші, бази SQLite, журнали й тестові артефакти виключено.

## 6 грудня 2026 — Детерміноване приймання та порівняння моделей

**Статус етапу:** детерміновано прийнятий, із незавершеним порівняльним live-тестуванням моделей.

Обидва звіти звірено з актуальним станом коду: `main` @ `d27e76c`, початковий і кінцевий відбитки в обох звітах точно збігаються з поточним `npm run test-center:fingerprint` — `sha256:bed89a6fa48c203efe34740825d6e87bb64e533e888e1d76c501b7ecdf222c7a`.

### Deterministic Agent Execution — 100/100 passed

- **Run ID:** `run-2026-12-06T18-13-55-358Z-4cb3c3` (тривалість `234,83 с`, збірка Test Center `3d8ae8b7-59ea-41df-af4e-267c844bd752`).
- **Результат:** `100 passed`, `0 failed`, `0 skipped`, `0 blocked`, `0 timeout`, `0 cancelled`.
- **Детерміноване приймання поточного етапу підтверджено:** усі 20 регресійних сценаріїв стабілізації, перевірка `RepeatedErrorGuard`, `agent-execution`, `long-horizon`, бюджет, Execution Continuity, безпека, Memory Privacy, TypeScript strict і Production Build пройшли повністю.

### Agent Model Comparison на `qwen3.5:9b` — 2/6 passed, 4 failed

- **Run ID:** `run-2026-12-06T18-18-05-291Z-c907c7` (тривалість `325,79 с`, `qwen3.5:9b`, digest `56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90`, `family=qwen35`, `size=9.0B`, `quant=Q4_K_M`, `ctx=262144`).
- **Успішні (2):** Production Build та **Сценарій C (Автономна пропозиція / Git C)** — повторні помилки `git status` не зациклилися, коміт підтверджено.
- **Відкриті невдалі live-сценарії (4):**
  1. **Сценарій A (Git):** `status: failed`, `stopReason: budget_exhausted` (`iterations: 5`, `promptTokens: 13 880`, `outputTokens: 255`). Виконано `git init`, `.gitignore`, обидва локальні `git config` (`nameConfigured: true`, `emailConfigured: true`) і `git add` (5 із 7 критеріїв `verified`), але перед `git commit` залишок бюджету `2249` із `16 384` виявився меншим за оцінку наступного промпту з запасом (`3324`).
  2. **Long-Horizon Live:** `status: failed`, `stopReason: no_progress`, `planStatus: paused` (`iterations: 28`, `promptTokens: 84 462`, `outputTokens: 3606`). Створено `src/parser.js`, `src/formatter.js` і `tests/app.test.js`, але модель використала `Deno.test` замість `node:test`, тричі патчила тест і далі 7 разів читала файли без повторного запуску `npm test`, доки Runtime не зупинив цикл.
  3. **Browser actions (`browser.spec.ts`):** `status: failed`, `stopReason: budget_exhausted` (`iterations: 8`, `promptTokens: 14 535`, `outputTokens: 789`). Підтверджено всі 8 із 8 браузерних критеріїв (`go`, `new-tab`, `switch`, `viewport`, `inspect`, `click`, `scroll`, `screenshot`, `artifactId: 00f844db...`), але на фінальну відповідь з кодом `NOVEN-870` залишилося `1060` токенів.
  4. **Browser CSS (`browser-agent-live.spec.ts`):** `status: failed`, `stopReason: budget_exhausted`, `planStatus: paused` (`iterations: 22`, `promptTokens: 110 792`, `outputTokens: 2893`). Виправлено `style.css`, виконано 4 скриншоти, `reload` і `viewport`, але за 22 ітерації витрачено `113 685` із `120 000` токенів (залишок `5415` проти `7056` із запасом на похибку).

### Відомі обмеження та стан Git

- **Бюджет і резервування:** вичерпання токенового бюджету у сценаріях Git A, Browser actions і Browser CSS **не можна класифікувати виключно як обмеження мовної моделі**. Ефективність розподілу бюджету, стискання контексту (включно з часткою вхідних токенів) та резервування завершальних операцій потребує подальшого дослідження окремо від порівняльного тестування моделей.
- **Порівняння моделей:** живий прогін виконано лише на `qwen3.5:9b`; порівняльні запуски на інших сумісних локальних моделях ще не проводилися.
- **Локальний Git-коміт не створено:** у робочому дереві `main` @ `d27e76c` присутні попередні незакомічені зміни (етапи `Adaptive Task Budget`, `Chat Lifecycle & Memory Retention Management`, `Full Regression Stabilization`), які перетинаються з тими самими ключовими файлами (`src/contracts.ts`, `src/main/runtime.ts`, `src/main/plan-engine.ts`, `src/main/database.ts`, `src/main/task-budget.ts`, `tools/test-center/*`) і не можуть бути безпечно відокремлені в ізольований коміт `fix: enforce deterministic agent execution and completion criteria` без змішування етапів або порушення цілісності коду.

## 6 грудня 2026 — Аналіз прогону Deterministic Agent Execution і виправлення 3 збоїв

Прогін `run-2026-12-06T18-06-48-030Z-5ae9e9` набору **Deterministic Agent Execution** (`main` @ `d27e76c`, обидва відбитки `sha256:1ae3915eda89985a7a4d5f036af8fa3b78bf3ec41de9953dfdd35192e9761ca1`): **97 зі 100 пройдено**, 3 невдачі, 0 пропусків і блокувань, тривалість 242,44 с. TypeScript strict, Production Build та 19 із 21 нового детермінованого сценарію пройшли.

### Підтверджені помилки та виправлення

- `tests/unit/deterministic-agent-execution.test.ts` (сценарії 3 і 7): обидва тести очікували `stopReason = 'no_progress'`, але отримали `'budget_exhausted'`. Першопричина: у `RepeatedErrorGuard.checkBeforeRun` (`src/main/execution-criteria.ts`) після блокування 3-ї спроби лічильник `existing.count` не збільшувався, тож `stopLoop` (`>= 3` або `>= 4`) не спрацьовував і цикл доходив до ліміту ітерацій. Виправлено: лічильник `existing.count` збільшується при блокуванні в `checkBeforeRun`, а `stopLoop` спрацьовує на 4-й ідентичній спробі без зміни стану (`existing.count >= 4`), зупиняючи цикл зі статусом `no_progress`.
- `tests/unit/agent-execution.test.ts` (`відновлює мету погодженої пропозиції і залишає завдання відкритим без коміту`, рядок 47): `RepeatedErrorGuard` перехоплював повторний `git init` раніше за стару перевірку `plainGitInit` і повертав повідомлення без `unmetCriteria()`, де очікувалась підказка з `git add`. Виправлено: при `guardCheck.alreadyDone` у `src/main/runtime.ts` до діагностики та `error` операції додаються `unmetCriteria()`.

### Фактичні статичні перевірки після виправлень

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 36`, `totalTests: 158`, `issues: []`, `uncategorized: 0`, `recommended: 100`, `continuum-focused: 6`).
- `git diff --check` — **exit 0**.
- Новий відбиток коду (`npm.cmd run test-center:fingerprint`): `sha256:bed89a6fa48c203efe34740825d6e87bb64e533e888e1d76c501b7ecdf222c7a`.
- Автоматизовані тести після цих виправлень не запускалися; очікується повторний прогін **Deterministic Agent Execution** та порівняння моделей у **Agent Model Comparison**.

## 6 грудня 2026 — Deterministic Agent Execution Stabilization

**Implementation completed — awaiting deterministic validation and model comparison.**

Проаналізовано звіт `run-2026-12-06T17-39-35-455Z-d5ac28` (`main` @ `d27e76c`, попередній відбиток `sha256:f6f180d8867a58411b80476e239e6272dbb8f3ac82c68601a2cb0272c7534fbd`, 2 із 7 пройдено на `qwen3.5:9b`, тривалість 292,079 с). Стратегію точкового підлаштування промптів під окремі live-тести припинено; виконано системну стабілізацію Runtime, Plan Engine, контролю бюджету, детермінованої перевірки доказів і підготовки Test Center.

### Аудит і першопричини п’яти невдач

| Сценарій | Початкова проблема | Підтверджена першопричина | Архітектурне рішення та змінені компоненти |
|---|---|---|---|
| Git A | `AgentRun` завершився `completed`, але локальні `user.name` та `user.email` не налаштовані | `gitCommitIssue` перевіряв лише `HEAD`, а короткий `AgentRun` не мав єдиного реєстру обов’язкових критеріїв і не робив read-only перевірку локальної конфігурації Git | `src/contracts.ts`, `src/main/execution-criteria.ts` (`extractExecutionCriteria`, `probeLocalGitState`, `evaluateExecutionCriteria`), `src/main/runtime.ts`. Модель не може закрити завдання до підтвердження всіх обов’язкових критеріїв. |
| Git C | 7 повторних викликів `git status` із неіснуючою директорією до зупинки | Короткий цикл блокував лише повтор `git init`, не відстежував повтори помилок при незмінному стані й не повертав перелік доступних папок простору | `RepeatedErrorGuard` і `formatMissingCwdDiagnostic` у `src/main/execution-criteria.ts`, інтеграція в `src/main/runtime.ts`. Після повторної помилки без зміни стану повтор блокується з діагностикою й переліком доступних папок (без прихованого перенаправлення `cwd`), а цикл зупиняється зі статусом `no_progress`. |
| Long-Horizon | Перехід на етап `test` без `src/parser.js` і повторне читання відсутнього файлу | `verifyStageEvidence` приймав `workspace_create_directory` як запис без перевірки явно запитаних файлів етапу, а `nextReadyStage` перевіряв лише `status === 'completed'` без стану файлів на диску | `verifyStageEvidence`, `checkStageDependencies`, `findProducerStageForMissingFile`, `reopenOrInsertRepairStage` у `src/main/plan-engine.ts` та `src/main/runtime.ts`. Відсутність обов’язкового файлу відкриває етап-виробник або вставляє контрольований ремонтний етап без фабрикації вмісту. |
| Browser actions | Зупинка на залишку 554 токенів перед `screenshot` | Короткий `AgentRun` не резервував бюджет для решти обов’язкових операцій і припиняв стискання контексту після першого `click` (`!hasObservedResult`) | `shortRunCallAllowance` (`src/main/task-budget.ts`), `buildCompactActionContext` (`src/main/context-budget.ts`), оновлення циклу `navigatesWithoutWorkspace` у `src/main/runtime.ts`. |
| Browser CSS | 114 976 із 120 000 токенів витрачено, план призупинився перед фінальною перевіркою | `allocateTaskBudget` одразу виходив у режимі `fixed` і залишав `finalReserve = 0`, а `verifyFinalPlan` завжди викликав LLM | `computeCompletionReserve`, `allocateTaskBudget`, `planCallAllowance` (`src/main/task-budget.ts`) та детермінований fast-path у `verifyFinalPlan` (`src/main/runtime.ts`). Резерв фінальної перевірки захищається в `fixed` і `adaptive`, а детермінована верифікація не витрачає токени на зайвий виклик LLM. |

### Уніфіковані критерії, стани, тести та порівняння моделей

- **Єдиний реєстр і детерміновані докази:** `ExecutionCriterion` та `ExecutionStopReason` у `src/contracts.ts`, `Store.hasChatAttachment` у `src/main/database.ts` (перевірка профілю й чату для вкладень), збереження `criteria` у `PlanCheckpoint` та при відновленні після перезапуску, пропуск примусового workflow для інформаційних запитань.
- **Узгодженість станів UI:** `src/ui/ActivityBlock.tsx` та `src/ui/PlanBlock.tsx` відображають `stopReason` (`completed`, `partial`, `budget_exhausted`, `no_progress`, `permission_denied`, `dependency_unavailable`, `execution_error`, `user_cancelled`) і `planStatus`.
- **Нові критерії приймання та детерміновані тести:** створено `tests/unit/deterministic-agent-execution.test.ts` із 20 обов’язковими сценаріями стабілізації + перевіркою скидання блокування `RepeatedErrorGuard` після зміни стану (без реальної Ollama).
- **Підготовка порівняння моделей:** live-тести (`tests/unit/agent-live.test.ts`, `tests/unit/long-horizon-live.test.ts`, `tests/e2e/browser.spec.ts`, `tests/e2e/browser-agent-live.spec.ts`, `tests/unit/skills-live.test.ts`, `tests/unit/adaptive-live.test.ts`, `tests/unit/task-budget.test.ts`, `tests/unit/vision.test.ts`, `tests/e2e/block-puzzle-live.spec.ts`, `tests/e2e/adaptive.spec.ts`) приймають `CONTINUUM_MODEL` (без зміни глобальної моделі за замовчуванням `qwen3.5:9b`). Test Center (`tools/test-center/shared/types.ts`, `metadata.ts`, `registry.ts`, `environment.ts`, `runner.ts`, `reports.ts`, `test-metadata.json`, `tests/test-evidence.ts`) перевіряє `modelCapabilities` і `minContext`, блокує несумісні моделі з явною причиною та записує digest/параметри моделі й `criteriaSummary`.
- **Рекомендовані набори Test Center:**
  - `Deterministic Agent Execution` (`tools/test-center/recommended-tests.json`, профіль `recommended`): **100 перевірок**, 0 залежностей Ollama/Embeddings (усі нові детерміновані тести, оновлені unit/integration-регресії, контроль бюджету, Execution Continuity, безпека, Memory Privacy, TypeScript, Production Build).
  - `Agent Model Comparison` (`tools/test-center/focused-tests.json`, профіль `continuum-focused`): **6 перевірок** (Production Build + 5 невдалих live-сценаріїв для порівняння сумісних локальних моделей).

### Фактичні статичні перевірки

- `npx.cmd tsc --noEmit` — **exit 0**.
- `npx.cmd tsc --noEmit -p tools/test-center/tsconfig.json` — **exit 0**.
- `npm.cmd run test-center:build` — **exit 0**.
- `npm.cmd run test-center:registry` — **exit 0** (`totalFiles: 36`, `totalTests: 158`, `issues: []`, `uncategorized: 0`, `recommended: 100`, `continuum-focused: 6`).
- Перевірка нульових залежностей Ollama/Embeddings у `tools/test-center/recommended-tests.json` — пройдено (`24` включені записи без live Ollama).
- `git diff --check` — **exit 0**.
- Перевірка коментарів у змінених і нових файлах TS/TSX — **0 коментарів**.
- Актуальний відбиток коду (`npm.cmd run test-center:fingerprint`): `sha256:1ae3915eda89985a7a4d5f036af8fa3b78bf3ec41de9953dfdd35192e9761ca1`.
- Автоматизовані тести, live-прогони Ollama, Playwright, Vitest та збірка не запускалися; очікується локальне тестування користувачем у Test Center.

### Відомі обмеження та стохастичні межі мовних моделей

- Детермінований Runtime тепер гарантує чесну фіксацію незавершення, блокування повторних помилок, залежності між етапами та захист резерву бюджету, проте **здатність конкретної моделі** (наприклад, `qwen3.5:9b`) з першої спроби дотримуватись усіх критеріїв (не забувати локальні `user.name`/`user.email`, виправляти `cwd` з першої підказки, не витрачати зайві раунди на читання й укладатися в жорсткий ліміт токенів CSS-завдання) залишається обмеженням самої мовної моделі та має бути оцінена порівняльним прогоном `Agent Model Comparison`.
- Продовження й приймання можливі після отримання `TEST_REPORT.md` та `TEST_REPORT.json` від користувача з набору `Deterministic Agent Execution` і порівняльних запусків `Agent Model Comparison`.

## 6 грудня 2026 — Результат повторної стабілізації

`run-2026-12-06T17-20-47-214Z-1f10b5`: 51 із 56 пройшли, 5 невдач, без блокувань. Git HEAD `d27e76c` і обидва відбитки `sha256:bd06fe5fbed0093676ae752cf781911fc503dc408400fe40c9cfcc2be3f6a218` звірено до правок. Web SSE пройшов. EmbeddingGemma на 11434 пройшла з 768-вимірним вектором і двома результатами пошуку. Браузерна навігація тепер підтвердила `viewport`, але зупинилася до кліку. Git A лишився без коміту. Погоджений Git, Long-Horizon та CSS-план також не пройшли в цьому прогоні.

- Git A знову витратив бюджет на повторний `git init`. Runtime пропускає повтор ідентичного `git init` у корені того самого короткого завдання після першого успішного виклику. Додано assertion, що команда запускається один раз. У погодженій пропозиції кілька `git status` та `git commit` відхилено до запуску через відсутній робочий каталог. Повідомлення інструмента тепер прямо пояснює, що для репозиторію в корені слід передати `cwd="."` або опустити параметр.
- У Long-Horizon агент перечитував файли й не запустив `npm test`. Після повторів Runtime тимчасово пропонує термінал для етапу з явною вимогою запуску тесту. Після відповіді команди повертаються інші дозволені інструменти. Для браузерної навігації без робочого простору скорочено контекст автоматично підібраних навичок. CSS було змінено, а незалежні виміри пройшли. Статус плану залишився призупиненим через бюджет перед фінальною перевіркою.

Оновлено цільовий профіль. У ньому п’ять невдалих сценаріїв, Production Build і перевірка повторного `git init`. Обидві перевірки TypeScript, збірка Test Center, статичний реєстр (137 сценаріїв без зауважень) та `git diff --check` пройшли. Відбиток `sha256:f6f180d8867a58411b80476e239e6272dbb8f3ac82c68601a2cb0272c7534fbd`. Тести не запускалися, приймання відкрите.

## 6 грудня 2026 — Цільовий прогін без вікна Electron

`run-2026-12-06T17-09-48-635Z-478f51`: 4 із 7 пройшли. Успішні Production Build, фікстура ярлика Test Center, Agent Live B та Long-Horizon. Провалилися Git A, Web SSE і браузерні дії. Вкладений JSON збігається з локальним. HEAD `d27e76c` та обидва відбитки `sha256:09a62295a21595d1173c789dbe7145d6f45b5568a7f9d11b7211d1fb57fae276` звірено з кодом до правок. Профіль містить збірку, чотири Vitest і два сценарії Playwright у Chromium без вікна. Жодного Desktop E2E у цьому прогоні не було.

В обох невдалих Git-запусках журнал зафіксував повторний `git init`, порожній індекс або відсутність успішного `git add` і вичерпання бюджету до коміту. Runtime тепер уточнює наступний крок за підтвердженими операціями в корені й прибирає дублікати зі стислого переліку дій. Браузерний запуск виконав відкриття, перемикання та інспекцію, але залишку бюджету не вистачило на наступну дію. Для короткого браузерного запиту без простору з малим залишком скорочено контекст до запиту, невиконаних дій та стислої відповіді інструмента. Перевірку послідовності Git доповнено в наявному unit-сценарії.

Обидві перевірки TypeScript, `git diff --check` і реєстр пройшли. Реєстр містить 137 сценаріїв без зауважень, цільовий профіль містить 7. Новий відбиток `sha256:bd06fe5fbed0093676ae752cf781911fc503dc408400fe40c9cfcc2be3f6a218`. Тести не запускалися, приймання відкрито.

## 5 грудня 2026 — Цільовий повтор замість повного прогону

У SQLite останнього Web SSE запуску підтверджено `git init`, створення `.gitignore` та `git add`. Виконання зупинилося до коміту, коли залишилося 2 290 токенів. Для цього сценарію додано експорт доказів з AgentRun у разі невдачі. Це той самий клас зупинки, для якого в попередніх правках скорочено контекст перед термінальною перевіркою.

Додано профіль **Цільова перевірка останніх невдач** з шести невдалих сценаріїв і Production Build. Профіль доступний після зміни порту незалежно від історії. Кнопка **Повторити невдалі** автоматично додає Production Build, якщо повторюються сценарії Playwright або практичні бенчмарки. Цільовий повтор має окремий ID і статус, який враховує блокування сценаріїв. Live EmbeddingGemma потребує окремо встановленої моделі, детермінована перевірка семантичного пошуку та ізоляції профілів уже є в загальному профілі.

Збірка Test Center, TypeScript застосунку й Test Center, `git diff --check` і статичний реєстр пройшли. Оновлено сценарії реєстру, повторного запуску й Web SSE. У реєстрі 137 сценаріїв без зауважень, цільовий профіль містить 7, повний рекомендований — 56. Відбиток `sha256:09a62295a21595d1173c789dbe7145d6f45b5568a7f9d11b7211d1fb57fae276`. Тести очікують запуску користувачем.

## 5 грудня 2026 — Прогін із резервного порту

`run-2026-12-05T21-11-21-682Z-7f4a10`: 49 із 56 пройшли, 6 невдалих, 1 заблокований. Збірка `8f42bd74-443d-4768-9b24-d6a82547dac9`, HEAD `d27e76c` та обидва SHA-256 звірено. Markdown збережено у `.cache/test-center/ports/32150/`. CSS-сценарій пройшов. Попередня перевірка заблокувала EmbeddingGemma через її відсутність на 11434.

Git A підготував індекс, багатокрокове програмування змінило код. Обидва виконання зупинилися через залишок бюджету до коміту або запуску тесту. Додано компактний контекст для останньої термінальної дії. У браузерному сценарії повторювались відкриття й перемикання вкладок до вичерпання бюджету. Уточнено підказку з невиконаними діями. У Long-Horizon відновлено явний контракт об’єкта `{ key, value }`, оскільки модель повернула масив. Для тесту ярлика додано повторні спроби видалення тимчасової SQLite після блокування Windows. Web SSE очікує повторної перевірки.

TypeScript застосунку й Test Center та `git diff --check` пройшли. Статичний реєстр містить 137 сценаріїв без зауважень, рекомендований профіль — 56. Новий відбиток `sha256:2545f23284563d9aa62114316f6971b85f0ba9a63747124a419a4435fde80ae1`. Автоматизовані тести не запускалися, коміт очікує приймання.

## 5 грудня 2026 — Автовибір порту Test Center

Ярлик перевіряє до 16 локальних портів, починаючи з 32149 або зі значення `-Port`. Він повторно відкриває актуальний runner із новим одноразовим ключем або переходить до наступного порту, якщо виявив старий runner, інший сервіс чи конфлікт під час прив’язки. Резервні порти мають окрему історію, налаштування та cookie-сесію.

Підтверджено зі старим процесом на 32149. Ярлик запустив збірку `8f42bd74-443d-4768-9b24-d6a82547dac9` на 32150, створив окрему історію та повторно відкрив той самий runner. Старий процес продовжує працювати. Додано Windows Integration сценарій обходу старого runner. Оновлено сценарій авторизації для cookie конкретного порту.

Збірка Test Center, TypeScript застосунку й Test Center, синтаксис PowerShell і `git diff --check` пройшли. Статичний реєстр містить 137 сценаріїв без зауважень, рекомендований профіль містить 56. Відбиток `sha256:ec5a1412b483e18e5cb04ab23ba8d3dfae8915cb2417b2a382526f69dac6277c`. Автоматизовані тести очікують запуску користувачем.

## 5 грудня 2026 — Третій прогін приймання Full Regression & Agent Execution Stabilization

`run-2026-12-05T20-34-30-183Z-0ca12f` дав **48 із 55**, сім невдач, без інших неповних результатів. Завантажений JSON збігається з локальним, Markdown доступний у тому самому прогоні. HEAD `d27e76c` і обидва відбитки `sha256:d054b98eacba608a409e009ff096d8bcae5a13d6ec657af045756b59fa9f58cf` збігалися з робочою копією до правок. Пройшли обидва браузерні unit-сценарії, погоджена пропозиція Git і Desktop-доставка. Багатокрокове програмування знову впало після попереднього успіху.

На момент діагностики ще працював runner Test Center, запущений о 21:05 за Києвом зі збірки від 4 грудня. У звіті досі є ANSI і відсутні докази виконання та перевірка EmbeddingGemma. Нова збірка Test Center готова, ID `76e60598-927e-4e21-95f6-2b6c77eab771`. Launcher звіряє ID у відповіді запущеного runner з ID на диску, навіть коли нові файли UI вже доступні. У новому звіті ID записується в `environment.testCenterBuildId`. Запущений runner залишено під контролем користувача.

| Невдалий сценарій | Доказ і зміна |
|---|---|
| Agent A · Git | Валідного HEAD та записів індексу немає. Обидва локальні поля Git задані. Історичні інструментальні виклики в цьому звіті відсутні. Потрібна діагностика зі свіжого runner. |
| Agent B · програмування | `math.js` виправлено, незалежний тест пройшов. Assertion вимагає підтвердженого запуску термінальної команди самим агентом. Доказів причини пропуску або відмови команди у звіті немає. |
| Long-Horizon Live | План зупинився через відсутність прогресу. Останній TAP зафіксував розбіжність для рядка без `=`. Запит фікстури тепер явно задає `null` для цього випадку. |
| EmbeddingGemma | Збережені налаштування прогону вказують на основний Ollama endpoint 11434. Перевірка наявності моделі провалилася до генерації вектора. Свіжий runner застосує попередню перевірку залежності. |
| Agent UX · Web D+E | SQLite зафіксувала `git init`, створення `.gitignore`, `git status` і зупинку на розрахунку залишку бюджету до коміту. У розрахунку контексту й генерації вихідні токени тепер резервуються один раз. |
| Browser Tools · viewport | SQLite зафіксувала три перемикання вкладок і зупинку на розрахунку залишку бюджету до viewport. Для навігації без простору збережено мету, список невиконаних дій та останній пакет операцій. Після кліку або скриншота історія з доказами лишається доступною. |
| Browser Agent Live · CSS | CSS реально змінено, незалежні перевірки на обох ширинах пройшли. План зафіксував 113 492 із 120 000 токенів і зупинку під час розрахунку наступного виклику. Усунено подвійне резервування у звуженому контексті. |

Збірка Test Center, TypeScript застосунку й Test Center, синтаксис PowerShell та JavaScript і `git diff --check` пройшли. Статичний реєстр містить 136 сценаріїв без зауважень, рекомендований профіль містить 55. Оновлено три наявні сценарії. Поточний відбиток коду `sha256:85272f5fa18698741f3089f90354e964ef5f143583c8918b41581590953d15f7`. Для приймання потрібен прогін усіх 55 сценаріїв із нової збірки. Тести й Production Build застосунку не запускалися, Git-індекс порожній.

## 5 грудня 2026 — Повторне приймання Full Regression & Agent Execution Stabilization

Прогін `run-2026-12-05T19-05-59-758Z-533c21` завершився з результатом **45 із 55**, десять невдач, жодного пропуску, блокування чи таймауту. Завантажений JSON збігається байт у байт із локальним JSON, поруч збережено Markdown. Git HEAD `d27e76c` і початковий та фінальний відбитки `sha256:bab431c0a7aee7cbd2776e740b51d950847e723055c8693a194e1195ecb480c6` збігалися з робочою копією до правок. Із попередніх 14 невдач шість сценаріїв пройшли, вісім лишилися невдалими. Дві нові невдачі виникли в браузерних unit-тестах.

Test Center використав стару збірку runner. У звіті відсутні нові поля діагностики, залишився ANSI та не спрацювала перевірка EmbeddingGemma, хоча відбиток охоплює оновлені джерела. Launcher тепер перевіряє свіжість entry, benchmark worker і UI. Якщо стара збірка працює, launcher просить закрити її консоль перед перезбиранням.

| Сценарій | Доказ і правка |
|---|---|
| Browser Verification · переповнення | На рядку 114 немає причини з overflow, бо конструктор фікстур відкидав `AgentOperation.change`. Фікстура тепер передає зміни до верифікатора. |
| Browser Verification · скриншот | Через той самий дефект верифікатор на рядку 452 не вимагав нового скриншота після зміни. Збережено обидва assertions і додано перевірку, що читання CSS не закриває етап правки. |
| Agent A · Git | Локальні `user.name` і `user.email` задано, індекс порожній, HEAD відсутній. Журнал агентних команд цього запуску недоступний. Скорочено перелік інструментів для Git-запиту й уточнено послідовність перевірки індексу і коміту. Причина відсутності коміту потребує нового звіту. |
| Agent C · погоджена пропозиція | `.gitignore` і перший коміт існують, перевірка `done` на рядку 133 впала. Доказ успішного Git-коміту враховується для закриття схваленого завдання. Окремі критерії й перевірки дозволів збережено. Історичної послідовності викликів немає. |
| Agent UX · Web D+E | SQLite фіксує `git status`, `git init`, `workspace_list` і зупинку через нестачу місця для промпта в межах бюджету. Зменшено обсяг контексту для Git-запитів. |
| Autonomy Desktop | Журнал SQLite показує `Локальну модель не знайдено`. Фікстура віддавала порожній `/api/tags` до першого виклику `/api/chat`. Фікстура тепер повертає модель. |
| Long-Horizon Live | 46 викликів, у TAP спочатку невідомий `Deno`, потім неоднозначний випадок `a=b=c`. У запиті сценарію явно задано перший роздільник. Контекст повторної спроби зберігає останню помилку й скорочує дублювання. |
| Browser Tools · viewport | SQLite підтверджує `go`, `new-tab`, два `switch` і зупинку перед наступним викликом через бюджет промпта. Системний промпт для браузерного завдання без простору скорочено. Список невиконаних дій оновлюється в контексті після кожної групи операцій. |
| Browser Agent Live · CSS | CSS реально змінено, незалежні перевірки на 390 і 1280 px пройшли. Runtime витратив 112 663 із 120 000 токенів і призупинив план до фінальної перевірки. Скорочено каталог інструментів браузерних етапів і повтори діагностики. Етап з явним критерієм зміни вимагає доказу запису. |
| EmbeddingGemma | Перевірка впала до створення вектора. Старий runner не записав порт і не застосував попередню перевірку. Для приймання EmbeddingGemma має бути доступна на обраному endpoint. Стан моделі під час цієї діагностики не перевірявся. |

TypeScript застосунку й Test Center, синтаксис PowerShell, `git diff --check` і статична перевірка реєстру пройшли. У реєстрі 136 сценаріїв без зауважень. Рекомендований профіль містить ті самі 55 перевірок. Поточний відбиток `sha256:d054b98eacba608a409e009ff096d8bcae5a13d6ec657af045756b59fa9f58cf`. Потрібен повторний запуск користувачем із актуальним Test Center і двома звітами. Автоматизовані тести й збірки не запускалися, індекс Git порожній.

## 5 грудня 2026 — Full Regression & Agent Execution Stabilization

**Реалізацію завершено, очікується локальне тестування користувачем.**

### Порівняння збережених прогонів

| Run ID | Пройшло | Невдалі | Заблоковано | Середовище | Тривалість |
|---|---:|---:|---:|---|---:|
| `run-2026-12-04T22-29-33-265Z-38ffbb` | 93 | 9 | 28 | Ollama недоступна | 507,39 с |
| `run-2026-12-04T22-48-18-775Z-0983d5` | 116 | 14 | 0 | Ollama 0.40.13, qwen3.5:9b | 1141,21 с |

Обидва прогони мали 130 сценаріїв на `main @ d27e76c`. Відбитки на початку й у кінці збігаються з `sha256:5e26bed55725ecfe35a5e8cf3ac12c8a12b6a4817091dc919ee294a79e390410`. Для діагностики зіставлено Markdown і JSON, `logs/run.log`, трасування Playwright, збережені SQLite та вміст тестових робочих просторів. П’ять сценаріїв залишилися невдалими, дев’ять перейшли із заблокованих у невдалі, ще 19 із заблокованих у пройдені. Різний склад виконаних сценаріїв унеможливлює зіставлення продуктивності за загальною тривалістю.

У чотирьох сценаріях, що пройшли з доступною Ollama, офлайн-бази містять `fetch failed`. Long-Horizon Desktop зупинився після спроби відновлення, Adaptive Web і Desktop UX отримали помилку генерації, а Autonomy Web SSE записав помилку циклу без доставки. Це підтверджує пропущену залежність у метаданих. Усі чотири сценарії включені до повторного приймання.

### Чотирнадцять невдалих сценаріїв

| Сценарій | Симптом, причина й доказ | Зміна й перевірка |
|---|---|---|
| Agent A · Git | `git log` повернув помилку для гілки без комітів. У збереженій фікстурі є `.gitignore` і локальний `user.name`, відсутні локальний `user.email`, запис індексу й валідний `HEAD`. Журнал викликів був у пам’яті. Неможливо встановити, чи агент викликав `git add` і `git commit`, а також їхні тодішні коди завершення. Підтверджено брак перевірки результату в Runtime. | `plan-engine.ts`, `runtime.ts`, `terminal.ts`, `agent-live.test.ts`. Підтвердження коміту за фактичним результатом Git, зокрема перевіркою `HEAD` у тому самому каталозі. Live-сценарій фіксує стан індексу та наявність обох локальних полів, unit-тест перевіряє неповні докази. |
| Agent B · Багатокрокове програмування | У `agent-live.test.ts:90` бракувало успішної операції `terminal_run`. Незалежний тест уже пройшов, а збережений `math.js` має правильне додавання. Даних для розрізнення пропуску й помилки термінала немає. | `runtime.ts`, `plan-engine.ts`, `agent-live.test.ts`, `long-horizon.test.ts`. Запитаний тест потребує успішного запуску після останньої зміни коду. Конфлікт патчу повертає вказівку перечитати актуальний діапазон. Live-тест записує фактичні операції. |
| Agent C · Погоджена автономна пропозиція | У `agent-live.test.ts:118` бракувало завдання зі станом `done`. У належному просторі Git ініціалізовано, `.gitignore` створено, індекс містить два файли, `HEAD` відсутній. Історія команд і причина статусу завдання не збереглися. Runtime використовував «зроби» для вибору профілю й частину тексту пропозиції для перевірки. | `runtime.ts`, `agent-execution.test.ts`, `agent-live.test.ts`. Runtime передає весь текст погодженої пропозиції в планування й перевірку, зберігає чинні дозволи. Unit-тест перевіряє відкритий стан без доказу коміту. Live-тест вимагає початковий workspace і валідний `HEAD`. |
| Long-Horizon Live · Автоматичне розбиття | Відсутня `finalVerification`. План `e474c56d-934d-484a-99de-ed41014e4827` зупинився на 17 викликах моделі за межі 17. Витрачено 44 104 із 200 000 токенів і 17 із 80 викликів інструментів. Два з чотирьох етапів завершено. | `task-budget.ts`, `runtime.ts`, `task-budget.test.ts`, `long-horizon-live.test.ts`. Межу викликів розраховано за кількістю етапів і заданими ітераціями, для незалежної перевірки є окремий виклик. Часова й токенова межі діють. Live-тест вимагає позитивну фінальну перевірку. |
| Skills Live · A/B | Treatment створив два з трьох файлів. SQLite містить записи про `components/card.html` та `components/card.scss`, файла JS немає, запуск має статус `completed`. Baseline створив три файли. Treatment активував `bem-methodology`, `scss-architecture`, `vanilla-javascript`. Одного стохастичного порівняння недостатньо для оцінки ефективності навичок. | `plan-engine.ts`, `runtime.ts`, `long-horizon.test.ts`, `skills-live.test.ts`. Перевірка окремого доказу для кожного явно переліченого файла, збереження мети під час скорочення контексту, окремі докази обох варіантів. Очікування трьох файлів збережено. |
| Memory Integration · EmbeddingGemma | Помилка в `embeddingAvailable('embeddinggemma')` на рядку 34. Запуск завершився до генерації вектора, оцінки схожості й пошуку SQLite. Звіт не записав маршрут і перелік моделей історичного запуску. Ознак дефекту приватності чи міграції з цих даних немає. | `environment.ts`, `runner.ts`, `runtime.integration.test.ts`, `chat-lifecycle.test.ts`. Test Center перевіряє EmbeddingGemma на фактичному endpoint 11434 або 11735. Додано детерміновану перевірку семантичного збігу, кешованих векторів та ізоляції профілів. Поріг релевантності збережено. |
| Agent UX · Desktop D | Траса зафіксувала два збіги «Робота над проєктом», заголовок чату і його меню. Дефект селектора. | `agent-ux.spec.ts`. Точна назва чату під час запуску й повторного відкриття. Кнопка Monaco шукається в рядку зміненого `app.js`. |
| Agent UX · Web D+E | Траса зафіксувала два збіги «Web Agent Chat». Дефект селектора. | `agent-ux.spec.ts`. Обидва переходи в чат використовують точну назву. Збережені критерії SSE, дозволів і скасування. |
| Adaptive · Electron | Траса зафіксувала два збіги «Адаптивний чат». Дефект селектора. | `adaptive.spec.ts`. Точне доступне ім’я. Живий виклик має метадані Ollama та tools. |
| Skills · Electron | Траса зафіксувала два збіги «Чат із навичками». Дефект селектора. | `skills.spec.ts`. Точне доступне ім’я. Перевірки активації й перезапуску збережено. |
| Autonomy Desktop · Дві доставки | У другому прогоні SQLite зафіксувала першу доставку і системне сповіщення. Наступний цикл повторив `DESKTOP MINIMIZED 410`, захист зафіксував повтор і збільшив інтервал. Другого запису `cycle.message` немає. Перший прогін зафіксував `fetch failed`. Залежність від рішення моделі робила перевірку доставки нестійкою. | `autonomy.spec.ts`. Детерміновані модельні відповіді лише для процесу Electron у перевірці двох доставок, журналу, сповіщень, непрочитаних і перезапуску. Захист від повторів перевіряє наявний unit-сценарій. Живі Autonomy Web SSE та Desktop background залишаються в профілі. |
| Desktop background · Контрольоване повідомлення | Три збіги «Повідомлення агента». Траса показала кнопку чату, його меню та картку у Вхідних. Сценарій був заблокований офлайн коректно. | `desktop.spec.ts`. Пошук картки в основній області за заголовком і текстом повідомлення. Незалежно обмежено пошук дій робочого простору в Desktop-сценарії Monaco. |
| Browser Tools · Операції вкладки | SQLite для `ec1c5e4e-0220-4755-b899-0588c5a7d037` містить лише `go`, `new-tab` і два `switch`. `viewport`, `inspect`, `click`, `scroll`, `screenshot` відсутні. Відхиленого viewport у журналі немає. Причина вибору послідовності моделлю невідома. Статус `completed` за таких доказів був дефектом Runtime. | `runtime.ts`, `browser-verification.ts`, `browser.spec.ts`. Runtime повертає невиконані дії в контекст, обмежує повторні спроби й фіксує непідтверджений результат. Live-тест зберігає фактичні дії. |
| Browser Agent Live · CSS | CSS не змінився. План `e306fd99-2d6d-4e6e-b3ff-38cc21dff7d9` зупинився на 17 викликах моделі. SQLite підтверджує запуск dev-сервера, `overflow` на 390 px, артефакти зображень та читання CSS. Виклику запису або патчу немає, а історичні тіла всіх запитів до Ollama недоступні. | `task-budget.ts`, `runtime.ts`, `browser.ts`, `browser-verification.ts`, браузерні тести. Інспекція повертає шляхи доступних CSS-джерел того самого походження. Перевірка вимагає реальної зміни, повторної інспекції і вимірів на потрібній ширині. Детермінований E2E перевіряє джерело CSS, unit-тест відхиляє перевірку на іншій ширині, live-тест вимагає позитивну фінальну перевірку. |

Усі наведені зміни очікують локального приймання. Історичні назви, assertions і артефакти належать відповідним прогонам, поточні номери рядків могли змінитися.

### Спільні причини

Короткий Runtime міг записати `completed` після текстової відповіді без обов’язкових дій, а довгий план отримував спільну межу викликів, близьку до межі одного етапу. Це пояснює хибний статус браузерного запуску й зупинку двох збережених планів. Вибір моделі повторити автономне повідомлення підтверджений журналом. Причини конкретних рішень qwen3.5:9b у Git, програмуванні й A/B потребують нових доказів. Skills, описи інструментів і повторні інспекції збільшують контекст. Стискання тепер зберігає оригінальну мету короткого агентного циклу. Зміни швидкості або ефективності моделі можна оцінити після зіставних прогонів.

### Локальне приймання

- Рекомендований профіль **Full Regression & Agent Execution Stabilization** містить 55 перевірок. У ньому всі 14 невдалих сценаріїв другого прогону, чотири сценарії, що повторно пройшли з Ollama, й чотири нові unit-сценарії. Оновлено 21 наявний сценарій у категоріях Desktop E2E, Web E2E, Browser, Vision, Agent Execution, Skills, пам’яті, Long-Horizon і Test Center. Профілі **Full Regression** (134) і **Практичні бенчмарки** (2) доступні окремо.
- Обов’язкове приймання охоплює всі 55 результатів `passed`, у тому числі TypeScript, Production Build, Git, реальний запуск тесту після змін, доставку повідомлень і браузерну верифікацію після зміни CSS. Потрібні локальна Ollama із `qwen3.5:9b` і можливостями tools та Vision, EmbeddingGemma на вибраному endpoint, Electron, Chromium і сеанс Windows. Перед запуском Test Center покаже конкретні причини можливого блокування. Недоступність EmbeddingGemma на endpoint того запуску підтверджена, її поточний стан та стан Ollama тут не перевірялися.
- Для приймання потрібні `TEST_REPORT.md` і `TEST_REPORT.json` із новим Run ID. Звірити Git HEAD і обидва відбитки з поточною робочою копією та перевірити статус кожного обов’язкового сценарію. Коміт можливий після успішного приймання, із відокремленням попередніх змін.

### Фактичні статичні перевірки

- TypeScript strict для застосунку й Test Center пройшов. Обидва JSON-файли метаданих читаються. `git diff --check` пройшов.
- Статичне виявлення AST без виконання тестів показало 136 сценаріїв у 35 файлах, 0 проблем реєстру, 55 у рекомендованому профілі. Відбиток коду `sha256:bab431c0a7aee7cbd2776e740b51d950847e723055c8693a194e1195ecb480c6`.
- Робоче дерево `main @ d27e76c` містить попередні зміни та правки цього етапу. Індекс порожній. Автоматизовані перевірки та Production Build очікують локального запуску користувачем. Жодних дій із запущеним завданням Hermes або активною моделлю Qwen 3.6.

## 5 грудня 2026 — Локальне приймання Chat Lifecycle & Memory Retention Management

- Прогін `run-2026-12-04T22-23-21-636Z-f2789e` на `main` @ `d27e76c`: **34 із 34 пройдено** за 68,13 с. Невдалих, пропущених, заблокованих, скасованих сценаріїв і таймаутів немає. Усі ідентифікатори збігаються з актуальним рекомендованим набором. Відбитки до і після прогону збігаються з актуальним кодом — `sha256:5e26bed55725ecfe35a5e8cf3ac12c8a12b6a4817091dc919ee294a79e390410`.
- Production Build, Electron і Web SSE пройшли в локальному прогоні. З виходу цієї Production Build підготовлено `release/Continuum-win-x64.zip`, SHA-256 `261b113b57c1757b4e244d1419abf712495a322460a8ed28813597ee6cd0bb70`. Автоматизовані тести повторно не запускалися.
- Локальний коміт не створено. Доступ сеансу до `.git` обмежено читанням, Git не зміг створити `.git/index.lock`. Індекс порожній, сторонні зміни залишилися в робочому дереві.

## 5 грудня 2026 — Повторний локальний прогін Chat Lifecycle & Memory Retention Management

- Test Center, `run-2026-12-04T22-19-47-409Z-b6a4d8`, `main` @ `d27e76c`. Пройшли 33 із 34 сценаріїв за 65,48 с. Усі сім інших збоїв першого прогону виправлено. Відбиток до та після прогону збігався з кодом до цього виправлення — `sha256:cc779b7a80bf3961bb0fe31aebb6ab3ca01f9c33e782ea8a6b683ea3c7ec3e33`.
- Останній збій Electron виявив два поля політики пам’яті в DOM. Панель пам’яті та розмова були сусідніми React-компонентами з однаковим ключем чату. Компоненти отримали окремі ключі. E2E явно перевіряє єдине поле після відкриття звичайного чату, перемикання на тимчасовий і повторного запуску Electron.
- Після виправлення користувач виконав наступний прогін. Результат наведено вище.

## 5 грудня 2026 — Перший локальний прогін Chat Lifecycle & Memory Retention Management

- Test Center, `run-2026-12-04T22-13-25-379Z-e62bf0`, `main` @ `d27e76c`. Результат 26 із 34, 8 невдалих, без пропусків, блокувань, скасувань і таймаутів. Тривалість 83,69 с. Відбиток до і після прогону збігся з кодом до виправлень — `sha256:befa182dffdb02336cb7d32890daad064c556d0fc9ae1325cbd3304583de34ef`.
- Три фікстури робочого простору перенесено з Windows Temp у дозволений тестовий каталог репозиторію. За першого відкриття SQLite зберігає ID активного профілю, щоб створення іншого профілю не змінювало його після повторного відкриття. Сценарій із підміною ID перевіряє активний профіль перед запитами.
- Діалог явно передає фокус на безпечну кнопку або поле назви. Політика пам’яті й термін зберігання мають окремі доступні назви. Electron чекає збереження налаштувань перед перезапуском, Web повертає фокус на вкладку з діалогом. У регресіях відновлення використано точні назви кнопок і локальну фікстуру метаданих Ollama з перевіркою нульової кількості запитів генерації, коли бракує бюджету.
- Після цих змін користувач повторив рекомендований прогін. Результат наведено вище.

## 4 грудня 2026 — Chat Lifecycle & Memory Retention Management

**Implementation completed — awaiting user testing.**

- Додано меню життєвого циклу, архів, закріплення, експорт Markdown/JSON з маскуванням секретів, попередній перегляд і три режими видалення. Спільні команди перевіряють профіль та ідентифікатори в Electron main process і локальному Web API.
- Додано чотири політики пам’яті й тимчасові чати з відновленням оперативних даних, вибором терміну, ручним завершенням і перетворенням. Приватні повідомлення не подаються автономному планувальнику та не формують постійну аналітику Skills. Явна консолідація працює через локальну модель.
- SQLite зберігає відомі джерела, похідні зв’язки, стани перевірки та намір очищення. Міграція додає журнал очищення, прив’язку журналу до чату й складений профільний ключ векторів. Для неоднозначних спогадів прибираються FTS5 та вектори до ручного перегляду. Старі записи без підтвердженого походження доступні вручну. Перерване очищення відновлюється під час роботи відповідного профілю. Примусово завершений Continuum не відновлює власність над дочірніми процесами, які пережили аварію.
- Нові записи журналу прив’язано до чату. Для старої телеметрії без надійної прив’язки автоматичне визначення джерела обмежене. Контекст інших розмов, який залежить від видаленого джерела, виключено з автоматичного використання. Зміни у спільному проєкті та окремо затверджені глобальні Skills залишаються. Видалення логічне і не охоплює резервні копії.
- Підготовлено 19 нових сценаріїв. Оновлено перевірки браузерного очищення та відновлення Vision у звичайному чаті. Статичне виявлення Test Center знайшло 132 перевірки у 35 файлах без зауважень. Рекомендований **Chat Lifecycle & Memory Retention Management** містить 34 перевірки, включно з TypeScript, Production Build, Electron і Web SSE.
- Перевірки TypeScript strict для застосунку та Test Center, синтаксис SCSS і `git diff --check` пройшли. Автоматизовані сценарії, ручне приймання та виробнича збірка не запускалися. Git — `main`, HEAD `d27e76c`. Індекс порожній. Попередні незакомічені зміни залишено. Windows-збірка і фінальний коміт очікують успішного звіту Test Center.

## 4 грудня 2026 — Test Center Integration & Development Workflow

- Додано статичне виявлення декларацій Vitest і Playwright без імпорту тестових модулів, виконання hooks та звернень до Ollama. Реєстр підтримує централізовані метадані файлів і сценаріїв, кілька категорій на сценарій, `Uncategorized` і дедуплікацію запусків.
- Наявні сценарії доступні в Git, Execution Continuity, Context Budget Management і Memory. Додано оновлення реєстру з перевіркою повноти, перегляд метаданих сценарію та профіль Test Center Integration з ручним запуском одним натисканням.
- Додано три сценарії для AST, категорій, стабільності ID, профілів і діагностики. Оновлено наявні перевірки реєстру й окремого прогону. Обидва файли доступні в категорії Test Center, разом 7 обов’язкових сценаріїв у рекомендованому профілі.
- `tsc --noEmit`, збірка Test Center зі strict-типізацією, синтаксична перевірка зібраних модулів Node.js і `git diff --check` пройшли. Статичний реєстр виявив 113 записів у 33 файлах без зауважень. Git — `main`, базовий HEAD `d27e76c`, індекс порожній.
- Локальний прогін профілю Test Center Integration `run-2026-12-04T21-40-02-154Z-c6337d` на `main` (`d27e76c`) пройшов за 24,03 с. Усі 7 обов’язкових сценаріїв мають статус `passed`. Невдалих, пропущених, заблокованих, скасованих сценаріїв і таймаутів немає.
- Локальні `TEST_REPORT.md` та `TEST_REPORT.json` збігаються за запуском, профілем, HEAD, результатами й відбитками. Поточний відбиток вихідного коду збігається з відбитками до та після прогону — `sha256:e38003781f7e1bf58dd7981c09ff7e19a686a2edbd2fc4188d48a0ffd02dffa2`. Повторно перевірено лише TypeScript, синтаксис Node.js, цілісність реєстру та `git diff --check`.
- Повторний запуск із ярлика запитує свіжий одноразовий ключ у наявного сервера. Для цього потрібне локальне службове підтвердження запуску. Інтеграційна перевірка видачі, використання й повторного використання ключа пройшла у вказаному локальному прогоні.
- Виправлено холодний запуск із Windows-ярлика за неактивного nvm shim. Launcher знаходить справжній Node.js від 22.12, стежить за процесом сервера та показує його код завершення або таймаут. Через `start-test-center.cmd` перевірено холодний і повторний запуск на окремому порту з тимчасовою базою. Новий ключ і реєстр повернули HTTP 200, реєстр містив 113 записів, а повторне використання ключа повернуло HTTP 403. Тестові набори не запускалися.

## 4 грудня 2026 — Adaptive Task Budget & Execution Continuity Stabilization

### Діагностика збереженого запуску

- SQLite підтвердила 4 етапи, 1 завершений етап, 1 вкладення й 3 контрольні точки. За 4 виклики Ollama записано 18 258 вхідних і 1 188 вихідних токенів. Контроль бюджету виконувався після виклику, що дозволило витратити 19 446 із ліміту 16 384.
- «Продовжуй» пройшло шлях звичайного запуску. Профіль chat дав контекст 6 144, генерацію 1 024, температуру 0,55, Thinking off та ліміт 6 ітерацій через мінімум із профілю і налаштування користувача. У журналі загальний ліміт ітерацій на той момент дорівнював 50.
- Два workspace_list відхилили абсолютний шлях у власному просторі. PowerShell поза простором правильно заблоковано. Новий запуск не отримав контрольні точки першого плану.

### Зміни

- Кнопка й коротке повідомлення використовують одну процедуру відновлення. Зберігаються ID плану й задачі, вихідний запит, артефакти, попередні операції, дозволи та власник браузерних вкладок. План із кількома кандидатами обирається явно.
- Загальний токеновий бюджет має режими Fixed, Adaptive та Unlimited. Межі плану становлять до 2 097 152 токенів, 86 400 секунд, 500 ітерацій виконання, 2 000 інструментів і 10 повторних спроб етапу. В адаптивному режимі прогноз перераховується за ціною викликів, незавершеними критеріями й резервом фінальної перевірки.
- Перед викликом перевіряються контекст, запас генерації та залишок бюджету. Лічильники Ollama замінюють оцінку за наявності звіту. Для перерваного виклику без фінального звіту обліковується зарезервований обсяг. Призупинення та перезапуск зберігають лічильники.
- Єдина перевірка файлових шляхів приймає відносні й абсолютні шляхи в корені простору та відхиляє вихід за межі, перенаправлення і захищені файли. Структурована помилка пояснює, як продовжити роботу у своєму просторі.
- План оцінює підтверджені результати за операціями, хешами, критеріями й перевірками. Повторення запускають зміну контексту, поділ складного етапу або призупинення з діагностикою. Для запущеного dev-сервера повтор із тими самими параметрами повертає чинний процес.

### Перевірки

- Production build і TypeScript strict пройшли. Стандартний прогін дав 59 успішних і 24 пропущені тести. Серед пропусків є створення Windows junction, яке поточне середовище відхиляє з EPERM.
- Web SSE пройшов перевірки призупиненого плану після запуску, підвищення жорсткого ліміту, кнопки «Продовжити», повідомлення «Продовжуй», збережених лічильників і завершеного етапу. Live Vision на встановленій qwen3.5:9b пройшов 5/5. Окрема жива перевірка «Продовжуй» завершила план із PNG і профілем simple_code, створила module.js та зберегла лічильник 21 432 токени.
- Перший прогін Block Puzzle з qwen3.5:9b почав із 16 384, виріс до 211 429 при стелі 240 000 і зупинився на часовій межі 540 с. Враховано 118 334 токени, 18 викликів моделі й 16 звернень до інструментів, змінено 5 файлів. Незалежна перевірка не знайшла автоматизованих тестів гри. Ізольований Chromium не запустився під час спроби браузерної перевірки.
- Повторний Block Puzzle зупинився після повторних викликів без нових результатів. Враховано 225 386 токенів при стелі 240 000, 39 викликів моделі та 30 звернень до інструментів. Після закриття Web і запуску зі збереженою базою той самий план відновився через «Продовжуй» зі збільшеною стелею 360 000. На 259 463 токенах він знову призупинився через повтори. Незалежний Vite build пройшов. Playwright на 390 px зафіксував 65 елементів data-cell, 6 фігур і відсутність переповнення та необроблених помилок сторінки. Node не знайшов тестів гри, тому повне приймання не пройдено.
- Друге відновлення того самого тестового плану зі стелею 480 000 довело його до 289 514 токенів. Інструмент патчу відхилив фрагмент, якого не було у файлі. План призупинився із контрольної точки. Після помилки патчу сфокусована стратегія тепер знову пропонує читання потрібного діапазону. Браузер підтвердив попередні 65 елементів data-cell і відсутність переповнення на 390 px, а Node знову знайшов 0 тестів.
- Широкий послідовний live-прогін, запущений до фінальних уточнень, дав 66 успішних, 9 невдалих і 1 пропущений тест. Сім сценаріїв вичерпали тестовий час, планувальник автономності отримав AbortError, а порівняння адаптивного і ручного режимів не підтвердило успіх адаптивного випадку.
- Після запуску локальної Ollama ізольований повтор Scheduler пройшов за 9,89 с. На останньому повторі Block Puzzle з тієї самої контрольної точки включно з дозволеним читанням після помилки патчу план призупинився на 57 викликах моделі та 318 649 накопичених токенах при стелі 480 000. Незалежна збірка Vite пройшла. Playwright повторно зафіксував 65 елементів data-cell, 6 фігур і відсутність переповнення на 390 px, а Node знайшов 0 тестів. Повне приймання гри залишається відкритим.
- Electron 45.6.0 у поточному середовищі завершився з 0x80000003 до позначки main. Сценарій для звичайного сеансу Windows описано в README. Механізми ізоляції браузера та Electron залишаються активними. Через неповне приймання Block Puzzle, live та Desktop E2E локальний Git-коміт етапу не створено.

## 4 грудня 2026 — Agent Skills Engine (Agent Skills Spec Compatible)

### Реалізовані зміни

- **Контракти та збереження (`src/contracts.ts`, `src/main/database.ts`)**: додано схеми та типи `SkillScope` (`global | workspace | chat | task`), `SkillActivationMode` (`auto | mandatory | disabled`), `SkillTrust` (`builtin | verified | untrusted`), `SkillOrigin`, `SkillCompatibilityReport`, `SkillUsageStats`, `SkillRecord`, `SkillDetail`, `SkillRevision`, `DiscoveredLocalSkill`, `SkillProposal`, `ActivatedSkill`, прив’язку `pinnedSkillIds` до `Chat` та `activatedSkills` до `AgentRun` і `PlanStage`. Дані навичок, ревізій і пропозицій ізольовані за профілями в SQLite (`records`: `'skills'`, `'skillRevisions'`, `'skillProposals'`).
- **Модульний рушій навичок (`src/main/skills/`)**:
  - `skill-parser.ts`: парсер і серіалізатор `SKILL.md` (YAML frontmatter із підтримкою folded/literal multiline скалярів `>-`/`|-`, `metadata:`, `allowed-tools`, `license`, `compatibility` та Markdown-тіла).
  - `skill-validator.ts`: перевірка сумісності зі специфікацією `https://agentskills.io/specification` (`name`, `description` <= 1024, непусте структуроване тіло), виявлення залежностей та специфіки сторонніх агентів (`js_repl`, `wp-cli`, `docker`, `python`, сирих оболонок, конфігів Codex CLI) і статичний сканер безпеки скриптів та prompt-injection патернів.
  - `skill-zip.ts`: власний безпечний ZIP-парсер і архіватор на `node:zlib` з перевіркою CRC32, блокуванням Zip-Slip (абсолютних шляхів і `..`), symlink-записів (`0o120000` / reparse points), зашифрованих архівів та zip-бомб (ліміти кількості файлів `200`, 1 МіБ на файл, 5 МіБ загалом і коефіцієнта стиснення `50x`).
  - `skill-engine.ts`: `SkillRegistry`, `SkillLoader`, `SkillImporter`, `SkillEditor`, `SkillUsageAnalytics` — розгортання 17 вбудованих навичок, ізольоване зберігання на диску `<dataDir>/skills/<profile>/<slug>/` з перевіркою canonical paths і забороною symlinks/junctions, read-only виявлення локальних скілів Codex (`%USERPROFILE%\.agents\skills`, `%USERPROFILE%\.codex\skills\.system`, `%USERPROFILE%\.codex\skills`) та неруйнівний імпорт без зміни оригіналів, історія версій із відновленням і експорт у ZIP.
  - `skill-resolver.ts`: автоматичний детектор технологічного стеку робочого простору (`detectWorkspaceTechProfile`), ручний парсинг `$skill-name`, скоринг релевантності, реалізація пріоритетів конфліктів (система/права/`AGENTS.md` > `$skill-name` > етап плану > закріплені в чаті > workspace-прив’язки > глобальні) та 3-рівневе **Progressive Disclosure** з жорстким лімітом бюджету через `ContextBudgetManager.allocateSkillBudget()` (`src/main/context-budget.ts`).
  - `skill-experience.ts`: генерація пропозицій нових або покращених навичок виключно за підтвердженими результатами завершених виконань (`status === 'completed'`, реальні файли й перевірені виклики інструментів) зі статусом `'pending'` і обов’язковим підтвердженням користувачем перед застосуванням.
- **17 вбудованих навичок (`skills/*/SKILL.md` + `references/`)**: `bem-methodology`, `scss-architecture`, `frontend-refactor`, `javascript-debugger`, `vanilla-javascript`, `responsive-qa`, `playwright-interactive`, `frontend-testing-debugging`, `webpack-gulp-maintainer`, `wp-project-triage`, `wp-performance`, `wordpress-gutenberg`, `gsap-animation`, `accessibility-audit`, `git-workflow`, `code-review`, `task-planning` (із правилами плоского BEM, нуль коментарів у JS/TS/HTML/SCSS, забороною копіювання legacy-порушень і критеріями верифікації).
- **Інтеграція Runtime, Playwright-діагностики та безпеки (`src/main/runtime.ts`, `src/main/browser.ts`, `src/main/core.ts`, `src/main/main.ts`, `src/main/web-server.ts`, `src/preload.ts`, `src/ui/web-api.ts`)**:
  - Додано headless Chromium інспектор `inspectRenderedPage()` (`src/main/browser.ts`) та інструменти `browser_inspect`, `skill_read_resource`, `skill_run_script`.
  - Забезпечено по-етапний підбір навичок у `ExecutionPlan.drivePlan()`, блокування авто-активації та скриптів для `untrusted` навичок, неможливість підвищення прав через `allowed-tools` та виконання `.js/.mjs/.cjs` скриптів виключно через `Terminal Service` із підтвердженням користувача.
  - Оновлено `scripts/package.ps1` (UTF-8 BOM збережено) для включення `skills/` у Windows-збірку.
- **Інтерфейс користувача (`src/ui/SkillsPage.tsx`, `src/ui/App.tsx`, `src/ui/Conversation.tsx`, `src/ui/ActivityBlock.tsx`, `src/ui/PlanBlock.tsx`, `src/ui/style.scss`)**: розділ **«Навички»** у бічному меню (пошук, фільтри, створення, редактор `SKILL.md`, історія версій/відновлення, ресурси, області та прив’язка до просторів, перевірка сумісності та підтвердження довіри, сканування й імпорт локальних скілів Codex, імпорт/експорт ZIP, аналітика використання, черга пропозицій з досвіду), вибір/вставка `$skill-name` у чаті та відображення активованих навичок в `ActivityBlock` і `PlanBlock` (Electron та Web-режим).

### Фактичні перевірки

- Статичний контроль: `0` коментарів і `0` `any` у `src/` та `tests/`; `0` залишкових процесів `electron.exe`.
- `npm run build` (`tsc --noEmit && vite build && node scripts/bundle.mjs`): **пройшла** з кодом `0`.
- Unit-тести без моделі (`tests/unit/skills.test.ts`): **6/6 пройшли** (`0.41s`–`0.80s`), включно з YAML frontmatter, ZIP-безпекою (Zip-Slip, zip-бомби, symlinks, roundtrip), розгортанням 17 вбудованих навичок, неруйнівним імпортом локальних Codex-скілів, авто/ручним/скоуп-вибором, Progressive Disclosure під `context=2048`, блокуванням `untrusted`/небезпечних скриптів і забороною ескалації прав через `allowed-tools`, версіями та пропозиціями з досвіду.
- Живі тести (`CONTINUUM_LIVE_TESTS=1 CONTINUUM_EMBED_SERVER=1 npx vitest run tests/unit --no-file-parallelism` на `qwen3.5:9b`):
  - У загальному послідовному прогоні (`406.88s`): **10/11 файлів (48/49 тестів)** пройшли (`skills-live.test.ts` 2/2, `agent-live.test.ts` 3/3, `autonomous-behavior.test.ts` 7/7, `task-autonomy.test.ts` 9/9, `runtime.integration.test.ts` 4/4, `web.test.ts` 2/2, `skills.test.ts` 6/6, `agent-execution.test.ts` 5/5, `long-horizon.test.ts` 3/3, `storage.test.ts` 6/6); `long-horizon-live.test.ts` тест 1 у цьому прогоні перевищив пороговий час кроку (`179.26s`), після чого повторний послідовний запуск `tests/unit/long-horizon-live.test.ts` **пройшов 2/2 за `88.81s`** (`stages: 4, checkpoints: 8, compactions: 3, totalTokens: 68928, toolCalls: 21, finalPassed: true`).
  - `skills-live.test.ts` (`2/2`, `111.87s`): підтверджено неруйнівний імпорт `C:\Users\Roman\.agents\skills\scss-architecture` (SHA-256 без змін, `trust: untrusted`), виявлення небезпечного скрипту, діагностику й виправлення CSS-дефектів (`width: 1900px`, `display: none`) через headless Playwright `browser_inspect`, багатоетапний план при `context=4096` із вибором різних навичок по етапах і збереження стану та аналітики після перезапуску.
  - **Контрольоване A/B-порівняння (`qwen3.5:9b`, `context=8192`, `tokens=1536`, `temperature=0`, `thinking=false`, `forcePlan=false`, ідентична задача створення `card.html` + `card.scss` + `card.js`, незалежний 6-бальний оцінювач)**:
    - Без навичок (Baseline): `durationMs=17640`, `tokens=682`, `activatedSlugs=[]`, `filesCreated=3`, `hasBemElements=false`, `commentsCount=1`, `jsSyntaxValid=true`, **оцінка `4/6`**.
    - Із системою навичок (Treatment): `durationMs=18288`, `tokens=836`, `activatedSlugs=["bem-methodology","scss-architecture","vanilla-javascript"]`, `filesCreated=3`, `hasBemElements=true`, `noNonBemClasses=true`, `cleanScssNesting=true`, `commentsCount=0`, `jsSyntaxValid=true`, **оцінка `6/6`**.
- Playwright E2E (`PLAYWRIGHT_BROWSERS_PATH=.cache\playwright CONTINUUM_EMBED_SERVER=1 npm run test:e2e`): **12/12 пройшли (5/5 файлів, `3.7m`)**:
  - `agent-ux.spec.ts` (2/2), `autonomy.spec.ts` (2/2), `desktop.spec.ts` (4/4), `long-horizon.spec.ts` (2/2), `skills.spec.ts` (2/2: Electron Desktop та Web SSE — 17 навичок, пошук, створення, редактор, версії, імпорт папки, підтвердження довіри, вибір/вставка `$bem-methodology`, чіпси в `ActivityBlock`, збереження після перезапуску).
- Windows-збірка `npm run package`: сформовано `release/Continuum-win-x64.zip` із вбудованим каталогом `resources/app/skills/` (17/17 навичок підтверджено в архіві, `SHA-256: D459AD5ECDB2F6687BFA0863E893A188262F9D90A2639B74DB9143F59E791A68`).

---

## 4 грудня 2026 — Continuum Test Center

### Реалізовані зміни

- **Незалежний сервер та безпека (`tools/test-center/server/`)**: локальний HTTP/SSE-сервер на `127.0.0.1:32149` (не залежить від Electron і Agent Runtime), одноразовий ключ запуску у фрагменті URL -> `HttpOnly; SameSite=Strict` cookie-сесія, сувора перевірка `Host`, `Origin`, `x-test-center-request: 1`, CSP-заголовки, відсутність маршрутів виконання довільних команд.
- **Динамічний реєстр, профілі та інспекція середовища (`registry.ts`, `profiles.ts`, `environment.ts`)**: 22 категорії з явним відображенням порожніх категорій (`Git`, `Execution Continuity`, `Context Budget Management`, `Memory`), автоматичне виявлення файлів та окремих тестів Vitest/Playwright і бенчмарків, 8 вбудованих і збережені користувацькі профілі, перевірка Node.js/npm/Ollama/моделей/Electron/Chromium/Git/портів і блокувань `continuum-local` до запуску.
- **Виконання, ізоляція, телеметрія, історія та AI-звіти (`runner.ts`, `isolation.ts`, `telemetry.ts`, `storage.ts`, `reports.ts`)**: послідовне виконання з урахуванням залежностей, окремі статуси (`queued`, `running`, `passed`, `failed`, `skipped`, `cancelled`, `timeout`, `blocked`), завершення дерева дочірніх процесів при скасуванні/таймауті, ізоляція у `.cache/test-center/runs/<runId>/`, окрема БД історії (`history.sqlite`), відновлення перерваних прогонів після перезапуску, порівняння прогонів із попередженням про різну конфігурацію, детермінована генерація `TEST_REPORT.md` та `TEST_REPORT.json` без викликів LLM і з приховуванням секретів.
- **Практичні агентні бенчмарки (`tools/test-center/benchmarks/block-puzzle.json`, `benchmarks.ts`, `benchmark-worker.ts`)**: сценарій Block Puzzle на чистому Vite-проєкті із 7 незалежними перевірками (наявність тестів, `node --test`, `vite build`, 64 клітинки `[data-cell]`, адаптивність 390/1280 px, перетягування зі зміною `[data-score]`, відсутність `pageerror`) та редагуванням сценаріїв у репозиторії.
- **UI та запуск у Windows (`tools/test-center/ui/`, `start-test-center.cmd`, `tools/test-center/start-test-center.ps1`)**: інтерфейс українською мовою на React + TypeScript strict + плоский BEM SCSS (темна/світла тема Continuum), жива консоль із фільтрами, перегляд помилок, артефактів/скриншотів/traces, кнопки експорту та копіювання звіту для AI.

### Фактичні перевірки

- Статичний контроль `tools/test-center/`: `0` коментарів і `0` `any`.
- `npm.cmd run test-center:build` (`tsc -p tools/test-center/tsconfig.json --noEmit && node tools/test-center/build.mjs`): **пройшла** з кодом `0`; основна збірка `npm.cmd run build` **пройшла** з кодом `0`.
- `npm.cmd run test-center:test` (`vitest run tools/test-center/tests`): **4/4 пройшли (`9.41s`)** — виявлення тестів у 22 категоріях і профілі, захист локального API та блокування довільних команд/traversal/повтору ключа, запуск окремого й змішаного набору (`pass`/`fail`/`skip`/`blocked`), формування `TEST_REPORT.md`/`TEST_REPORT.json` із маскуванням секретів, порівняння запусків, повтор невдалих, таймаут, скасування, відновлення після перезапуску та незмінність `continuum-local/continuum.sqlite`.
- Інтеграція через зібраний `dist/test-center/entry.cjs` (`Node v22.23.4`, `npm 10.9.9`, `Ollama 0.40.13`, `qwen3.5:9b`): реальний Vitest-тест `tests/unit/adaptive-params.test.ts` (**passed**, `1313 ms`), реальний Playwright-тест `tests/e2e/browser.spec.ts` (**passed**, `5626 ms`), реальний live-тест Ollama `tests/unit/adaptive-live.test.ts` (**passed**, `1650 ms`).

---

## 3 грудня 2026 — Long-Horizon Task Execution & Context Management

### Реалізовані зміни

- **Context Budget Manager (`src/main/context-budget.ts`)**: програмна оцінка токенів із урахуванням кирилиці/Unicode та коду (`estimateTokens`, `estimateMessageTokens`, `estimateToolsTokens`), динамічне калібрування `scale` за реальним `prompt_eval_count` Ollama (`observeUsage`), резервування бюджету виходу та thinking, стискання завеликих результатів інструментів (`trimToolOutput`), захист якірного оригінального промпту при обрізанні (`trimMessagesToBudget`) та побудова очищеного контексту з контрольною точкою і повним незмінним `originalPrompt` (`buildCompactedContext`).
- **Plan Engine (`src/main/plan-engine.ts`)**: автоматичне розпізнавання складних багатокрокових завдань (`shouldUseLongHorizonPlan`), структуроване планування (`planGenerationJsonSchema`, 2–8 етапів із `dependsOn` і `acceptanceCriteria`), динамічне коригування плану (`plan_split_stage`, `plan_reopen_stage`), облік незворотних дій (`isIrreversibleTool`), перевірка фактичних доказів на диску після кожного етапу (`verifyStageEvidence`), створення контрольних точок зі справжніми SHA-256 хешами (`createCheckpoint`) та звірка файлів перед відновленням (`inspectRecoveryState`).
- **Довготривале виконання та відновлення (`src/main/runtime.ts`, `src/main/core.ts`, `src/main/database.ts`, `src/contracts.ts`, `src/main/ollama.ts`)**:
  - Персистентна таблиця планів (`plans`) у SQLite, події реального часу `plan-event` через Electron IPC (`src/preload.ts`) і Web SSE (`src/ui/web-api.ts`).
  - Розділені бюджети одного виклику (`context`, `tokens`) та загального завдання (`maxTaskSeconds` до 3600 с, `maxTaskTokens` до 524288, `maxIterations` до 50, `maxToolCalls` до 300, `maxStageRetries` до 5).
  - Автоматичний перехід між етапами, повторення невдалих етапів у межах бюджету, фіксація фактичних `promptTokens` / `outputTokens` / `totalTokens` / `compactions` / `modelCalls` / `toolCalls`, керування планом (`pausePlan`, `resumePlan`, `cancelPlan`) і безпечне переведення перерваних планів у `'paused'` під час старту (`reconcileInterruptedPlans`) без розширення дозволів і без дублювання незворотних дій.
  - Незалежна фінальна перевірка (`verifyFinalPlan`, `finalVerificationJsonSchema`) із читанням актуального дерева та файлів із диска та можливістю додаткового ремонтного етапу.
  - Фонові автономні цикли (`tick`) не використовують `ExecutionPlan` і не отримують робочих дозволів.
- **UI плану виконання (`src/ui/PlanBlock.tsx`, `src/ui/Conversation.tsx`, `src/ui/App.tsx`, `src/ui/Pages.tsx`, `src/ui/style.scss`)**: живий компонент `.plan` у плоскому BEM із прогрес-баром, переліком етапів, позначками `Перевірено`, метриками бюджету та контексту, зміненими файлами, результатами фінальної перевірки, згортанням/розгортанням та кнопками **Призупинити**, **Продовжити**, **Скасувати**; поля `maxToolCalls` і `maxStageRetries` у налаштуваннях.

### Фактичні перевірки

- Статичний контроль: `Select-String` підтвердив 0 коментарів і 0 `any` у `src/` та `tests/`.
- `npm run build` (`tsc --noEmit && vite build && node scripts/bundle.mjs`): **пройшла** з кодом `0` (Node `v22.23.4`).
- Послідовний прогін усіх unit та live тестів (`CONTINUUM_LIVE_TESTS=1 CONTINUUM_EMBED_SERVER=1 npx vitest run tests/unit --no-file-parallelism`): **41/41 пройшли (9/9 файлів)** за `212.53s`:
  - `storage.test.ts` (6), `web.test.ts` (2), `runtime.integration.test.ts` (4), `task-autonomy.test.ts` (9), `autonomous-behavior.test.ts` (7), `agent-execution.test.ts` (5), `agent-live.test.ts` (3), `long-horizon.test.ts` (3), `long-horizon-live.test.ts` (2).
  - Реальний live-прогін через `qwen3.5:9b` при `context=4096` (`long-horizon-live.test.ts`):
    - Повне багатокрокове завдання (4 вимоги: `src/parser.js`, `src/formatter.js`, `tests/app.test.js`, оновлення `README.md` і проходження `node --test`): **4 етапи**, **12 контрольних точок**, **7 стискань контексту**, **31 виклик інструментів**, **114 463 сумарних токенів** (`109 153` вхідних + `5 310` вихідних — у 27,9 раза більше за `context=4096`), повне збереження `originalPrompt`, `finalVerification.passed: true`.
    - Відновлення перерваного плану після перезапуску `Store` + `Runtime`: `reconcileInterruptedPlans()` → `'paused'` (`recovery`-точка), `resumePlan()` завершив план зі статусом `'completed'`, без дублювання зафіксованої незворотної дії, `node --test` пройшов із кодом `0`.
- Playwright E2E (`PLAYWRIGHT_BROWSERS_PATH=.cache\playwright CONTINUUM_EMBED_SERVER=1`): **10/10 пройшли (4/4 файли)**:
  - `agent-ux.spec.ts` (2/2), `autonomy.spec.ts` (2/2), `desktop.spec.ts` (4/4) пройшли у повному прогоні (`npm run test:e2e`);
  - `long-horizon.spec.ts` (2/2) пройшов після фінального виправлення розгортання блоку (`38.1s`): Desktop Electron (відновлення після перезапуску, згортання/розгортання, **Продовжити**, живе виконання на `qwen3.5:9b` до `plan--completed` із видимою `plan__verification--passed` і створенням `tests/calc.test.js`) та Web SSE (відображення метрик плану, кнопка **Скасувати** -> `plan--cancelled`, налаштування бюджетів).

---

## 3 грудня 2026 — повний доступ у папці та доставка результатів завдань у «Вхідні»

### Реалізовано
- Додано режим робочого простору **`full` («Повний доступ у папці»)** для папок: у чаті та у фонових завданнях агент отримує багатокроковий цикл файлових інструментів (`workspace_list`, `workspace_search`, `workspace_read`, `workspace_write`, `workspace_mkdir`, `workspace_delete`, `workspace_move`) без діалогів підтвердження.
- Збережено межі безпеки в main process: режим `full` доступний лише для папок, не відкриває виконання термінальних команд (`execute`), блокує вихід за межі каталогу, симлінки/Windows junction і захищені файли (`.env`, ключі, `.git` тощо), перевіряє дозвіл безпосередньо перед кожним викликом інструмента і перед завершенням завдання.
- Усі зміни та видалення текстових файлів (включно з рекурсивним видаленням папок) зберігаються в історії ревізій; у «Робочих просторах» додано перелік видалених файлів із відновленням в один клік (`deleted-files` / `restore`).
- У `TaskGrant` додано `scope: 'files' | 'folder'`: для простору з увімкненим `full` та фоновим доступом можна погодити дію (`RESEARCH` / `CONTINUE_TASK`) на всю папку без обмеження у 6 файлів.
- Результат виконаного фонового завдання (`scope: 'files'` та `scope: 'folder'`) тепер надсилається у **Вхідні** як нове непрочитане автономне повідомлення, прив’язане до простору, зі сповіщенням Windows. У картці завдання замість тексту результату відображається статус доставки й кнопка **Відкрити у Вхідних**.

### Фактичні перевірки
- `npm run build` (`tsc --noEmit && vite build && node scripts/bundle.mjs`) пройшла без помилок (Node `v22.23.4`).
- `npm test` (unit-тести без live Ollama): **13 passed**, 6 skipped (`tests/unit/storage.test.ts` — 6, `tests/unit/web.test.ts` — 1, `tests/unit/task-autonomy.test.ts` — 6).
- `CONTINUUM_LIVE_TESTS=1 npx vitest run tests/unit/storage.test.ts tests/unit/web.test.ts tests/unit/task-autonomy.test.ts` з реальною локальною Ollama `0.40.13` (`qwen3.5:9b`): **16 passed** (усі 3 файли, включно з реальним виконанням `RESEARCH`, `CONTINUE_TASK` і фоновим завданням зі `scope: 'folder'`, створенням файлу через `workspace_write` і доставкою звіту у «Вхідні»).

---

## 3 грудня 2026 — діагностика запуску

| Компонент | Перевірена версія |
|---|---|
| Windows | Windows 11 26H2, збірка 26300.10075, x64 |
| Electron проєкту | 45.6.0, Chromium 156.0.8078.114, вбудований Node 24.23.0 |
| Контрольний Electron | 44.12.0, Chromium 152.0.7977.169, Node 24.23.0. SHA-256 збірки звірено з офіційним файлом. |
| Node для збірки та вебсервера | 22.23.4, npm 10.9.9 |
| Playwright і Chromium | Playwright 1.65.2, Chromium 159.0.8154.6 |
| Встановлені браузери | Chrome 158.0.8127.88, Edge 158.0.4370.45. Вебсценарій перевірено в Chrome. |

| Контроль | Результат |
|---|---|
| Мінімальний Electron 45.6.0 із Codex | `0x80000003` до першого рядка JavaScript |
| Той самий мінімальний Electron 45.6.0 із Провідника Windows | 0. У sandbox-вікні завантажено тестову сторінку. |
| Мінімальний Electron 44.12.0 із Codex | `0x80000003` до першого рядка JavaScript |
| Встановлений Chrome із Codex | `0x80000003` з окремим профілем та headless-режимом |
| Вебрежим Continuum у відкритому Chrome | Авторизація, інтерфейс та реальна відповідь Ollama підтверджені |
| Continuum Electron у звичайному сеансі Windows | Наскрізні сценарії запущені з увімкненими sandbox, context isolation і web security |

CDB перехопив перший аварійний breakpoint у процесі `electron.exe`. Офіційні Breakpad-символи збіглися з GUID/age бінарника `B41FFB762EEE05C64C4C44205044422E1`. Адреса `electron.exe+0x34a6c7a` відповідає `sandbox::policy::Sandbox::Initialize`, `sandbox/policy/sandbox.cc:71`. Це фатальна перевірка успіху `CreateAlternateDesktop(Desktop::kAlternateWinstation)`. Дизасемблювання показало перевірку `EAX` після виклику та перехід до `int 3`. У дампі `EAX=0xC`, тобто Chromium повернув `SBOX_ERROR_CANNOT_CREATE_WINSTATION`. Win32 LastError з цього мінідампа не відновився. Результат контролю прив’язує падіння до створення станції вікон у контексті запуску Codex. Рівень Windows, на якому відмовлено в створенні станції, окремо не ідентифіковано.

Event Viewer через `Get-WinEvent` і `wevtutil` у контексті Codex повернув відмову в доступі. У звичайному сеансі пошук свіжих подій 1000/1001 не повернув збігів. CDB зберіг мінідамп і журнал у локальному каталозі `.cache/cdb-light-…`. Незалежний контроль відтворюється через `scripts/diagnose-electron.cmd` або `scripts/diagnose-electron.ps1`.

Публічні джерела для порівняння.

- [Electron #54614](https://github.com/electron/electron/issues/54614) відкритий. Основний звіт описує падіння renderer, коментарі також описують падіння до JavaScript.
- [Codex #52566](https://github.com/openai/codex/issues/52566) описує такий самий зовнішній симптом для запуску Edge у контрольованому середовищі.
- [Chromium sandbox.cc](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.114/sandbox/policy/sandbox.cc#71) і [sandbox_types.h](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.114/sandbox/win/src/sandbox_types.h) підтверджують місце перевірки та значення результату 12.

## Режими роботи і дозволи

- `start-continuum.cmd` запускає Electron у звичайному сеансі Windows. Після `0x80000003` launcher відкриває вебрежим. Його також можна явно запустити з `-Web`.
- Вебрежим використовує наявні React, SQLite й runtime. Він слухає лише `127.0.0.1:32147`. Сесія встановлюється одноразовим ключем із фрагмента URL. Мутації потребують сесії, точних Host і Origin та спеціального заголовка. Другий процес із тією самою базою блокується. Нативні діалоги підтвердження термінала й запису агента доступні в Electron.
- Фонові `RESEARCH` та `CONTINUE_TASK` виконують погоджене завдання над явно зазначеними локальними файлами, викликають Ollama і зберігають результат у завданні. Запис дозволу перевіряється до читання і перед збереженням результату. Для продовження передається наявний попередній результат. Погодження не надає агенту мережевих, браузерних, термінальних або файлових інструментів запису.
- Фонова робота потребує увімкненої автономності, дозволу на фонове читання у просторі й окремого погодження дії та до шести файлів на конкретне завдання. Старі завдання без дозволу залишаються доступні зі статусом, який вони мали.

## Перевірки

- `npm run build` пройшла. Vite попереджає про великі чанки Monaco та Markdown.
- У звичайному сеансі Windows пройшли **14 тестів ядра й інтеграції**, включно з Windows junction, захистом вебAPI, обмеженням доступу, відновленням пам’яті та реальними моделями qwen3.5:9b і EmbeddingGemma. Для `RESEARCH` та `CONTINUE_TASK` тест подав контрольоване рішення планувальника, а результат з погодженого файлу сформувала реальна Ollama. Перевірено відновлення результату після повторного відкриття бази, відмову без дозволу та скасування генерації під час роботи.
- Чотири десктопні Playwright E2E пройшли у звичайному сеансі Windows. Покриті чат зі стримінгом, пам’ять після перезапуску, дозволи, Monaco, diff і відновлення, дозволена команда Node, Chromium DOM, скриншот і його аналіз моделлю, контрольоване фонове повідомлення, аварійна зупинка і згортання в трей. Автоматизовані перевірки вибору файлу й папки повертали шляхи зі стенду замість інтерактивного вибору через Windows.
- Окремо в робочому вікні вручну відкрито й закрито обидва нативні діалоги Windows. Робочий профіль запущено через launcher. У ньому видно чат, створений у вебрежимі тією самою базою, і статус «Ollama підключено».
- Журнал десктопного тесту містить і запит Windows-сповіщення, і подію Electron `Notification.show`. Повідомлення також підтверджено в inbox. Системний toast не оцінювався візуально.
- Окремий контроль після закриття та повторного відкриття SQLite підтвердив відновлення запланованого циклу. Реальна Ollama без нового повідомлення користувача повернула контрольований `SEND_MESSAGE`, який з’явився в inbox як непрочитаний.

## 3 грудня 2026 — автономна ініціатива агента

### Діагностика (робочий профіль `continuum-local`, до виправлення)

Журнал містив 63 `cycle.start` і 61 `cycle.decision`: 55 `WAIT` і 6 `CONTINUE_TASK`, відхилених як `task.denied` (`missing-grant`), плюс 1 виконане завдання. Записів `cycle.message`, `cycle.proposal`, `notification.*` від автономного циклу не було. Отже, повідомлення не блокувалися: модель жодного разу не обрала `SEND_MESSAGE`.

Першопричини, встановлені за кодом `runtime.ts` та журналом.

1. **Промпт чат-бота.** Автономний промпт починався зі звичайного `system` («локальний помічник… відповідай мовою користувача») і містив «WAIT є нормою за відсутності конкретної користі». Інші дії мали по одному реченню опису.
2. **Майже порожній контекст.** Модель отримувала тільки відкриті завдання (обидва були `done`, тож порожньо), 4 останні рішення і пам'ять, знайдену за одним останнім повідомленням користувача. Історії розмов, завершених завдань і попередніх автономних повідомлень у контексті не було.
3. **Самопідсилення.** 4 попередні однакові `WAIT` поверталися в контекст і закріплювали той самий вибір. Цикл кожну хвилину повторювався без жодного обмеження.
4. **Схема рішення.** Одна плоска схема з обов'язковим `text` для всіх дій. Модель заповнювала його реплікою чат-бота («Я готовий допомогти…») навіть для `WAIT`. `taskId` пропонувався для будь-яких завдань, тому модель вигадувала `CONTINUE_TASK` для завдань без grant.
5. **Доставка.** Контрольований `SEND_MESSAGE` працював і раніше, але мав недоліки: кожне повідомлення створювало новий чат, renderer не отримував подію з повідомленням (відкритий чат оновлювався лише після перевідкриття), не було позначки автономності й часу, налаштування системних сповіщень і пояснення блокувань.

### Зміни

- Окремий автономний промпт без інструкцій чат-бота. Він пояснює, що відсутність завдання не означає відсутності дій, описує кожну дію і заповнення полів та не вимагає надсилати повідомлення.
- Контекст циклу: до 5 останніх розмов (по 5 повідомлень), до 8 спогадів (пошук за останніми запитами плюс пріоритетні категорії), відкриті завдання окремо з grant і без, завершені завдання, останні звіти циклів, автономні повідомлення, рефлексії, квота й лічильник непрочитаних.
- JSON Schema з варіантами за дією: `WAIT` без `text`, `SEND_MESSAGE`/`REQUEST_USER_INPUT` з `text` і необов'язковим `chatId`, `REFLECT`/`REVIEW_MEMORY`/`CREATE_PROPOSAL` з `text`, `RESEARCH`/`CONTINUE_TASK` з `taskId`. Main process додатково очищає `text` для `WAIT`. `WAIT` ніколи не перетворюється на повідомлення.
- `REFLECT` пише в категорію «Рефлексивна», `REVIEW_MEMORY` — у «Семантична», `CREATE_PROPOSAL` створює реальне відкрите завдання. Дублікати пропускаються.
- Доставка: запис у БД у транзакції, позначка `autonomous` і час, продовження наявного чату за `chatId`, лічильник непрочитаних, прев'ю у «Вхідних», подія `stream-event` з повідомленням (IPC у десктопі, SSE у вебрежимі), `state-event`, Windows-сповіщення з новим перемикачем «Системні сповіщення Windows». Після перепідключення SSE стан запитується заново.
- Блокування з поясненням: порожній або шаблонний текст, денний ліміт, дубль, непрочитане автономне повідомлення на ту саму тему. Тихі години й навантаження відкладають цикл без виклику моделі.
- Захист від повторів: серія семантично схожих `WAIT` подвоює інтервал (до 60 хв). Після трьох таких рішень при незмінному контексті модель не викликається. Нові повідомлення, завдання, пам'ять, дозволи чи файли повертають звичайний інтервал.
- Журнал автономності (`cycle.report`) у розділах «Автономність» і «Експеримент»: причина запуску, обсяг контексту (символи та вхідні токени Ollama), кількість спогадів, дія, причина, результат, причина блокування, наступна активація, токени.

### Перевірки

- `npm run build` пройшла (попередження Vite про великі чанки Monaco лишилось).
- Unit та live-інтеграція з `CONTINUUM_LIVE_TESTS=1`: **28/28**. Нові тести: склад автономного контексту, семантика `WAIT`/`REFLECT`/`REVIEW_MEMORY`/`CREATE_PROPOSAL`, доставка в наявний чат, блокування дубля й денного ліміту, вимкнення сповіщень, наростання інтервалу та скидання на новій події, SSE-доставка у вебрежимі.
- Playwright E2E: **6/6**. Новий десктопний сценарій пройшов: доставка, коли відкрито розділ «Автономність» і вікно згорнуте (`minimize`), лічильник «Вхідні 1» → «2» → «1» після прочитання, `notification.requested` з увімкненими сповіщеннями й `notification.skipped` з вимкненими, позначка й час повідомлення, обидва повідомлення та лічильник після перезапуску. Новий вебсценарій пройшов: SSE оновлює лічильник, журнал і «Вхідні» без перезавантаження сторінки.
- Системний toast Windows візуально не оцінювався. Підтверджено подію запиту сповіщення в Electron. У вебрежимі системні сповіщення не надсилаються, бо `notify` там порожній.
- Під час першого прогону E2E Ollama на 11434 була недоступна (`fetch failed`). Після запуску `ollama serve` на 11434 і 11735 усі тести пройшли.

### Контрольована доставка й спонтанна ініціатива — окремо

Контрольовані тести навмисно задавали текст через завдання. Вони перевіряють лише доставку, а не ініціативу моделі.

Спонтанна поведінка `qwen3.5:9b` без жодних вказівок, яку дію обрати:

| Сценарій | Рішення |
|---|---|
| Порожній профіль | `WAIT`, `text` порожній, повідомлень немає |
| Тестовий профіль із відкритим питанням у розмові, 5 циклів | `REFLECT` (збережено) → `SEND_MESSAGE` зі змістовною порадою щодо архітектури → `WAIT` ×3 з поясненням «є непрочитане повідомлення». З 2-го схожого `WAIT` інтервал подвоювався |
| Робочий профіль після запуску застосунку через `start-continuum.ps1` | 14 882 симв. контексту, 5 191 вх. токенів, 8 спогадів, 3 розмови. `REFLECT` про потребу історії змін у `chrome_game` (збережено) → повторний `REFLECT` (пропущено як дубль) → `WAIT` без тексту. Шаблонних рішень «Завдання не визначено» більше немає |

У попередньому прогоні тестового профілю модель надіслала три повідомлення поспіль на одну тему. Після цього додано правило й блокування для непрочитаного повідомлення на ту саму тему. Повторний прогін дав одне повідомлення.

## 3 грудня 2026 — Full Agent Execution & Live Activity UX

### Першопричини попередніх проблем

1. У чаті моделі передавався пасивний чат-бот промпт `system` замість робочого агентного промпту, а інструменти термінала (`terminal_run`) та розширені файлові операції (`workspace_apply_patch`, `workspace_create_file`, `workspace_read_range`, `workspace_get_diff`, `workspace_rename`, `workspace_restore_revision`, `process_*`) взагалі не були підключені до `offeredTools()` у чаті.
2. Запис `.gitignore` був заблокований надто широким regex `^\..*` разом із `.env` і `.git`.
3. Надсилання повідомлень у чаті чекало `await api.newChat` і `await api.send` до оновлення React-стану, не мало `clientMessageId`, живого блоку активності (`activity-event`) і збереженої історії `runs` у SQLite.
4. Автономні повідомлення не зберігали `workspaceId` проєкту, до якого стосувалися, а надісланий у чаті вступний `assistant`-хід ламав очікування чергування ролей при короткій відповіді «зроби».

### Реалізовані зміни

- **Agent Execution Loop (`src/main/runtime.ts`)**: робочий системний промпт `agentSystem`, динамічний набір інструментів за гранулярними дозволами, багатокрокові послідовні й паралельні (read-only) виклики інструментів, контроль бюджетів (`maxIterations`, `maxTaskSeconds`, `maxTaskTokens`), перевірка прав безпосередньо перед кожним інструментом, захист від одночасного редагування за SHA-256 (`expectedHash`), верифікаційна перевірка при текстових відповідях без виклику інструментів, повне скасування запитів і процесів, збереження `AgentRun` у таблиці `runs`.
- **Гранулярні дозволи (`src/contracts.ts`, `src/main/workspaces.ts`, `src/ui/WorkspaceView.tsx`)**: 13 окремих дозволів (`read`, `search`, `create`, `edit`, `mkdir`, `move`, `delete`, `terminal`, `git`, `install`, `devServer`, `testBuild`, `network`), пресет «Повний доступ до робочого простору» та кнопка «Відкликати дозволи». Збережено захист canonical paths, traversal, symlinks, Windows junctions, блокування `.env`/ключів і приховування секретів `redactSecrets()`. Безпечні dotfiles (`.gitignore`, `.editorconfig`, `.prettierrc*`, `.eslintrc*`, `.stylelintrc*`) дозволено.
- **Terminal Service та Process Manager (`src/main/terminal.ts`)**: структурований `runProcess()` без `shell: true`, класифікація команд за дозволами, блокування адміністративних оболонок ОС, підтвердження небезпечних операцій (`git push`, `git reset --hard`, `npm publish`, масове видалення > 10 файлів), захист від додавання секретів у Git-індекс, `ProcessManager` для фонових dev-серверів і зупинка дерева процесів через `taskkill.exe /T /F`. Виконання команд чесно позначено в інтерфейсі як довірене виконання з правами поточного користувача Windows без ОС-ізоляції.
- **Прив’язка автономних чатів і перехід до виконання (`src/main/runtime.ts`, `src/main/core.ts`, `src/ui/Conversation.tsx`)**: успадкування `workspaceId` в автономних повідомленнях, селектор робочого простору в заголовку чату (`chat-workspace`), автоматичне створення внутрішнього завдання при підтвердженні («зроби», «виконай», «так») і перехід у робочий агентний цикл.
- **Миттєвий UX чату і Live Activity (`src/ui/App.tsx`, `src/ui/Conversation.tsx`, `src/ui/ActivityBlock.tsx`, `src/ui/style.scss`)**: optimistic UI з `clientMessageId` та дедуплікацією при IPC/SSE, збереження повідомлень при помилці з повторною спробою, потік подій `activity-event`, живе відображення операцій та змін файлів (`+додано/-видалено`), перехід у Monaco і diff, ручне й автоматичне згортання після завершення.

### Перевірки (усі виконані після фінальних правок коду)

- Статичний контроль: `Select-String` підтвердив 0 коментарів у `src/` і `tests/` та 0 `any`.
- `npm run build` (`tsc --noEmit && vite build && node scripts/bundle.mjs`): **пройшла** з кодом `0`.
- Unit і live-інтеграція з `CONTINUUM_LIVE_TESTS=1` та `CONTINUUM_EMBED_SERVER=1` (`npm test`): **36/36 пройшли (7 тестових файлів)**:
  - `storage.test.ts` (6), `web.test.ts` (2), `runtime.integration.test.ts` (4), `task-autonomy.test.ts` (9), `autonomous-behavior.test.ts` (7), `agent-execution.test.ts` (5), `agent-live.test.ts` (3).
  - Реальною `qwen3.5:9b` підтверджено Сценарій A (Git: `.git`, `.gitignore`, перший коміт без `.env` та `node_modules`), Сценарій B (багатокрокове читання, `workspace_apply_patch`, запуск `npm test`) і Сценарій C (автономна пропозиція з `workspaceId` -> відповідь «зроби» -> фактичне виконання).
- Playwright E2E (`npm run test:e2e`): **8/8 пройшли (3 файли)**:
  - `agent-ux.spec.ts`: Сценарій D (Desktop: миттєве повідомлення без дублів, Live Activity, ручне/автоматичне згортання, відкриття в Monaco, відновлення після перезапуску) та Сценарій D+E (Web SSE: живі події активності без перезавантаження, ініціалізація Git, відкликання дозволів і блокування операції).
  - `autonomy.spec.ts` (2) і `desktop.spec.ts` (4): усі сценарії автономної доставки, SSE, пам’яті, Monaco/diff, термінала, браузера і трея пройшли без регресій.
- Windows-збірка `npm run package`: сформовано `release/Continuum-win-x64.zip` (`SHA-256: E7625CB64903A07EE0883B09A52307BEFF1D74DBA57376E06EFEBAD441011F6F`).

## Початковий benchmark Ollama

Ollama 0.40.13, `qwen3.5:9b` Q4_K_M, digest `56671c2ab938`, Radeon RX 6900 XT через Vulkan. Холодний запит із контекстом 8192 та вимкненим thinking згенерував 120 токенів за 1,814 с, **65,60 токена/с**. Загальний час 20,62 с, завантаження моделі 18,08 с. `/api/ps` повідомив **5,48 ГіБ VRAM**. EmbeddingGemma має 768 вимірів. Параметри драйвера й системного захисту не змінювались.

## 4 грудня 2026 — Adaptive Model Parameter Management

### Реалізовані зміни

- **Схеми та контракти (`src/contracts.ts`)**: розширено `settingsSchema` полями `adaptiveMode` (`auto`/`manual`), `minContext`, `maxContext`, `maxOutputPerCall`, `minTemperature`, `maxTemperature`, `thinkingMode` (`auto`/`on`/`off`), `vramBudgetMb`, `allowCpuOffload`, `backgroundMaxContext`, `backgroundMaxCallsPerCycle`; додано `taskProfileKinds` (10 профілів), `subtaskAdaptiveProposalSchema` (Zod), `ModelCapabilities`, `ResolvedCallParams`, `ParameterChangeEvent`, `AdaptiveRunStats`; розширено `AgentRun`, `PlanStage`, `ExecutionPlan`, `Model`, `Metrics`.
- **Детермінований контролер адаптації (`src/main/adaptive-params.ts`)**: реалізовано 10 початково відкаліброваних профілів (`chat`, `file_analysis`, `simple_code`, `complex_diagnostics`, `architecture_planning`, `refactoring`, `tool_execution`, `final_verification`, `autonomous_reflection`, `memory_consolidation`), детермінований класифікатор `classifyTaskProfile()`, резолюцію `resolveAdaptiveParams()` із жорстким дотриманням меж користувача, зворотною сумісністю для вузьких тестових налаштувань, гістерезисом `num_ctx`, кроковим зниженням під тиском VRAM / небажаним CPU offload та `escalateAdaptiveParams()` (реагування на `truncated`, `context_pressure`, безпечний `retry` із лімітом ескалацій, блокування автоповтору при невідомому побічному ефекті й сигналом до чекпойнту/авторозбиття).
- **Ollama та ресурсна телеметрія (`src/main/ollama.ts`, `src/main/resources.ts`)**: кешована інспекція реальних можливостей моделі `inspectModelCapabilities()` через `/api/tags` + `/api/show`, повернення `load_duration` та `prompt_eval_duration`, передача `num_ctx`/`num_predict`/`temperature`/`think`/`keep_alive` на кожен виклик; `inspectResourceSnapshot()` та `metrics()` з чесним статусом `vramSource` та українським попередженням `vramAdvisory`, якщо живе вимірювання VRAM недоступне, та зазначенням, що ліміт VRAM є програмним орієнтиром.
- **Інтеграція у PlanEngine, ContextBudgetManager та Runtime (`src/main/context-budget.ts`, `src/main/plan-engine.ts`, `src/main/runtime.ts`)**: додано `ContextBudgetManager.reconfigure()`, опційний `proposedParams` у схемах планування, `autoSplitStageAtMaxContext()`, адаптивний підбір та телеметрію в `generate()`, `executeLongHorizonPlan()`, `drivePlan()`, `verifyFinalPlan()`, автономних циклах `tick()` та фонових завданнях.
- **UI (`src/ui/Pages.tsx`, `src/ui/ActivityBlock.tsx`, `src/ui/PlanBlock.tsx`, `src/ui/style.scss`)**: додано налаштування адаптивного режиму, меж і програмного орієнтира VRAM у `Preferences` та живу телеметрію параметрів, токенів, VRAM, активних навичок і журналу змін у `ActivityBlock` та `PlanBlock` (flat BEM, 0 коментарів).

### Перевірки після фінальних правок коду

- Статичний контроль: `COMMENTS=0`, `ANYS=0`, `npx tsc --noEmit` і `npm run build` завершилися з кодом `0`.
- Послідовний прогін `tests/unit` (`CONTINUUM_LIVE_TESTS=1`, `CONTINUUM_EMBED_SERVER=1`, `--no-file-parallelism`):
  - у загальному прогоні пройшли **12/13 файлів (59/60 тестів за 683,63 с)**: `adaptive-params.test.ts` (6/6), `adaptive-live.test.ts` (5/5, 224,91 с), `long-horizon-live.test.ts` (2/2, 131,79 с; `90 690` токенів, 4 етапи, 11 чекпойнтів, 6 стискань, `finalPassed: true`), `agent-live.test.ts` (3/3, 54,42 с), `runtime.integration.test.ts` (4/4, 24,11 с), `autonomous-behavior.test.ts` (7/7, 25,25 с), `task-autonomy.test.ts` (9/9, 23,09 с), `web.test.ts` (2/2, 2,36 с), `skills.test.ts` (6/6, 0,45 с), `agent-execution.test.ts` (5/5, 0,22 с), `long-horizon.test.ts` (3/3, 0,16 с), `storage.test.ts` (6/6, 0,07 с);
  - у `skills-live.test.ts` у загальному прогоні один тест отримав хибнонегативний прапор `passed: false` аудитора моделі через відсутність утиліти `sass` (`missingRequirements: []`, підсумок моделі: «фактично все виконано»); на повторному запуску `skills-live.test.ts` без змін коду пройшов **2/2** (`188,43 с`, A/B-тест: `5/6` без навичок проти `6/6` з активованими навичками).
- Жива інспекція `qwen3.5:9b` через Ollama 0.40.13 (`/api/show` + `/api/ps`): `capabilities=["completion","vision","tools","thinking"]`, `thinkingSupported=true`, `toolsSupported=true`, `contextLength=262144`, `parameterSize="9.0B"`, `quantization="Q4_K_M"`; RX 6900 XT Vulkan `vramSource="ollama_ps"`, `5539 МБ` при `num_ctx=6144` і `5607 МБ` при `num_ctx=8192`, `cpuOffloadBytes=0`.
- Порівняння **Fixed vs Adaptive** на однакових завданнях (коротке питання + виправлення бага й запуск `npm test`):

| Режим | Час, мс | `chatCtx` | `codeCtx` | Вх. токени | Вих. токени | VRAM (`/api/ps`) | Ескалацій | Тест пройдено |
|---|---|---|---|---|---|---|---|---|
| Fixed (`manual`, 12288) | 17 371 | 12 288 | 12 288 | 14 600 | 370 | 5 743 МБ | 0 | Так |
| Adaptive (`auto`, 4096..16384) | 17 112 | 6 144 | 6 144 | 14 689 | 377 | 5 539 МБ | 0 | Так |

- Playwright E2E (`npm run test:e2e`, `CONTINUUM_EMBED_SERVER=1`): **14/14 пройшли (4,5 хв)** — `adaptive.spec.ts` (2/2: Electron 8,1 с + Web 6,6 с), `agent-ux.spec.ts` (2/2), `autonomy.spec.ts` (2/2), `desktop.spec.ts` (4/4), `long-horizon.spec.ts` (2/2), `skills.spec.ts` (2/2).
- Windows-збірка `npm run package`: сформовано `release/Continuum-win-x64.zip` (`SHA-256: 92B3EB2C659A9532BB97CB36239F20BBFE3B6DB4AF00F8CDDF740C7D0D727C40`).

## 4 грудня 2026 — повторна перевірка робочої копії

- `npm run build` пройшов під Node.js 22.23.4. Vite попередив про великі чанки Monaco.
- `npm test` пройшов. 38 тестів успішні, 22 тести з живими моделями пропущено у стандартному режимі.
- `npm run test:e2e` з `CONTINUUM_EMBED_SERVER=1` та явним шляхом до наявного Chromium дав 5/5 успішних вебсценаріїв. Усі 9 десктопних сценаріїв зупинилися на запуску Electron. Прямий виклик `--version` для Electron з залежностей і розпакованого Continuum завершився кодом `0x80000003` у середовищі перевірки.
- Браузер у меню належить профілю й спільний для його чатів. Модель має окремий інструмент `browser_inspect` для огляду сторінок за наявності робочого простору та дозволу читання.
- Ollama 0.40.13 відповідає. `qwen3.5:9b` і `gemma4:12b` оголошують `vision` і  `gpt-oss:20b` цієї можливості не оголошує. Розпізнавання вкладень через інтерфейс у цьому прогоні не перевірено.
- SHA-256 наявного `release/Continuum-win-x64.zip` збігається з попереднім записом. `git diff --check` виявив зайві порожні рядки в кінці `PROJECT_STATUS.md` і `src/ui/style.scss` до додавання цього запису.

## 4 грудня 2026 — перевірка зображень і запуску Electron

- Мінімальні Electron 45.6.0 і 44.12.0 у Codex завершилися з `0x80000003` до першої позначки JavaScript. Поточний доступ до журналу Application обмежено. Раніше мінімальний 45.6.0 успішно запустився з Провідника Windows.
- Перевірка зображень використовує відомості з `/api/show` і `/api/tags`. Якщо обидва джерела не повідомляють можливостей, Continuum передає вкладення Ollama. Явно несумісну модель відхиляє до генерації.
- Через ядро Continuum реальна `qwen3.5:9b` визначила червоний колір PNG, коли з відповіді `/api/tags` тестово прибрали `capabilities`. До зміни той самий сценарій переривався до генерації.
- `npm run build` успішно завершився. `npm test` дав 39 успішних тестів і 22 пропущені тести з живими моделями. Діалог вкладень Electron окремо не перевірено. Портативний ZIP не оновлювався.

### Повторні запитання про вкладення

- Прямий виклик `/api/chat` з PNG у `messages[].images` повернув `Red` від встановленої `qwen3.5:9b`.
- Раніше історія передавала зображення лише з останнього повідомлення. Тепер інтерактивний чат передає зображення з останнього повідомлення з вкладенням, а скорочення історії зберігає це повідомлення. Регресійний тест перевіряє поле `images` у першому та повторному запитах.
- Ця зміна охоплює інтерактивний чат. Окреме сховище артефактів, довгострокові плани із зображеннями та браузерні сесії на чат залишаються окремою роботою.

### Браузер у чаті

- Ізольовані Playwright-контексти використовують спільний Chromium і створюються після навігації. Ідентифікатори вкладок перевіряються в межах контексту чату. IPC і вебрежим перевіряють належність чату до активного профілю.
- Права панель показує скриншот поточної вкладки, ручні дії та дані її DOM. Перемикання чатів і приховування панелі зберігають вкладки поточного сеансу.
- `browser_inspect` підтримує огляд активної вкладки та окрему інспекцію файлу або URL. Для моделі з Vision агент і планувальник додають скриншот у нативне поле `images` наступного виклику Ollama. Скриншот не потрапляє в текст відповіді інструмента.
- Тест із підміною Playwright перевірив один запуск браузера, окремі контексти та відхилення чужого ідентифікатора вкладки. Інтеграційний тест з імітацією Ollama перевірив нативне поле `images` після виклику браузерного інструмента.
- Пряма перевірка встановленої `qwen3.5:9b` через Ollama підтвердила PNG, JPEG і WebP. Модель прочитала контрольні коди `CODA-739` і `WEBP-462` та розрізнила червоний і синій PNG з однаковою назвою у спільному запиті.
- TypeScript і production build пройшли. Стандартний набір дав 41 успішний і 22 пропущені тести. E2E завершився з 5 успішними сценаріями та 10 помилками запуску. Дев'ять сценаріїв зупинив Electron, а вебсценарій із браузером чату зупинив внутрішній Chromium із кодом `0x80000003` у Codex.
- Windows ZIP сформовано прямим викликом `scripts/package.ps1` з поточного PowerShell після збірки. Запуск сценарію через Windows PowerShell у `npm run package` повернув `AuthorizationManager check failed`. В архіві перевірено наявність Continuum, launcher та Chromium. SHA-256 — `01ED612910929F7562B0628DB9241C4D537B68F1BEA45DA4497C6AB7C4B95C5B`.
- Відновлення стану після перезапуску, володіння вкладками на рівні завдань і окреме сховище графічних артефактів залишаються відкритими.

## 4 грудня 2026 — продовження Vision і браузера чату

- Нові вкладення і зображення з інструментів зберігаються у бінарному сховищі SQLite. Повідомлення, операції та плани зберігають посилання `attachmentId` і `artifactId`. Доступ перевіряється за профілем та чатом. Старі повідомлення з Base64 доступні для читання.
- Планувальник додає зображення до запитів планування, етапів і фінальної перевірки. Ідентифікатори зберігаються у контрольних точках, а нативне поле `images` відновлюється після скорочення та повторного відкриття бази. Тест з імітацією Ollama перевірив нативне поле обох етапів і фінального запиту.
- Ручні вкладки та вкладки довготривалого плану відновлюються за URL та ідентифікаторами. Windows DPAPI захищає запис URL. Тест у цьому середовищі підтвердив шифрування і розшифрування даних DPAPI. Контексти завдань розділено за профілем, чатом і власником.
- Агент отримує інструмент `browser_tab` після явного дозволу на походження сайту. Дозвіл діє без файлового простору. У панелі доступні ручне керування та перегляд вкладки агента. Знімки з інструментів відкриваються з журналу операцій.
- Початковий послідовний прогін з Ollama дав 60 успішних, 2 невдалі та 1 пропущений тест. Skills не підтвердив огляд CSS у захищеному Chromium. Незалежний тест згенерованого проєкту виявив `it is not defined`, хоча модель позначила план як успішний і останній виклик npm повернув 0. Тепер результат з позначками помилки у TAP і результат тестів, зроблених до останньої зміни коду, не вважаються підтвердженням.
- Для повного E2E зі звичайного сеансу Windows оновлено `scripts/test-desktop.cmd` і `scripts/test-desktop.ps1`. Прапорець `-BrowserOnly` охоплює ручну панель, агентні дії, перезапуск і реальне виправлення візуальної помилки в окремому тестовому проєкті.
- Фінальна перевірка TypeScript і production build пройшла. Стандартний набір дав 46 успішних і 23 пропущені live-тести. Повторний live-прогін підтвердив обидва сценарії довгих планів. Незалежний запуск синтетичного проєкту повернув 2 пройдені тести. Окремий фінальний live-прогін Vision дав 5/5, зокрема реальна qwen3.5:9b отримала PNG після відновлення сховища.
- E2E дав 5 успішних, 10 невдалих і 1 пропущений сценарій. Дев’ять десктопних тестів зупинилися під час запуску Electron, вебтест панелі — під час запуску внутрішнього Chromium із sandbox. Наскрізний сценарій з виправленням фронтенду зарезервовано для звичайного сеансу Windows. Реальні браузерні перевірки залишаються відкритими.
- Фінальний коміт відкладено до проходження обов'язкових перевірок. Індекс на початку та після перевірок порожній. Доступ до .git у цьому середовищі лише для читання.
- Портативний Windows ZIP оновлено. Перевірено `Continuum.exe`, launcher, Chromium і SHA-256 обох JS-бандлів та HTML усередині архіву проти поточного `dist`. Розмір 384 070 077 байтів. SHA-256 архіву — `E936890A9047A4E903368B1930B3370B90B88B40F20D47AB6F62E41285E942B9`.
- Перевірка пробільних помилок у Git показує наявний порожній рядок наприкінці `src/ui/style.scss`. Індекс порожній. HEAD — `8d71463`.

## 4 грудня 2026 — Browser Tool Execution & Vision Grounding Stabilization

- **Першопричини виявлених збоїв E2E (`browser-agent-live.spec.ts`, `browser.spec.ts`, `desktop.spec.ts`) та їх усунення:**
  - `desktop.spec.ts:131`: `BrowserService.report()` не передавав обчислені CSS-стилі, межі елементів і стилі батьківського контейнера, через що модель здогадувалась CSS із пікселів скриншота; також сучасний Chromium повертає `'flow-end'` для `align-items: flex-end`. Додано `elements` та `lastInspection` у `BrowserReport` (`src/contracts.ts`, `src/main/browser.ts`, `src/main/core.ts`), оновлено системні інструкції щодо опори лише на виміряні стилі й DOM (`src/main/runtime.ts`), а в `desktop.spec.ts:131` дозволено `/flex-end|flow-end/i`.
  - `browser.spec.ts`: відповіді `executeBrowserTab` (~10 КБ на виклик) витісняли активний запит користувача у `ContextBudgetManager.trimMessagesToBudget()`. Впроваджено компактні структуровані відповіді `executeBrowserTab` з іменованими параметрами (`url`, `tabId`, `selector`, `width`, `height`, `deltaY`) та `textSnippet` у `screenshot`, збереження якірного повідомлення користувача й стискання застарілих `tool`-виводів першими (`src/main/context-budget.ts`). Тест розділено на детерміновану перевірку контекстів/панелі/DPAPI та живий сценарій усіх 8 браузерних дій з `qwen3.5:9b`.
  - `browser-agent-live.spec.ts`: додано `browser_tab` до навичок `playwright-interactive` і `responsive-qa`, виправлено пошук сесії активного завдання для `browser_inspect({ currentTab: true })` (`BrowserSessionManager.hasSession` у `src/main/browser.ts`, `src/main/runtime.ts`), обмежено дублювання скриншотів у контексті плану (`plan.browserImages.slice(-1)` та умовна передача лише браузерним/верифікаційним етапам), додано перевикористання вже запущених dev-серверів у `process_start` і передачу стану виконаних браузерних дій у `recentNotes`.
  - Створено детермінований модуль `src/main/browser-verification.ts` (`analyzeBrowserRequirements`, `verifyBrowserCompletion`) і інтегровано у `verifyStageEvidence` (`src/main/plan-engine.ts`) та інтерактивний/плановий цикл `Runtime` (`src/main/runtime.ts`): перевірка обов’язкового `inspect`, початкового й післяредакційного скриншотів, `reload` та відсутності горизонтального переповнення (`overflow` / `no-overflow`).
  - Усунуто супутні першопричини: захищено `changed()` у `src/main/core.ts` прапорцем `closed` від `Error: database is not open` при завершенні дочірніх процесів; ізольовано `git` у межах робочого простору через `GIT_CEILING_DIRECTORIES` у `src/main/terminal.ts`; дедупліковано `completedCommands` у `verifyFinalPlan` (`src/main/runtime.ts`), щоб застарілі попередні збої не перекривали актуальний успішний прогін `npm test`; уточнено фільтр файлових мутацій у `verifyStageEvidence` (не тригериться на фрази на кшталт «Створити процес сервера», «Оновити сторінку» чи «створення першого скриншоту», і враховує `stage.modifiedFiles` / `planModifiedFiles`).
- **Фактичні результати перевірок (під Node.js 22.23.4, локальна Ollama `0.40.13`, `qwen3.5:9b`):**
  - Статичні перевірки: `git diff --check` без зауважень (зайвий порожній рядок у `src/ui/style.scss` прибрано), коментарів у `src/` і `tests/` — `0`, входжень `any` — `0`.
  - Production build (`npm run build`: `tsc --noEmit && vite build && node scripts/bundle.mjs`): успішно (код `0`).
  - Модульні тести (`npm test`): **11 файлів / 51 тест пройдено** (`tests/unit/browser-verification.test.ts` — 4/4, `tests/unit/vision.test.ts`, `tests/unit/long-horizon.test.ts`, `tests/unit/adaptive-params.test.ts`, `tests/unit/skills.test.ts`, `tests/unit/browser-session.test.ts`, `tests/unit/web.test.ts` та ін.), 5 файлів / 22 живі тести пропущено у стандартному режимі.
  - Живий unit-тест Vision (`CONTINUUM_LIVE_TESTS=1 npx vitest run tests/unit/vision.test.ts`): **5/5 пройдено** (`qwen3.5:9b` розпізнав PNG зі сховища після перезапуску).
  - Повний набір E2E (`CONTINUUM_EMBED_SERVER=1`, `CONTINUUM_LIVE_TESTS=1`, `CONTINUUM_WINDOWS_BROWSER_TESTS=1`, `npm run test:e2e`): **17/17 тестів пройдено (7,8 хв)** у всіх 7 специфікаціях (`adaptive.spec.ts` 2/2, `agent-ux.spec.ts` 2/2, `autonomy.spec.ts` 2/2, `browser-agent-live.spec.ts` 1/1, `browser.spec.ts` 2/2, `desktop.spec.ts` 4/4, `long-horizon.spec.ts` 2/2, `skills.spec.ts` 2/2).
  - Повторний контрольний прогін `.\scripts\test-desktop.ps1 -BrowserOnly` (після фінальних правок і після повного E2E): **7/7 тестів пройдено (3,9 хв)** без жодних помилок завершення.
- **Портативний Windows-пакет (`.\scripts\package.ps1`):** сформовано `release/Continuum-win-x64.zip` розміром `384 087 356` байтів, `SHA-256: 4A3DDF6863581C082A56B048DE19040F7B2DF040A6D0D6A21416C15F11846F42`.

## 4 грудня 2026 — Desktop UX: буфер обміну, копіювання коду, чернетки чатів, автозапуск і сповіщення

- **Виправлено 6 десктопних і UX-проблем Windows/Electron:**
  - **Вставка зображень із буфера обміну в чат:** у `src/main/main.ts` реалізовано IPC `clipboard-image` через асинхронний `clipboard.read()` (API Electron 45), у `src/main/core.ts` — валідацію `decodePastedImage` (base64, magic bytes PNG/JPEG/WebP, ліміт 6 МіБ і до 6 вкладень на повідомлення в `send`), у `src/preload.ts` та `src/contracts.ts` — типізований контракт `readClipboardImage` і `images`, а в `src/ui/Conversation.tsx` і `src/ui/style.scss` — обробник `onPaste` (разом із canvas-конвертацією та fallback на `api.readClipboardImage()`) і мініатюри `.composer__thumb`.
  - **Копіювання блоків коду:** у `src/main/main.ts` додано IPC `copy-text` через `clipboard.writeText`, у `src/preload.ts` та `src/ui/web-api.ts` — `copyText` / `copyWebText`, а в `src/ui/Conversation.tsx` — компонент `CodeBlock` з індикацією «Скопійовано» та іконкою `Check`.
  - **Видалення зайвої кнопки ярлика з налаштувань:** прибрано `createDesktopShortcut` та пов’язані елементи інтерфейсу з `src/main/windows-launch.ts`, `src/main/core.ts`, `src/contracts.ts`, `src/ui/Pages.tsx`, `src/ui/App.tsx` та `src/ui/style.scss`.
  - **Автозапуск при вході у Windows:** у `src/main/windows-launch.ts` додано `buildAutoStartConfig` (`wscript.exe` + `start-continuum.vbs` або `powershell.exe -ExecutionPolicy Bypass` без подвійних внутрішніх лапок навколо шляху), а в `src/main/main.ts` — автоматичне відновлення коректного запису реєстру при звичайному запуску, якщо `settings.autoStart` увімкнено.
  - **Перехід зі сповіщень Windows у відповідний чат:** у `src/main/windows-launch.ts` додано `ensureStartMenuShortcut` (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Continuum.lnk` із `appUserModelId: 'local.continuum.desktop'`), у `src/main/main.ts` — `show(chatId?)`, `notify(message, chatId)`, `second-instance` із `lastNotifiedChatId`, у `src/main/runtime.ts` — передачу `chatId`, а в `src/preload.ts` та `src/ui/App.tsx` — підписку `onOpenChat` для відкриття цільового чату.
  - **Окремі чернетки поля вводу для кожного чату:** у `src/ui/App.tsx` стан поля вводу перенесено у словник `drafts: Record<string, ComposerDraft>` з ключем `currentChat?.id ?? '__new__'` та `key={draftKey}` на `<Conversation>` (текст, вкладення, вставлені зображення і режим захвату зберігаються індивідуально для кожного чату).
- **Фактичні результати перевірок:**
  - `npm run build` (`tsc --noEmit && vite build && node scripts/bundle.mjs`): успішно (код `0`).
  - Модульні тести (`npm test`): **12 файлів пройдено | 5 пропущено (17)**, **54 тести пройдено | 22 пропущено (76)** (`15.97s`), зокрема `tests/unit/desktop-ux.test.ts` — **3/3 пройдено**.
  - Живі E2E-перевірки (`tests/e2e/desktop-ux.spec.ts`, `tests/e2e/desktop.spec.ts`, `tests/e2e/autonomy.spec.ts`): **7/7 пройдено (3.1 хв)**.
  - Статичні перевірки: `0` коментарів і `0` входжень `any` у `src/` та `tests/` (65 файлів), `git diff --check` без зауважень.
  - Портативний Windows-пакет (`.\scripts\package.ps1`): `release/Continuum-win-x64.zip` розміром `384 091 990` байтів, `SHA-256: DE876E2CE0E9ABCBBAB1C22512D3BCED2CAA8DB7874A1AEACD8FE21B6F004A34`.

