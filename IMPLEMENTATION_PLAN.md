# План реалізації Continuum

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
