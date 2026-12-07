# План інтеграції Continuum UI 2.0 (Phase 2 та Phase 3)

Цей документ описує поетапну інтеграцію затвердженого прототипу `tools/ui-prototype/` у production-інтерфейс `src/ui/`. На етапі **Phase 2** виконано інтеграцію основного інтерфейсу (Core UI); повне перепроєктування другорядних екранів винесено у **Phase 3**.

## Загальні правила інтеграції

1. Не змінювати ядро виконання (`src/main/runtime.ts`, `plan-engine.ts`, `memory.ts`, `resource-scheduler.ts`, `ollama.ts`, `database.ts`, `projects.ts`).
2. Зберегти всі IPC-перевірки в main process, context isolation, sandbox і CSP (`index.html`).
3. Переносити UI-компоненти пошарово, зберігаючи зворотну сумісність із наявними E2E і unit-тестами або оновлюючи лише селектори без послаблення assertions.

## Статус етапів

### Етап 2.1 — Спільні токени та базові примітиви (`shared/ui/`, `src/ui/styles/`) — Виконано (Phase 2)
- Винесено `tokens.scss`, `base.scss`, `components.scss`, `layout.scss`, `chat.scss`, `workspace.scss`, `screens.scss`, `settings.scss` до `shared/ui/styles/` та підключено до production (`src/ui/styles/index.scss` + `legacy.scss`) і прототипу (`tools/ui-prototype/src/styles/index.scss`).
- Уніфіковано примітиви `Button`, `Input`, `Overlay` (`OverlayPopover`, `ContextMenu`, `Dialog`, `Tooltip`), `Tabs`, `TreeItem`, `ListItem`, `Feedback`, `Controls`, `Splitter`, `Breadcrumbs`, `ScrollPanel` у `shared/ui/components/`.

### Етап 2.2 — Application Shell і навігація — Виконано (Phase 2)
- Інтегровано `AppShell` (`.c2-shell.shell`), `Sidebar`, `ChatHeader`, `StatusBar` та 4 `Splitter` (ліва панель, права панель, термінал, внутрішній спліттер Explorer/Editor) у `src/ui/App.tsx`, `src/ui/ChatLifecycle.tsx` і `src/ui/components/StatusBar.tsx` з нулем `<input type="range">`.

### Етап 2.3 — Діалог, Activity та Message Composer — Виконано (Phase 2)
- Оновлено `Conversation.tsx` (включно зі smart auto-scroll + кнопкою «Донизу»), `ModelSelector.tsx`, `ChatSettingsPopover.tsx`, `ActivityBlock.tsx` і `PlanBlock.tsx` із підключеними реальними потоками та миттєвим відкликанням дозволів.

### Етап 2.4 — Права робоча область IDE та нижній термінал — Виконано (Phase 2)
- Оновлено `WorkspaceInspector.tsx`, `WorkspaceFiles.tsx`, `Editor.tsx`, `BrowserView.tsx` і `TerminalPanel.tsx` із реальним ConPTY PowerShell, `F2`/`Delete` `Dialog`, ПКМ `ContextMenu`, side-by-side дерево+редактор при `>=580 px`, SHA-256 конфліктами і Git/Agent Diff.

### Етап 2.5 — Другорядні екрани та розширений редизайн налаштувань — Перенесено в Phase 3
- Поточні `Pages.tsx` (`Preferences`, `Inbox`, `Tasks`, `MemoryPage`, `Autonomy`, `Experiment`), `SkillsPage.tsx`, `WorkspaceView.tsx` і `ProjectView.tsx` повністю збережені та функціонують усередині нового `AppShell` через сумісний шар `src/ui/styles/legacy.scss` без регресій. Повне переведення глобальних налаштувань на 7 категорій і master-detail вторинних екранів планується у Phase 3.

### Етап 2.6 — Верифікація та приймання Phase 2 — Завершено та прийнято (Phase 2)
- Усі 3 набори Test Center пройдені на актуальному відбитку `sha256:a014d92b9952c6d3a5718085577d413d3b502e03f643a1ef6f4bfd81b844ab1c` (`HEAD: c369309`, без `failed`/`skipped`/`blocked`/`timeout`/`cancelled`):
  - `Continuum UI 2.0 — Core Integration Deterministic` (`run-2026-12-07T21-48-25-832Z-76f642`): **17/17 passed**;
  - `Continuum UI 2.0 — Windows Native Integration` (`run-2026-12-07T21-49-20-278Z-345f81`): **3/3 passed**;
  - `Continuum UI 2.0 — Visual Parity` (`run-2026-12-07T21-50-12-356Z-eb9ffd`): **2/2 passed**.
- Ручне приймання користувача: **22/22** (візуальна відповідність 5/5, чати та проєкти 5/5, робочі інструменти 7/7, робота агента 5/5).
- Відомі обмеження: другорядні екрани та глобальні налаштування працюють у legacy-розмітці (`legacy.scss`), на екранах поза чатом права панель і дубль «Налаштування» в підвалі сайдбара потребують уніфікації у **Phase 3 — Secondary Screens Integration**; попередні невирішені live-сценарії не закриті.
- Наступний етап: **Continuum UI 2.0 — Phase 3: Secondary Screens Integration**.
