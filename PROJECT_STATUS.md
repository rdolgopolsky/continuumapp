# Стан Continuum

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

