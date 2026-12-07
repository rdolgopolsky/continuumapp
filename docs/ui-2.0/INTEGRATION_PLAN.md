# План майбутньої інтеграції Continuum UI 2.0 (Phase 2+)

Цей документ описує поетапну інтеграцію затвердженого прототипу `tools/ui-prototype/` у production-інтерфейс `src/ui/` **лише після явного візуального затвердження користувачем**. На етапі Phase 1 жодних змін у production-коді не виконується.

## Загальні правила інтеграції

1. Не змінювати ядро виконання (`src/main/runtime.ts`, `plan-engine.ts`, `memory.ts`, `resource-scheduler.ts`, `ollama.ts`, `database.ts`, `projects.ts`).
2. Зберегти всі IPC-перевірки в main process, context isolation, sandbox і CSP (`index.html`).
3. Переносити UI-компоненти пошарово, зберігаючи зворотну сумісність із наявними E2E і unit-тестами або оновлюючи лише селектори без послаблення assertions.

## Поетапна послідовність інтеграції

### Етап 2.1 — Токени та базові примітиви (`src/ui/styles/`, `src/ui/components/`)
- Перенести `tokens.scss`, `base.scss`, `components.scss` у `src/ui/styles/` під окремим namespace або замінити `src/ui/style.scss` на модульну плоску BEM-архітектуру.
- Замінити `OverlayMenu.tsx` та `controls.tsx` уніфікованими примітивами `Button`, `Input`, `Overlay`, `Dialog`, `Splitter`, `Tabs`, `TreeItem`, `Toast`.
- Перевірити дотримання CSP (`style-src 'self' 'unsafe-inline'`, `worker-src 'self' blob:`) у production Electron та Web режимах.

### Етап 2.2 — Application Shell і навігація
- Інтегрувати `AppShell`, `Sidebar`, `ChatHeader` і `StatusBar` у `src/ui/App.tsx`.
- Підключити збереження ширини панелей (`rightPreferredWidth`, `sidebarWidth`, `terminalHeight`) до наявних `api.setPreference` / `localStorage` ключів профілю.
- Підключити контекстні меню проєктів та чатів до `api.createChat`, `api.updateChat`, `api.deleteChat`, `api.exportChat`.

### Етап 2.3 — Діалог, Activity та Message Composer
- Оновити `Conversation.tsx`, `ActivityBlock.tsx`, `PlanBlock.tsx`, `ModelSelector.tsx` до візуальної мови UI 2.0.
- Підключити реальні потоки `api.onStream`, `api.onActivity`, `api.onPlan`, `ModelExecutionBinding` та миттєве відкликання дозволів `api.chatPermissions`.
- Прибрати дублюючі індикатори, залишивши технічні параметри inference у розгорнутих деталях `ActivityBlock` / `PlanBlock`.

### Етап 2.4 — Права робоча область IDE та нижній термінал
- Замінити `WorkspaceInspector.tsx` і `WorkspaceFiles.tsx` на `RightWorkspace` (`FileExplorer`, `CodeEditor`, `DiffViewer`, `BrowserWorkspace`, `ActivityPanel`, `ResourcesPanel`).
- Підключити реальні `api.chatTree`, `api.chatFile`, `api.saveChatFile` (з SHA-256 перевіркою та захистом автозбереження при демонтажі/втраті фокуса), `api.gitChanges`, `api.agentFileReview`, `api.browser`.
- Оновити `TerminalPanel.tsx` до нового 34 px toolbar, `Splitter` замість `<input type="range">` та контекстного меню вкладки, зберігши реальний `ManualTerminalService` (ConPTY) в Electron і відповідне пояснення у Web.

### Етап 2.5 — Діалоги та другорядні екрани
- Замінити `ProjectView.tsx` і `CreateProjectDialog` на компактний `ProjectSettingsDialog` із реальним `api.pickFolderPreview`, `api.createProject`, `api.updateProject`, `api.deleteProject`.
- Перевести `Inbox`, `Tasks`, `MemoryPage`, `SkillsPage`, `Autonomy`, `Experiment`, `ActivityLog` та `Preferences` (на 7-категорійний `SettingsLayout` / `SettingsScreen` із Phase 1.1: `Загальні`, `Моделі та продуктивність`, `Пам’ять`, `Автономність`, `Робоче середовище`, `Безпека`, `Для розробників`) на макети UI 2.0 без видалення жодного параметра `settingsSchema`.
- Підключити `SettingsScreen` до реальних `api.settings`, `api.refreshHardware`, `api.refreshModels`, `api.calibrateModel`, `api.cancelCalibration`, `api.resetDeveloper` та `api.auditLegacyWorkspaces`, прибравши кнопку «Скинути демо-налаштування» (яка вже винесена у `DemoScenarioController`).

### Етап 2.6 — Верифікація перед випуском
- Виконати повний прогін `Workspace Architecture — Deterministic`, `Integrated Development Environment — Deterministic`, `Integrated Terminal — Windows Live`, `Hybrid UI/UX — Deterministic` та `Visual Acceptance` через Continuum Test Center.
