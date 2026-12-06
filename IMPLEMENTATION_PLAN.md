# План реалізації Continuum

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
