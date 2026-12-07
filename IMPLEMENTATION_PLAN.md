# План реалізації Continuum

# Continuum UI 2.0 — Phase 2: Core Production UI Integration

Статус Phase 2: **Завершено та прийнято** (ручне приймання **22/22**, Test Center **22/22 passed** на `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c`; Run IDs: `run-2026-12-07T21-48-25-832Z-76f642`, `run-2026-12-07T21-49-20-278Z-345f81`, `run-2026-12-07T21-50-12-356Z-eb9ffd`). Наступний етап: **Continuum UI 2.0 — Phase 3: Secondary Screens Integration**.

База: коміт `c3693095d8a1ca82421d3e4c1d243470fb2cdc57` у гілці `main` (`Continuum UI 2.0 — Phase 1` та `Phase 1.1` прийняті користувачем: 15/15 ручного приймання, Prototype Deterministic 15/15, Prototype Visual Acceptance 3/3; сторонній файл `-` збережено).

Мета: інтегрувати затверджений еталонний інтерфейс UI 2.0 у production-застосунок Continuum (`src/ui/`) із підключенням усіх реальних сервісів, Electron IPC, Web API/SSE, SQLite, Monaco Editor, ConPTY PowerShell, Playwright Browser Engine, Permission Engine та Plan/Runtime потоків, без зміни другорядних екранів Phase 3 (Глобальні налаштування, Пам’ять, Навички, Вхідні, Завдання, Автономність, Експеримент, Журнал активності).

| Етап | Мета | Залежності | Файли | Критерії завершення | Поточний статус |
|---|---|---|---|---|---|
| 2.A. Планування Phase 2 | Задокументувати послідовність інтеграції Phase 2 у `IMPLEMENTATION_PLAN.md` | Коміт `c3693095` | `IMPLEMENTATION_PLAN.md` | Таблиця етапів Phase 2 зафіксована з обмеженнями Phase 3 | Виконано |
| 2.B. Спільний шар `shared/ui/` | Винести канонічні UI 2.0 примітиви та плоскі BEM стилі у нейтральний каталог `shared/ui/` для обох застосунків | Етап 2.A | `shared/ui/components/*`, `shared/ui/styles/*`, `tools/ui-prototype/*`, `src/ui/styles/*`, `tsconfig.json` | Жодних дубльованих стилів/компонентів, `tokens.scss` з dark/light паритетом, прототип працює без регресій | Виконано |
| 2.C. Shell, Sidebar, Header, StatusBar | Інтегрувати `AppShell`, навігацію проєктів/чатів, 4 реальні `Splitter`, `ChatHeader`, `StatusBar` і контекстну ізоляцію | Етап 2.B | `src/ui/App.tsx`, `src/ui/ChatLifecycle.tsx`, `src/ui/ProjectView.tsx`, `src/ui/components/StatusBar.tsx` | 0 `<input type="range">`, незалежні чати без спадкування проєкту, responsive 900..2560 без overflow | Виконано |
| 2.D. Chat Screen & Composer | Оновити `Conversation.tsx`, `ModelSelector.tsx`, `ChatSettingsPopover.tsx`, smart auto-scroll і `OverlayPopover` | Етапи 2.B–2.C | `src/ui/Conversation.tsx`, `src/ui/ModelSelector.tsx`, `src/ui/ChatSettingsPopover.tsx` | Реальний стрімінг, Vision перевірка, блокування моделі, миттєве відкликання дозволів | Виконано |
| 2.E. Activity та ExecutionPlan | Оновити `ActivityBlock.tsx` і `PlanBlock.tsx` під візуальну мову UI 2.0 зі згорнутими технічними деталями | Етапи 2.B, 2.D | `src/ui/ActivityBlock.tsx`, `src/ui/PlanBlock.tsx` | Зрозумілі статуси українською, пауза/продовження/скасування, прогрес етапів і технічні параметри в `<details>` | Виконано |
| 2.F. Right Workspace IDE | Оновити `WorkspaceInspector`, `WorkspaceFiles`, `Editor` і `BrowserView` під 6 режимів UI 2.0 із реальними API | Етапи 2.B–2.C | `src/ui/WorkspaceInspector.tsx`, `src/ui/WorkspaceFiles.tsx`, `src/ui/Editor.tsx`, `src/ui/BrowserView.tsx` | Side-by-side дерево+редактор при ширині `>=580px`, `F2`/`Del`, `ContextMenu`, SHA-256 конфлікти, Diff і реальний браузер | Виконано |
| 2.G. Інтегрований термінал | Замінити range-повзунок на горизонтальний `Splitter` та 34px toolbar зі збереженням реального ConPTY PowerShell | Етап 2.C | `src/ui/TerminalPanel.tsx` | Повна ConPTY інтеграція в Electron, чесний статус у Web, 0 `<input type="range">` | Виконано |
| 2.H. Адаптер другорядних екранів | Зберегти всі екрани Phase 3 працездатними всередині нового `AppShell` через `legacy.scss` без переписування їхньої логіки | Етап 2.B | `src/ui/styles/legacy.scss`, `src/ui/App.tsx` | `Налаштування`, `Пам’ять`, `Навички`, `Вхідні`, `Завдання`, `Автономність`, `Експеримент`, `Журнал` працюють без деградації | Виконано |
| 2.I. Автоматизовані тести | Додати unit, deterministic E2E, Visual Parity (Prototype vs Production) і перевірити існуючі регресійні тести | Етапи 2.C–2.H | `tests/unit/ui2-core-integration.test.ts`, `tests/e2e/ui2-core-integration.spec.ts`, `tests/e2e/ui2-visual-parity.spec.ts` | Статичні імена тестів для AST, 0 залежностей від live Ollama у deterministic | Виконано |
| 2.J. Профілі Test Center | Оновити `test-metadata.json`, зберегти профілі прототипу й додати 3 набори перевірки Phase 2 | Етап 2.I | `tools/test-center/test-metadata.json`, `tools/test-center/*.json`, `tools/test-center/server/*` | `issues: []`, `uncategorized: 0`, усі 3 набори зареєстровані | Виконано |
| 2.K. Документація | Оновити `COMPONENT_MAPPING.md`, `DESIGN_SYSTEM.md`, `INTEGRATION_PLAN.md`, `README.md`, `PROJECT_STATUS.md` | Етапи 2.B–2.J | `docs/ui-2.0/*`, `README.md`, `PROJECT_STATUS.md` | Повна відповідність фактичному стану і чесна фіксація історичного обмеження відбитків | Виконано |
| 2.L. Статичні перевірки | Виконати `tsc`, `sass`, статичний аудит, `test-center:build/registry/fingerprint`, `git diff --check` | Етапи 2.A–2.K | Увесь репозиторій | Усі статичні перевірки пройдені, тестові прогони передані користувачу | Виконано |
| 2.M. Приймання Phase 2 | Звірити 3 прогони Test Center (`22/22 passed`), ручне приймання (`22/22`), оновити документацію, створити коміт і push | Етапи 2.A–2.L | `PROJECT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `docs/ui-2.0/*` | Fingerprint `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c`, Phase 2 прийнято, підготовка до Phase 3 | Прийнято |

---

# Continuum UI 2.0 — Phase 1.1: Global Settings Redesign

База: прототип `tools/ui-prototype/` після ручного візуального приймання користувача (14 з 15 критеріїв затверджено; перероблено виключно глобальні налаштування).

| Етап | Мета | Залежності | Файли | Критерії завершення | Поточний статус |
|---|---|---|---|---|---|
| 1.1.1. Контракти та пошуковий індекс | Повне перенесення параметрів `settingsSchema` без вигаданих налаштувань та метадані пошуку | `src/contracts.ts`, Phase 1 | `tools/ui-prototype/src/state/types.ts`, `store.tsx`, `fixtures/secondary.ts`, `fixtures/settings-meta.ts` | Усі 40+ ключів `settingsSchema` присутні, пошук знаходить за назвою/описом/категорією/ключем | Виконано |
| 1.1.2. Компоненти та плоский SCSS | Створити `SettingsLayout`, `SettingsNavigation`, `SettingsSearch`, `SettingsSection`, `SettingRow`, `SettingToggle`, `SettingSelect`, `SettingNumberInput`, `SettingRadioCard`, `SettingsAdvancedSection`, `SettingsSaveStatus` | Етап 1.1.1, `tokens.scss` | `tools/ui-prototype/src/components/settings/*`, `src/styles/settings.scss`, `layout/ChatHeader.tsx` | Центрована ширина `<=1100px`, вертикальні рядки, компактні поля, 0 змін у 14 затверджених областях | Виконано |
| 1.1.3. Перебудова 7 категорій | Перегрупувати 10 старих секцій у 7 логічних розділів із візуальними картками тем, продуктивності та ізольованим ручним режимом | Етап 1.1.2 | `tools/ui-prototype/src/screens/SettingsScreen.tsx` | Усі 7 категорій, валідація, перенесення `vramBudgetMb` у «Для розробників», видалення демо-скидання з екрана | Виконано |
| 1.1.4. Тести, документація та Test Center | Оновити unit, E2E, 13 Visual Acceptance скриншотів, документацію та статичну перевірку реєстру | Етап 1.1.3 | `tests/unit/ui-prototype.test.ts`, `tests/e2e/ui-prototype*.spec.ts`, `docs/ui-2.0/*`, `tools/test-center/*` | Усі статичні перевірки `tsc`, `sass`, `registry`, `diff --check` проходять; тести не запускалися агентом | Виконано |

# Continuum UI 2.0 — Phase 1

Початковий стан: гілка `main`, актуальний HEAD — `8d3e48ad43cae07bb576a043ab3e5ce7598b3030`, сторонній файл `-` збережено. Цей етап створює аудит поточного UI, дизайн-систему Continuum UI 2.0, ізольований інтерактивний прототип у `tools/ui-prototype/`, документацію та перевірки Test Center без інтеграції у production-код.

| Етап | Мета | Залежності | Файли | Критерії завершення | Поточний статус |
|---|---|---|---|---|---|
| 1. UI Audit | Зафіксувати функції, дублювання, перевантажені контролери та недоліки поточного UI без втрати можливостей | Поточний стан `src/ui/` і `src/contracts.ts` | `docs/ui-2.0/COMPONENT_MAPPING.md` | Усі 20+ production-екранів і компонентів задокументовано з картою відповідності | Виконано |
| 2. Design Principles | Закріпити принципи Content First, Progressive Disclosure, One Function — One Primary Control, Desktop First | Етап 1 | `docs/ui-2.0/DESIGN_SYSTEM.md` | Узгоджено правила композиції, приховування другорядних дій і відмови від зайвих рамок | Виконано |
| 3. Design Tokens | Створити семантичні токени темної та світлої тем із фірмовим фіолетовим акцентом, шкали відступів, радіусів, типографіки й анімацій | Етап 2 | `tools/ui-prototype/src/styles/tokens.scss`, `base.scss`, `docs/ui-2.0/DESIGN_SYSTEM.md` | Жодних довільних HEX чи відступів у компонентах; паритет dark/light тем | Виконано |
| 4. Component Library | Створити бібліотеку базових доступних компонентів (Button, Input, Overlay/Portal, Tabs, TreeItem, ListItem, Splitter, Dialog, Toast тощо) та Component Gallery | Етап 3 | `tools/ui-prototype/src/components/*`, `src/styles/components.scss`, `src/screens/ComponentGallery.tsx` | Усі компоненти і стани доступні в галереї в обох темах | Виконано |
| 5. Application Shell | Реалізувати desktop-first layout (Sidebar, Header, Chat, Bottom Terminal, Right Workspace, Status Bar) на CSS Grid/Flex зі справжніми resizable splitters | Етапи 3–4 | `tools/ui-prototype/src/layout/AppShell.tsx`, `StatusBar.tsx`, `src/styles/layout.scss` | Справжній pointer/keyboard resize усіх меж без `<input type="range">` і без `position: absolute` для панелей | Виконано |
| 6. Sidebar & Navigation | Компактна ліва навігація, дерево проєктів із вкладеними чатами, індикатори, контекстні меню без зміщення, статус Ollama | Етапи 4–5 | `tools/ui-prototype/src/layout/Sidebar.tsx`, `ChatHeader.tsx` | Усі навігаційні розділи, контекстні меню проєктів/чатів і ellipsis працюють без layout shift | Виконано |
| 7. Chat Interface | Безрамкові Markdown-відповіді агента, контрастні бульбашки користувача, оновлений `AgentActivity` та інтерактивний `ExecutionPlan` | Етапи 4–5 | `tools/ui-prototype/src/screens/ChatScreen.tsx`, `AgentActivity.tsx`, `src/styles/chat.scss` | Чітке розрізнення станів операцій і згорнуті технічні параметри inference | Виконано |
| 8. Message Composer | Гібридний Composer із вкладеннями, авторозширенням, Model Selector (fixture-позначка, lock) та Permission Selector без дублікатів | Етапи 4, 7 | `tools/ui-prototype/src/screens/MessageComposer.tsx` | Модель і дозволи мають по одному контролу; активний запуск блокує модель і дозволяє миттєве відкликання прав | Виконано |
| 9. File Explorer | IDE-провідник: компактний toolbar на 1 рядок, вкладене дерево 16 px/рівень, inline create/rename (`F2`), `Delete`, пошук і контекстні меню | Етапи 4–5 | `tools/ui-prototype/src/screens/FileExplorer.tsx`, `src/styles/workspace.scss` | Жодних постійних кнопок під деревом чи «На рівень вище»; окремі індикатори Git і активності агента | Виконано |
| 10. Code Editor | Ізольований Monaco Editor у пам’яті прототипу: горизонтальні вкладки, breadcrumbs, `Ctrl+S`, Auto Save on Blur, read-only, конфлікти, Follow Agent | Етапи 4, 9 | `tools/ui-prototype/src/screens/CodeEditor.tsx`, `MonacoSurface.tsx` | Повноцінне редагування у VFS пам’яті, спільне відображення з деревом на широкому екрані | Виконано |
| 11. Integrated Terminal | Нижня панель 34 px toolbar, щонайменше 3 незалежні сесії xterm.js із симульованими командами, resize перетягуванням, контекстне меню | Етапи 4–5 | `tools/ui-prototype/src/screens/IntegratedTerminal.tsx`, `src/fixtures/terminals.ts` | Незалежні буфери, збереження при згортанні/перемиканні, нуль реальних PTY/shell | Виконано |
| 12. Changes & Diff Viewer | Перегляд змін завдання та Git working tree через Monaco Diff Editor (unified і side-by-side) з відкриттям у редакторі | Етапи 4, 10 | `tools/ui-prototype/src/screens/DiffViewer.tsx` | Чітке розмежування змін завдання та Git без реальних git-операцій | Виконано |
| 13. Browser Workspace | Вбудований браузер правої панелі: вкладки, навігація, address bar, скриншот, viewport controls на локальних HTML fixtures | Етапи 4–5 | `tools/ui-prototype/src/screens/BrowserWorkspace.tsx`, `src/fixtures/browser.ts` | Стан зберігається при перемиканні з редактором; нуль зовнішніх запитів | Виконано |
| 14. Activity & Resources | Компактні панелі Activity (хронологія етапів/операцій/автономності) і Resources (CPU/RAM/GPU/VRAM, 4 стани з explicit demo-міткою) | Етапи 4–5 | `tools/ui-prototype/src/screens/ActivityPanel.tsx`, `ResourcesPanel.tsx` | Жодних вигаданих реальних сенсорів чи важких карток на кожен показник | Виконано |
| 15. Project Dialogs | Компактний modal `ProjectSettingsDialog` (створення/редагування/архів/видалення) і `ChatSettingsPopover` (без дублювання моделі/дозволів) | Етапи 4, 6, 8 | `tools/ui-prototype/src/screens/ProjectSettingsDialog.tsx`, `ChatSettingsPopover.tsx` | Незалежний чат коректно показує «Без робочої папки»; складні поля згорнуто | Виконано |
| 16. Secondary Screens | Інтерактивні демонстраційні екрани: Вхідні, Завдання, Пам’ять, Навички, Автономність, Експеримент, Журнал активності, Налаштування (10 секцій) | Етапи 4–6 | `tools/ui-prototype/src/screens/SecondaryScreens.tsx`, `SettingsScreen.tsx`, `src/styles/screens.scss` | Усі наявні розділи Continuum збережено й оформлено за єдиною дизайн-системою | Виконано |
| 17. Responsive Layout | Адаптивність для 2560×1440, 1920×1080, 1600×900, 1466×913, 1366×768, 1280×720, 1024×768 та масштабування Windows 100/125/150% | Етапи 5–16 | `tools/ui-prototype/src/styles/layout.scss`, `AppShell.tsx` | Нуль горизонтального скролу оболонки, без обрізання Composer і кнопки надсилання | Виконано |
| 18. Accessibility | Tab/Shift+Tab, стрілки у меню/вкладках/дереві, `F2`, `Delete`, `Escape`, `Ctrl+S`, `Ctrl+\``, focus trap, клавіатурний resize, ARIA | Етапи 4–17 | Усі компоненти та екрани `tools/ui-prototype/src/` | Усі основні сценарії проходяться з клавіатури з видимим focus ring | Виконано |
| 19. Interactive Demo Scenarios | `DemoScenarioController` із 20 фіксованими сценаріями, перемикачем теми, viewport presets, скиданням стану та запуском `ui:prototype` | Етапи 5–18 | `tools/ui-prototype/src/scenarios/presets.ts`, `app/DemoScenarioController.tsx`, `start-ui-prototype.cmd` | Швидке перемикання всіх 20 станів, можливість повністю приховати панель контролера | Виконано |
| 20. Test Center Integration | Детерміновані unit/DOM/E2E тести (без Ollama/PTY), 27+ Visual Acceptance скриншотів, нові категорії та 2 набори Test Center | Етапи 17–19 | `tests/unit/ui-prototype.test.ts`, `tests/e2e/ui-prototype.spec.ts`, `tests/e2e/ui-prototype-visual.spec.ts`, `tools/test-center/*` | Реєстр Test Center збирається без помилок і некатегоризованих сценаріїв; тести не запускаються агентом | Виконано |
| 21. Documentation | Документація дизайн-системи, мапінг компонентів, план інтеграції Phase 2 та звіт у `PROJECT_STATUS.md` | Етапи 1–20 | `docs/ui-2.0/DESIGN_SYSTEM.md`, `COMPONENT_MAPPING.md`, `INTEGRATION_PLAN.md`, `PROJECT_STATUS.md` | Повна прозорість для візуального приймання користувачем без змін production UI | Виконано |

---

## Робочий контекст та інтегроване середовище розробки

База — `20c7d417869d1c9d19c40da63832229af412e146` у `main` і наявні зміни Hybrid UI та міграції вкладень. Вони очікують окремої детермінованої й візуальної перевірки. Новий інтерфейс залежить від них.

| Етап | Файли | Залежність і критерій завершення | Статус |
|---|---|---|---|
| A. Контекст | `src/main/projects.ts`, `src/main/runtime.ts`, `src/main/core.ts`, `src/ui/App.tsx` | Чат визначає доступ, результати попереднього контексту відкидаються | Готово до локальної перевірки |
| B. Життєвий цикл | `src/main/projects.ts`, `src/main/database.ts` | A. Від’єднання й видалення зберігають спільні записи та фізичні файли | Готово до локальної перевірки |
| C. Навігація | `src/ui/App.tsx`, `src/ui/ChatLifecycle.tsx`, `src/ui/ProjectView.tsx` | B. Проєкт відкриває розмову, налаштування доступні окремо | Очікує візуального приймання |
| D. Термінал | `src/main/manual-terminal.ts`, `src/main/main.ts`, `src/preload.ts`, `src/ui/TerminalPanel.tsx`, `scripts/package.ps1` | A. Окремі PTY на чат, перевірені власник і початкова папка | Очікує запуску Windows Live |
| E. Редактор | `src/main/workspaces.ts`, `src/ui/Editor.tsx`, `src/ui/WorkspaceFiles.tsx` | A. Вкладки, перевірка ревізій, конфлікти та автозбереження | Готово до локальної перевірки |
| F. Файлова активність | `src/main/runtime.ts`, `src/main/workspace-watch.ts`, `src/ui/WorkspaceFiles.tsx` | A, E. Фактичні операції мають шлях і статус, дерево оновлюється за подіями | Готово до локальної перевірки |
| G. Перегляд змін | `src/main/file-review.ts`, `src/ui/Editor.tsx` | E, F. Git і підтверджені операції показуються окремо | Готово до локальної перевірки |
| H. Інтеграція | `src/contracts.ts`, `src/ui/App.tsx`, `src/ui/style.scss` | D–G. Області гібридного інтерфейсу ізольовані за контекстом | Очікує візуального приймання |
| I. Test Center | `tests/`, `tools/test-center/` | A–H. Детерміновані, Windows та візуальні сценарії в реєстрі | Реєстр перевірено, сценарії очікують запуску |
| J. Документація | `README.md`, `PROJECT_STATUS.md` | A–I. Описано правила, перевірки та критерії приймання | Готово до передачі |

# Hybrid UI/UX Consolidation & Visual Refinement

Початковий стан: гілка `main`, базова точка перед змінами — контрольна точка `20c7d417869d1c9d19c40da63832229af412e146` + незакомічене підтверджене виправлення **Project Creation UX & Legacy Attachment Workspace Fix** (не відкочується; сторонній файл `-` збережено).

## Послідовність 18 етапів

| Етап | Компоненти | Залежності | Конкретні зміни | Критерії приймання | Статус |
|---|---|---|---|---|---|
| 1. Аудит UI-компонентів та станів | `App.tsx`, `Conversation.tsx`, `ChatLifecycle.tsx`, `controls.tsx`, `contracts.ts` | Поточний стан репозиторію | Зафіксовано 12 візуальних і структурних дублювань у верхній панелі, Composer і правій панелі | Карта відповідності старих і нових функцій без втрати логіки | Виконано |
| 2. Загальна структура Chat Layout | `App.tsx`, `style.scss` | Етап 1 | 3 області (`sidebar`, `main`, `inspector`), центральна область лише Header + скрол повідомлень + Composer | Немає постійних технічних панелей між Header і історією | Виконано |
| 3. Спрощення верхньої панелі | `App.tsx`, `style.scss` | Етап 2 | Компактний `50px` однорядковий Header, breadcrumbs із tooltip/ellipsis, компактні кнопки дій справа | Висота 44–56px, перехід у проєкт по breadcrumb, без старих барів | Виконано |
| 4. Налаштування чату (`ChatSettingsPopover`) | `ChatSettingsPopover.tsx`, `OverlayMenu.tsx`, `App.tsx`, `core.ts` | Етапи 1, 3 | Єдиний Portal popover із кнопкою `SlidersHorizontal`: папки (з блокуванням за активного плану), пам’ять/temporary, Skills, продуктивність | Закриття по Escape/outside click, без зсуву історії й збереження обмежень | Виконано |
| 5. Перероблення Message Composer | `Conversation.tsx`, `style.scss` | Етапи 1, 2 | Єдина нижня панель: `[Вкладення] [Модель ▾] [Дозволи ▾] [Spacer] [Надіслати/Стоп]`, авторозширення до `180px` | Відсутні дублікати статусів/режимів, кнопка надсилання не обрізається | Виконано |
| 6. Новий селектор моделей | `model-presentation.ts`, `ModelSelector.tsx`, `Conversation.tsx` | Етап 5 | Короткі назви, усунення колізій, 1 єдиний статус сумісності (`presentation mapping`), можливості, пошук, Model Locking | Коректна навігація з клавіатури, відсутні embedding-only, не підміняє модель | Виконано |
| 7. Консолідація дозволів | `Conversation.tsx`, `controls.tsx` | Етапи 3, 5 | Короткі назви у кнопці Composer (`Без доступу`, `Тільки читання`, `За дозволом`, `Повний доступ`, `Власні дозволи`), повні описи в меню | Єдиний основний контрол у Composer, без дублю у Header чи другій панелі | Виконано |
| 8. Організація вкладень | `Conversation.tsx`, `style.scss` | Етап 5 | Компактна кнопка скріпки, прев’ю зображень і чіпи файлів над полем введення з видаленням | Drag-drop, paste, Vision збережені; вкладення не створюють Workspace/Project | Виконано |
| 9. Перероблення правої панелі | `WorkspaceInspector.tsx`, `App.tsx`, `style.scss` | Етап 2 | 3 вкладки («Файли», «Активність», «Ресурси»), «Недоступно» для невідомих метрик, спільне перемикання з Browser без втрати вкладок | Відсутнє дублювання повного `ActivityBlock`, розділення Dedicated/Shared VRAM | Виконано |
| 10. Управління шириною панелей | `contracts.ts`, `App.tsx`, `style.scss` | Етап 9 | За замовчуванням права панель згорнута (`right: 0`), `rightPreferredWidth` (`240–480px`), `inspectorTab`, клавіатурний resize handle | Персистентність без перезапису збережених налаштувань, безпечний drag/cleanup | Виконано |
| 11. Покращення лівої панелі | `App.tsx`, `ChatLifecycle.tsx`, `style.scss` | Етап 2 | Чіткі розділи навігації, проєктів та історії зі стабільним статусом Ollama знизу | Збережені закріплення, архів, перенесення, створення проєктів | Виконано |
| 12. Empty State | `Conversation.tsx`, `style.scss` | Етапи 5, 8 | Мінімалістичний екран: логотип, «Чим займемося?», компактний контекст активної папки без зайвого «Відкрити папку» / «Додати файл» | При активній папці проєкту немає хибного заклику вибрати папку | Виконано |
| 13. Responsive Layout | `App.tsx`, `style.scss` | Етапи 2–12 | Підтримка від `2560×1440` до `≤900px`: авто-згортання правої панелі при вузькому вікні без зміни `settings.right`, ellipsis, компактний Composer | 0 горизонтального скролу документа на всіх підтримуваних ширинах | Виконано |
| 14. Доступність | `OverlayMenu.tsx`, `ModelSelector.tsx`, `ChatSettingsPopover.tsx`, `WorkspaceInspector.tsx` | Етапи 4–10 | `tablist/tab/tabpanel`, `listbox/option`, `dialog`, `separator`, Arrow/Home/End/Escape, `aria-expanded`, `aria-controls`, focus return | Усі основні дії й меню доступні з клавіатури | Виконано |
| 15. Electron та Web Integration | `App.tsx`, `preload.ts`, `web-api.ts`, `core.ts` | Етапи 1–14 | Єдиний React-код для Electron і Web, коректні стани без небезпечних Web API | Повний паритет між десктопним і вебрежимом | Виконано |
| 16. Регресійні тести та Visual Acceptance | `hybrid-ui-presentation.test.ts`, `hybrid-ui-ux.spec.ts`, `hybrid-ui-visual.spec.ts`, існуючі E2E | Етапи 1–15 | Модульні тести, детермінований E2E (розміри 900..2560, геометрія Overlay), 13 скриншотів Visual Acceptance | Повний набір перевірок без реальної Ollama | Виконано |
| 17. Test Center Integration | `tools/test-center/` | Етап 16 | Категорії UI/UX, метадані, `Hybrid UI/UX — Deterministic` та `Hybrid UI/UX — Visual Acceptance` | `issues: []`, `uncategorized: 0`, 0 Ollama-залежностей | Виконано |
| 18. Документація | `IMPLEMENTATION_PLAN.md`, `PROJECT_STATUS.md`, `README.md` | Етап 17 | Повна документація, таблиця відповідності старих і нових елементів, звіт без запуску тестів | Повний фінальний аудит і передача в Test Center | Виконано |

---

# Project Creation UX & Legacy Attachment Workspace Fix

Початковий стан: гілка `main`, контрольна точка `20c7d417869d1c9d19c40da63832229af412e146`.

## Виявлені дефекти та першопричини

| Дефект | Першопричина | Рішення | Статус |
|---|---|---|---|
| Старі вкладення зображень (`*.webp`, `*.png`, `chrome_game`) з’являються у селекторі робочих просторів нового проєкту | `Store.migrateWorkspaces()` помилково ставив `origin: 'explicit_file'` для всіх старих записів із `mode !== 'chat'`, а селектор у UI не фільтрував суворо за `directory === 1` | Переписано `Store.migrateWorkspaces()`, `inspectWorkspaceRecord()` та `auditLegacyWorkspaces()` з доказовою SHA-256 перевіркою (`image_artifacts`, inline `messages.images`, `'Вкладення …'`), збереженням Vision/планів і строгою фільтрацією `directory === 1 && origin !== 'attachment_legacy'` | Виконано |
| У `CreateProjectDialog` немає очевидного вибору нової локальної папки без попереднього створення `Workspace` | Діалог мав лише `<select>` поверх уже наявних просторів і не мав прев’ю вибору папки чи пресета доступу | Додано 3 явні варіанти (`Без папки`, `Вибрати папку на комп’ютері` через Electron/Web прев’ю + пресет доступу за замовчуванням `read_only`, `Використати наявний робочий простір`), транзакційне `ProjectService.create()`, а також прямий `attach-folder` у `ProjectView` | Виконано |

---

# Project-Centric UX, Chat Permission Management & Background Isolation

Початковий стан: гілка `main`, контрольна точка `016d14baad1e5249a1427b8fa788ce36cde4452e`, підтверджений детермінований відбиток `sha256:af2d60500eaa81c1e951eeec7f3a32dbf7bf13fbdba13984eeff8771dfc88804`.

## Етап 1 — Аудит наявних сутностей і зв’язків

| Сутність | Поточний стан | Виявлена проблема | Рішення |
|---|---|---|---|
| `Project` | Відсутня | Немає групування чатів, власних інструкцій, налаштувань пам’яті/дозволів/моделі проєкту | Створити `Project` у `contracts.ts`, табличний вид `projects` у `Store`, спільний `ProjectService` |
| `Chat` (`src/ui/ChatLifecycle.tsx`, `src/contracts.ts`) | Плоский список закріплених і звичайних чатів | Чати не мають `projectId`, не можна переносити між проєктами | Додати `projectId`, `permissionPolicy`, секції «Проєкти» + «Звичайні чати» без дублювання |
| `Attachment` vs `Workspace` (`src/ui/App.tsx`, `src/main/core.ts`) | Кнопка скріпки викликає `api.pick('files')` → `addWorkspace(files, 'files')` | Кожне прикріплене PNG/текстове вкладення створює запис у списку робочих просторів | Додати окремий `pick-attachments`, не створювати `Workspace` для вкладень, мігрувати legacy |
| Контекстні меню (`src/ui/ChatLifecycle.tsx`, `src/ui/style.scss`) | `.chat-history__actions` рендериться всередині `.chat-history__row` | Меню розсуває потік документа та зміщує нижні чати | Єдиний `OverlayMenu` через React Portal (`#continuum-overlay-root`) з collision/flip/scroll |
| Дозволи чату | Налаштовуються лише глобально у `WorkspaceView` | Користувач не може змінити режим доступу прямо в чаті | Додати пресети (`none`/`read_only`/`ask`/`full`/`custom`) у чат з перетином ефективних прав і переперевіркою перед інструментами |

## Етап 2 — Аудит ізоляції фонових операцій

Перевірено всі точки виклику Ollama (`/api/chat` та `/api/embed`):

| Шлях виклику | Джерело | Поточна координація | Висновок і виправлення |
|---|---|---|---|
| `Runtime.generate()` (`runtime.ts:1772`) | Інтерактивний чат / `AgentRun` | Через `ResourceScheduler` (`interactive_chat`, 100) | Перевірено; передавати `runId` та `model` у телеметрію черги |
| `Runtime.completePlanCall()` (`runtime.ts:2561`) | Етапи `ExecutionPlan` | Увесь `executeLongHorizonPlan` / `runLongHorizonResume` утримує слот `interactive_chat`/`plan_resume` | Гарантовано не пускає фонову автономність між етапами плану |
| `Runtime.tick()` + `runApprovedTask()` (`runtime.ts:4783,5083,5110,5129`) | Автономний цикл | Перевіряв лише `this.active || hasHigherPriorityDemand`, без реєстрації в черзі `ResourceScheduler` | Провести весь `tick()` через `scheduler.schedule({ kind: 'background_autonomy' })` із телеметрією |
| `ChatLifecycle.consolidate()` (`chat-lifecycle.ts:102`) | Консолідація при видаленні / перетворенні | Викликав `complete()` напряму, в обхід `ResourceScheduler` | Маршрутизувати через `scheduler.schedule({ kind: 'memory_consolidation' })` |
| `ModelCalibrationService.calibrate()` (`model-calibration.ts:189`) | Калібрування | Через `ResourceScheduler` (`calibration`, 10) з `cancelPreemptible` | Коректно; доповнити телеметрією черги |
| `retrieve()` (`memory.ts:55`) | Пошук пам’яті (`embeddings`) | Використовується лише під час поточного завдання чи пошуку користувача | Дозволено як частина активного завдання; у проєкті застосовується `MemoryScope` до пошуку |

## Послідовність 17 етапів

| Етап | Статус | Залежності | Результат |
|---|---|---|---|
| Етап 1. Аудит наявних сутностей і зв’язків | Виконано | Checkpoint `016d14b` | Зафіксовано причини створення Workspace із вкладень і зміщення меню. |
| Етап 2. Аудит ізоляції фонових операцій | Виконано | Етап 1 | Телеметрія `ResourceScheduler`, інтеграція `tick()` та `consolidate()`. |
| Етап 3. Контракти `Project` | Виконано | Етапи 1–2 | `src/contracts.ts` (`Project`, `ChatPermissionPolicy`, `InferenceTelemetryEvent`). |
| Етап 4. SQLite та міграція | Виконано | Етап 3 | `src/main/database.ts`: `projects`, класифікація та міграція legacy-просторів. |
| Етап 5. `ProjectService` | Виконано | Етапи 3–4 | `src/main/projects.ts`: CRUD проєктів, ресурсів і перевірка власності профілю. |
| Етап 6. Прив’язка чатів до проєктів | Виконано | Етап 5 | `Chat.projectId`, успадкування налаштувань проєкту, ізоляція незалежних чатів. |
| Етап 7. Контекст і пам’ять проєктів | Виконано | Етапи 5–6 | `global_and_project` / `project_only` / `none`, знімок інструкцій проєкту. |
| Етап 8. Налаштування проєктів | Виконано | Етапи 5–7 | `src/ui/ProjectView.tsx` (Основні, Простори, Ресурси, Модель, Пам’ять, Skills, Доступи). |
| Етап 9. Project-Centric Navigation | Виконано | Етапи 6, 8 | Бічна панель («Проєкти», «Звичайні чати», «Архів»), хлібні крихти у заголовку. |
| Етап 10. Перенесення та архівування чатів | Виконано | Етапи 5–9 | Перенесення без втрати історії/вкладень, блокування активних планів, видалення проєкту. |
| Етап 11. Розділення вкладень і просторів | Виконано | Етапи 3–5 | `pick-attachments` без створення Workspace, ресурси проєкту. |
| Етап 12. Chat Permission Management | Виконано | Етапи 3, 5 | Ефективні права у `runtime.ts`, 5 пресетів і гранулярні права в чаті. |
| Етап 13. Overlay та позиціонування меню | Виконано | Етап 1 | `src/ui/OverlayMenu.tsx` (React Portal, flip/shift/max-height, фокус, клавіатура). |
| Етап 14. Інтеграція з Electron та Web API | Виконано | Етапи 3–13 | `core.ts`, `preload.ts`, `web-api.ts`, `App.tsx`, `style.scss`. |
| Етап 15. Детерміновані регресійні тести | Виконано | Етапи 2–14 | `background-isolation.test.ts`, `project-management.test.ts`, `project-ux-overlay.spec.ts`, A/B live. |
| Етап 16. Інтеграція з Test Center | Виконано | Етап 15 | Категорії `project-management` / `background-isolation`, метадані, 3 рекомендовані набори у `tools/test-center/`. |
| Етап 17. Документація та статична перевірка | Виконано | Етапи 1–16 | `PROJECT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `README.md`, `tsc`, `registry`, `diff --check`. |

---

# Intelligent Resource Management, Model Selection & Settings Simplification

Початковий стан: гілка `main`, контрольна точка `f9f689e0a0e74e7b49d44765aa9472fac9a36ccd`, відбиток `sha256:bed89a6fa48c203efe34740825d6e87bb64e533e888e1d76c501b7ecdf222c7a`.

## Етап 1 — Аудит наявної архітектури

| Область | Поточний стан | Обмеження / ризик | Рішення |
|---|---|---|---|
| Апаратний профіль і телеметрія (`src/main/resources.ts`) | Читає лише `os.cpus()`, `freemem()`, `totalmem()` та Ollama `/api/ps` (`size_vram`, `size`, `context_length`) без кешу чи історії | Немає виявлення GPU (AMD/NVIDIA/Intel/integrated/multi-GPU/CPU-only), немає апаратного відбитка, WMI `AdapterRAM` у Windows має 32-бітне обмеження 4 GiB | Додати `HardwareService` (`src/main/hardware.ts`) через 64-бітний реєстр + WMI fallback та централізований кешований `HardwareTelemetryService` у `src/main/resources.ts` |
| Інвентар моделей і клієнт Ollama (`src/main/ollama.ts`) | `models()` читає `/api/tags` без `size` та `family`; `complete()` жорстко використовує глобальний `settings.model` | Неможливо ізолювати виконання чату/плану від глобальної зміни моделі; `/api/show` не парсить MoE (`expert_count`) і не відділяє embedding-only від chat-моделей | Додати `model?: string` у `complete()`, розширити `models()`/`inspectModelCapabilities()`, створити `ModelInventoryService` (`src/main/model-inventory.ts`) і `assessModelCompatibility` (`src/main/model-compatibility.ts`) |
| Калібрування і профілі продуктивності | Відсутні; єдиним орієнтиром є статичні пресети в `CALIBRATED_PROFILES` | Контекст і параметри не враховують реальне завантаження ваг, KV-кешу, швидкодії або OOM конкретного ПК | Створити `ModelPerformanceProfile`, безпечне скасовуване `ModelCalibrationService` (`src/main/model-calibration.ts`) з пресетами `compact`/`balanced`/`extended`/`performance` |
| Адаптивні параметри й бюджет (`src/main/adaptive-params.ts`, `src/main/task-budget.ts`) | `resolveAdaptiveParams` і `escalateAdaptiveParams` працюють, але початковий бюджет плаский (`16384`), немає планувальника пріоритетів | Можлива конкуренція інтерактивного чату з автономним циклом або консолідацією пам’яті; у `no_progress` адаптивний бюджет не варто нарощувати | Об’єднати `IntelligentResourceController` (`src/main/resource-controller.ts`), `computeInitialTaskBudget`, `no_progress`-запобіжник і `ResourceScheduler` (`src/main/resource-scheduler.ts`) |
| Вибір моделі й блокування (`src/main/runtime.ts`, `src/main/plan-engine.ts`, `src/main/core.ts`, `src/ui/Conversation.tsx`) | У композиторі лише статичний `<span>{props.model}</span>`; у `runtime.ts` читається глобальний `settings.model` | Немає per-chat вибору моделі, немає `ModelExecutionBinding` та захисту від зміни моделі під час виконання, паузи плану чи відновлення | Додати `Chat.model`, `chat-model` IPC/API, атомарне блокування + `ModelExecutionBinding` на `AgentRun` і `ExecutionPlan`, передвідправні попередження Vision |
| Налаштування та UI (`src/ui/Pages.tsx`, `src/ui/App.tsx`, `src/ui/style.scss`) | Плоска сітка `Preferences` змішує щоденні опції з низькорівневими параметрами (`context`, `tokens`, `temperature`, `minContext` тощо) | Перевантажений інтерфейс, час завдання у секундах замість годин/хвилин | Поділити на «Основні», «Система та продуктивність», «Обмеження завдань», «Локальні моделі» й згорнутий блок «Налаштування для розробників» |
| SQLite (`src/main/database.ts`) | Таблиці `preferences`, `records`, `journal`, `vectors`, `image_artifacts`, `image_attachments`, `chat_cleanup`, `memory_index` | Потрібна ідемпотентна міграція профілів обладнання/моделей та legacy-чату/налаштувань без втрати даних | Додати ідемпотентні таблиці `hardware_profiles`/`model_profiles` та безпечну міграцію `settings` зі збереженням усіх наявних записів |
| Test Center (`tools/test-center/server/profiles.ts`) | Завантажує лише `focused-tests.json` та `recommended-tests.json` | Потрібна реєстрація 3 рекомендованих наборів та підтримка режимів порівняння | Розширити `profiles.ts`, `metadata.ts`, `test-metadata.json` і `runner.ts` для 3 машинно-читаних наборів |

## Послідовність 18 етапів стабілізації ресурсів і моделей

| Етап | Статус | Результат |
|---|---|---|
| Етап 1. Аудит наявної архітектури | Виконано | Зафіксовано архітектурні розриви та план 18 етапів. |
| Етап 2. Контракти та виявлення обладнання | Виконано | Розширено `src/contracts.ts`, створено `src/main/hardware.ts` із 64-бітним Windows GPU-зондівником і fallback. |
| Етап 3. Централізована телеметрія обладнання | Виконано | Оновлено `src/main/resources.ts` (`HardwareTelemetryService`, кешування 15с/3с, кільцевий буфер на 60 точок). |
| Етап 4. Інвентар локальних моделей | Виконано | Розширено `src/main/ollama.ts` (`model` override у `complete()`, `/api/version`, MoE), створено `src/main/model-inventory.ts`. |
| Етап 5. Оцінка сумісності моделей | Виконано | Створено `src/main/model-compatibility.ts` (ваги, KV-кеш, VRAM/RAM/CPU offload, українські статуси). |
| Етап 6. Профілі продуктивності моделей | Виконано | Реалізовано `ModelPerformanceProfile`, пресети і виявлення застарілих профілів (`isProfileStale`). |
| Етап 7. Безпечне кероване калібрування | Виконано | Створено `src/main/model-calibration.ts` зі скасуванням, лімітами кроків, OOM-захистом і синтетичними тестами. |
| Етап 8. Інтелектуальний контролер ресурсів | Виконано | Створено `src/main/resource-controller.ts`, інтегровано з `adaptive-params.ts`. |
| Етап 9. Інтеграція адаптивного бюджету | Виконано | Додано `computeInitialTaskBudget` і зупинку росту бюджету при `no_progress` у `task-budget.ts`. |
| Етап 10. Планувальник ресурсів і пріоритети | Виконано | Створено `src/main/resource-scheduler.ts` і пріоритезацію у `runtime.ts` / `core.ts`. |
| Етап 11. Вибір моделі в чаті | Виконано | Per-chat модель у `Chat`, `chat-model` API, приховування embedding-only і перевірка Vision. |
| Етап 12. Блокування моделі та неперервність | Виконано | `ModelExecutionBinding`, атомарне блокування в `runtime.ts` і звірка моделі/digest при відновленні. |
| Етап 13. Спрощення налаштувань | Виконано | Перегруповано `Preferences` у `src/ui/Pages.tsx` (Основні, Система та продуктивність, Обмеження завдань у годинах/хвилинах, Локальні моделі, згорнутий блок розробника зі скиданням). |
| Етап 14. Інтеграція в UI та теми | Виконано | Селектор моделі в `Conversation.tsx`, попередження Vision, індикатори у `ActivityBlock.tsx`/`PlanBlock.tsx`/`App.tsx`, плоский BEM у `style.scss`. |
| Етап 15. Безпечна міграція SQLite | Виконано | Додано `hardware_profiles`, `model_profiles` та ідемпотентну `migrateSettings()` у `database.ts`. |
| Етап 16. Детерміновані, UI E2E та live-тести | Виконано | Додано `tests/unit/resource-management.test.ts`, `tests/e2e/resource-management.spec.ts` та `tests/unit/calibration-live.test.ts`. |
| Етап 17. Інтеграція в Test Center | Виконано | Категорії `resource-management`/`hardware-calibration`/`model-selection`, метадані, `CONTINUUM_RESOURCE_MODE` і 3 рекомендовані набори у `tools/test-center/`. |
| Етап 18. Документація та статична перевірка | Виконано | Оновлено `PROJECT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `README.md`; `tsc`, `test-center:build`, `test-center:registry` і `git diff --check` пройшли без помилок. |

**Детерміноване приймання підтверджено:** `Intelligent Resource Management — Deterministic` (`run-2026-12-06T19-15-19-027Z-5261e6`) — `107/107 passed`; `Hardware & Model Calibration — Live` (`run-2026-12-06T18-55-08-474Z-c9904a`) — `1/1 passed`; `Agent Model Comparison — Automatic Resources` (`run-2026-12-06T18-55-54-348Z-57be99`) — `2/6 passed, 4 failed` (відкриті live-сценарії).

---

# Deterministic Agent Execution Stabilization

## Етап 1 — Аудит наявної архітектури

Початковий стан: гілка `main`, `HEAD d27e76c`, відбиток `sha256:f6f180d8867a58411b80476e239e6272dbb8f3ac82c68601a2cb0272c7534fbd`, прогін `run-2026-12-06T17-39-35-455Z-d5ac28` (2/7 пройдено, 5 невдалих на `qwen3.5:9b`).

| Механізм | Де реалізований | Коли викликається | Які дані використовує | Чому не спрацював у наданих сценаріях | Виправлення без нової системи |
|---|---|---|---|---|---|
| Збереження оригінального завдання | `ExecutionPlan.originalPrompt`, `ContextBudgetManager.buildCompactedContext` (`src/main/context-budget.ts`), `trimMessagesToBudget` | Під час планування, compaction, відновлення плану та короткого циклу (`anchorTask` у `src/main/runtime.ts`) | Текст `originalPrompt`, `requirements`, `checkpoints` | У короткому `AgentRun` якір додавався лише після виклику інструментів або критеріїв; при примусовому стисканні браузерний цикл переставав стискати історію після першого `click`/`screenshot` (`!hasObservedResult`) | Так — зберігати якір і початкову мету в `buildCompactActionContext` та єдиному реєстрі критеріїв |
| Acceptance criteria | `PlanStage.acceptanceCriteria`, `unmetCriteria()` (`src/main/runtime.ts`), `gitCommitIssue` / `planTestIssue` / `requestedFileIssues` (`src/main/plan-engine.ts`) | Після відповіді моделі без tool calls, перед закриттям етапу та при фінальній перевірці | Текст запиту, список `AgentOperation`, `changes`, `modifiedFiles` | Короткі завдання не мали персистентного реєстру критеріїв зі станами/залежностями; `gitCommitIssue` не перевіряв локальні `user.name` і `user.email` у Git-конфігурації (Git A завершився `completed` без локальних `user.name`/`user.email`) | Так — винести єдиний реєстр `ExecutionCriterion[]` у `src/main/execution-criteria.ts` для `AgentRun` та `ExecutionPlan` |
| Фінальна верифікація | `verifyFinalPlan` (`src/main/runtime.ts`), `verifyBrowserCompletion` (`src/main/browser-verification.ts`) | Після завершення всіх етапів `ExecutionPlan` | `originalPrompt`, `modifiedFiles`, вміст файлів, `operations`, `browserCheck` | Завжди виконувала виклик LLM, навіть коли детермінованої перевірки достатньо або критерії вже не виконані (Browser CSS витратив 114 976/120 000 токенів і зупинився перед фінальною перевіркою) | Так — виконувати детерміновану перевірку до LLM і пропускати LLM-аудит, якщо детермінованих доказів достатньо або вони вже вказують на брак вимог |
| Залежності між етапами | `nextReadyStage` і `verifyStageEvidence` (`src/main/plan-engine.ts`), `plan_reopen_stage` (`src/main/runtime.ts`) | При виборі наступного етапу і перевірці завершення етапу | `stage.dependsOn`, `stage.status`, `stage.modifiedFiles`, `stageOps` | `nextReadyStage` перевіряв лише `status === 'completed'`, а `verifyStageEvidence` приймав `workspace_create_directory` як запис без перевірки явно запитаних файлів (`Long-Horizon` перейшов до тестів без `src/parser.js` і зациклився на читанні) | Так — додати `checkStageDependencies` та автоперевідкриття/ремонтний етап у `PlanEngine` |
| Підтвердження результатів інструментів | `executeTool`, `executeBrowserTab` (`src/main/runtime.ts`), `Terminal Service` (`src/main/terminal.ts`), `Workspace Manager` (`src/main/workspaces.ts`) | При кожному tool call та оцінці критеріїв | `AgentOperation`, `FileChange`, `readHashes`, `imageAttachment`, `command` | Не перевірявся фактичний стан локального Git (`git config --local`), а `imageAttachment` не звірявся з поточним профілем/чатом на рівні доказів критерію | Так — додати read-only `probeLocalGitState` та `Store.hasChatAttachment` |
| Виявлення повторних операцій | `plainGitInit` (`src/main/runtime.ts`), `seenStageCalls` і `progress.idleRounds` (`src/main/runtime.ts`) | У короткому циклі й етапах `drivePlan` | Точний JSON аргументів для read-only інструментів, хеш виводу, `idleRounds` | Не відстежував повтори помилок інструментів із незмінним станом (Git C 7 разів викликав `git status` із неіснуючим `cwd`) та не давав списку доступних директорій | Так — впровадити `RepeatedErrorGuard` з прив’язкою до ревізії стану та діагностикою `formatMissingCwdDiagnostic` |
| Резервування токенів | `task-budget.ts`, `context-budget.ts`, `adaptive-params.ts` | Перед кожним викликом моделі у `planCallAllowance` та `boundModelCall` | `budgets.mode`, `maxTaskTokens`, `metrics.totalTokens`, `estimatedPromptTokens` | У режимі `fixed` `allocateTaskBudget` одразу виходив і залишав `finalReserve = 0` (Browser CSS); короткий цикл не резервував бюджет на завершальні обов’язкові операції (Browser actions зупинився на 554 токенах перед `screenshot`) | Так — розраховувати `computeCompletionReserve` для `fixed` і `adaptive`, захищати резерв у `planCallAllowance` та `shortRunCallAllowance` |
| Відновлення після помилки | `executeTool` (`src/main/runtime.ts`), `reconcileInterruptedPlans` (`src/main/runtime.ts`), `inspectRecoveryState` (`src/main/plan-engine.ts`) | При помилках шляхів/патчів та перезапуску застосунку | `WorkspacePathError`, `stale_patch`, контрольні точки SQLite | `WorkspacePathError` не повертав перелік доступних папок простору; втрата файлу попереднього етапу не відкривала його повторно; після перезапуску не зберігався детальний стан `criteria` | Так — розширити діагностику, автоматичний ремонт етапів і збереження `criteria` у плані/контрольних точках |
| Завершення `AgentRun` | `send` (`src/main/runtime.ts`), `ActivityBlock.tsx` | Після завершення циклу, бюджетної зупинки або скасування | `agentRun.status`, `incompleteReason`, `planStatus` | Були лише 4 статуси (`running`, `completed`, `failed`, `cancelled`) без `stopReason` та `planStatus`, що не розрізняло часткове виконання, бюджет, відсутність прогресу, брак дозволу й залежностей | Так — додати `stopReason` та `planStatus` у `AgentRun` і відображення в UI |
| Призупинення `ExecutionPlan` | `pauseForBudget`, `pausePlan`, `resumePlan` (`src/main/runtime.ts`), `PlanBlock.tsx` | При досягненні бюджету, відсутності прогресу або команді користувача | `plan.status`, `checkpoints`, `budgets` | `pauseForBudget` не передавав `stopReason` і в деяких сценаріях не синхронізував статус із `AgentRun` | Так — уніфікувати `stopReason` між `ExecutionPlan` і `AgentRun` |

## Послідовність етапів стабілізації

| Етап | Статус | Результат |
|---|---|---|
| Етап 1. Аудит наявної архітектури | Виконано | Виявлено першопричини всіх 5 невдач у `runtime.ts`, `plan-engine.ts`, `task-budget.ts`, `context-budget.ts` і Test Center. |
| Етап 2. Єдиний реєстр критеріїв виконання | Реалізовано | Контракти `ExecutionCriterion`, `ExecutionStopReason` у `src/contracts.ts`, `src/main/execution-criteria.ts` для `AgentRun` та `ExecutionPlan` (з обходом інформаційних відповідей). |
| Етап 3. Детермінована перевірка доказів | Реалізовано | Перевірка ФС і хешів, read-only `probeLocalGitState` (`user.name`, `user.email`, `HEAD`), команд, браузера та `Store.hasChatAttachment` для ізоляції профілю й чату. |
| Етап 4. Залежності між етапами | Реалізовано | `checkStageDependencies`, `findProducerStageForMissingFile` і `reopenOrInsertRepairStage` у `src/main/plan-engine.ts`, а також заборона вважати `mkdir` створенням файлу в `verifyStageEvidence`. |
| Етап 5. Контроль повторних помилок | Реалізовано | `RepeatedErrorGuard` із ревізією стану, діагностикою `formatMissingCwdDiagnostic` (`workspaceRoot` + `availableDirectories` без прихованого перенаправлення) та обробкою `stale_patch`. |
| Етап 6. Резервування бюджету | Реалізовано | `computeCompletionReserve`, `finalReserve` для `fixed` і `adaptive`, захист резерву перевірки в `planCallAllowance`, `shortRunCallAllowance` та пропуск LLM-верифікації за повної детермінованості. |
| Етап 7. Компактний контекст наступної дії | Реалізовано | `buildCompactedContext` із `unmetCriteria` / `verifiedResults` і `buildCompactActionContext` для коротких циклів (включно з браузером після `click`). |
| Етап 8. Узгоджені стани виконання | Реалізовано | `ExecutionStopReason` і `planStatus` у `AgentRun`, `ExecutionPlan`, `ActivityBlock.tsx` і `PlanBlock.tsx`. |
| Етап 9. Діагностика п'яти сценаріїв | Виконано | Підтверджено обробку Git A, Git C, Long-Horizon, Browser actions та Browser CSS на рівні загальних механізмів без фікстурного хардкоду. |
| Етап 10. Детерміновані автоматизовані тести | Реалізовано | 20 регресійних сценаріїв (+ перевірка ревізії `RepeatedErrorGuard`) у `tests/unit/deterministic-agent-execution.test.ts` без реальної Ollama. |
| Етап 11. Підготовка порівняння моделей | Реалізовано | Параметризація `CONTINUUM_MODEL` у live-тестах, `minContext` та `modelCapabilities` у Test Center, фіксація digest і параметрів моделі у звітах. |
| Етап 12. Рекомендовані набори Test Center | Реалізовано | Набори `Deterministic Agent Execution` (100 перевірок, 0 Ollama) та `Agent Model Comparison` (6 перевірок). |

**Статус: Детерміновано прийнято (`100/100`), порівняльне live-тестування моделей відкрите (`2/6` на `qwen3.5:9b`), локальний коміт відкладено через невідокремлюваність від попередніх незакомічених етапів.**

## Full Regression & Agent Execution Stabilization

| Етап | Стан | Результат |
|---|---|---|
| Діагностика | Виконано | Зіставлено два збережені прогони. Докази для 14 сценаріїв записано у `PROJECT_STATUS.md`. |
| Runtime і браузер | Реалізовано | Перевірка заявлених дій, коміту та файлів, відновлення погодженої мети, бюджет на етапи й фінальну верифікацію, повторний огляд після правок. |
| Сценарії та звітність | Реалізовано | Виправлено E2E-селектори, стабілізовано перевірку доставки, додано діагностичні докази й попередню перевірку залежностей. |
| Статична перевірка | Пройшла | TypeScript, синтаксис, реєстр та Git diff. У реєстрі 136 сценаріїв, у рекомендованому профілі 55. |
| Локальне приймання | Очікує запуску користувачем | Після приймання звірити Run ID, HEAD, початковий і фінальний SHA-256 та статус усіх обов’язкових сценаріїв. Далі окремо доступні Full Regression і практичні бенчмарки. |

## Chat Lifecycle & Memory Retention Management

| Етап | Стан | Результат |
|---|---|---|
| Життєвий цикл чатів | Реалізовано | Меню, група закріплених, архів, експорт Markdown/JSON, три режими видалення |
| Політики й походження | Реалізовано | Чотири політики, незалежні джерела, залежності спогадів, ручний перегляд неоднозначних і старих записів |
| Тимчасові чати й очищення | Реалізовано | Збереження оперативного контексту, терміни, перетворення, журнал перерваного очищення та спільні артефакти |
| Перевірки | Підтверджено | Усі 34 перевірки пройшли в локальному прогоні `run-2026-12-04T22-23-21-636Z-f2789e` |
| Windows-збірка і Git | Архів готовий, Git заблоковано доступом | Run ID, Git HEAD і відбитки звірено. `release/Continuum-win-x64.zip` зібрано з перевіреної Production Build. Запис до `.git` недоступний у поточному сеансі |

**Локальне приймання підтверджено.**

# Adaptive Task Budget & Execution Continuity Stabilization

| Етап | Стан | Підтвердження |
|---|---|---|
| Діагностика оригінального запуску | Виконано | SQLite підтвердила план на чотири етапи, 19 446 на стелі 16 384, окремий чат-запуск і відмову для дозволеного абсолютного шляху. |
| Відновлення та бюджет | Реалізовано | Спільний шлях відновлення для UI і тексту, резерв перед викликом, накопичувані метрики, три режими й редагування жорсткого ліміту активного плану. |
| Простір, профілі та прогрес | Реалізовано | Канонічна перевірка шляхів, прив’язка профілю до завдання та стеку, детермінована оцінка повторних результатів і контрольна точка після зупинки. |
| Автоматизована перевірка | Частково підтверджено | Unit та Web SSE перевіряють бюджет, відновлення та права. Повний live-сценарій і Desktop E2E мають відкриті блокери з PROJECT_STATUS.md. |
| Портативна збірка і Git | Збірка сформована, коміт заблоковано перевірками | Архів release/Continuum-win-x64.zip зібрано штатним сценарієм. Block Puzzle, широка live-перевірка і Desktop E2E лишаються критичними блокерами. |

## Multimodal Vision і браузер чату

Початковий стан 4 грудня 2026 року. Гілка main, HEAD 8d71463, індекс порожній. У робочому дереві є попередні зміни Skills, адаптивних параметрів, Vision і панелі браузера.

| Етап | Статус | Залежності | Файли | Перевірка й критерій | Проблеми |
|---|---|---|---|---|---|
| 1. Персистентні зображення | Реалізовано | SQLite | database.ts, contracts.ts, runtime.ts, ActivityBlock.tsx, vision.test.ts | Тест підтвердив бінарне сховище, дедуплікацію, окремі ID, профільну і чатову ізоляцію та читання старих записів | Старі повідомлення читаються зі старого поля |
| 2. Vision у довгих планах | Реалізовано | 1, checkpoint | runtime.ts, plan-engine.ts, vision.test.ts | Після повторного відкриття SQLite підтверджено поле images в обох етапах і фінальній перевірці з імітацією Ollama. Окремий живий тест підтвердив PNG після перезапуску. Обидва live-сценарії планувальника пройшли повторно | Наскрізні скриншоти потребують Chromium |
| 3. Відновлення вкладок | Реалізовано й підтверджено E2E | BrowserContext, DPAPI | browser.ts, browser-state.ts, core.ts, browser-session.test.ts, browser.spec.ts | Перевірено round-trip Windows DPAPI та відновлення вкладок після перезапуску сервера у реальному Chromium | Відновлюються URL, ID й активна вкладка. Cookies і навігаційний стек не записуються |
| 4. Володіння вкладками | Реалізовано й підтверджено E2E | 3 | browser.ts, runtime.ts, browser-session.test.ts, browser.spec.ts | Перевірено відхилення чужого tabId та ізоляцію контекстів у детермінованому та живому E2E | Короткі завдання мають браузерний контекст на один запуск |
| 5. Ручна панель і браузерні дії агента | Реалізовано й підтверджено E2E | 3–4 | BrowserView.tsx, App.tsx, core.ts, runtime.ts, browser-verification.ts, tests/e2e/browser.spec.ts | `browser.spec.ts` (2/2): ручна панель, 8 дій `browser_tab` моделлю `qwen3.5:9b`, точний результат зі сторінки | — |
| 6. Браузерні дозволи без файлового простору | Реалізовано й підтверджено E2E | 4 | core.ts, runtime.ts, BrowserView.tsx, tests/e2e/browser.spec.ts | Дозвіл і відкликання за походженням сайту перевірено в інтерфейсі та тестах | Потрібен окремий дозвіл для кожного походження |
| 7. Наскрізний frontend-сценарій | Реалізовано й підтверджено E2E | 1–6, qwen3.5:9b | browser-agent-live.spec.ts, browser-verification.ts, plan-engine.ts, scripts/test-desktop.ps1 | `browser-agent-live.spec.ts` успішно запускає сервер, виконує `inspect`, 2+ скриншоти, править CSS і проходить перевірку на 390 і 1280 px | Повторна перевірка `.\scripts\test-desktop.ps1 -BrowserOnly` стабільно 7/7 |
| 8. Регресії та Windows ZIP | Підтверджено та перезібрано | 1–7 | README.md, PROJECT_STATUS.md, release/Continuum-win-x64.zip | `npm run build` (exit 0), unit 51/51 (+5/5 live vision), full E2E 17/17, `-BrowserOnly` 7/7; `release/Continuum-win-x64.zip` зібрано й перевірено SHA-256 | — |
| 9. Git | Готово до локального коміту | Усі обов’язкові перевірки | Індекс і зміни поточного завдання | Усі перевірки пройдені, пробільні помилки відсутні, `git commit` виконується без `git push` і службових артефактів | Без пушу у віддалений репозиторій |
