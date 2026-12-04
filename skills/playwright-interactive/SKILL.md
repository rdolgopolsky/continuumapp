---
name: playwright-interactive
description: Проводь ітеративну діагностику рендереного DOM, computed CSS стилів, геометрії boundingBox та консольних помилок у реальному Chromium через browser_inspect і Playwright.
compatibility: Continuum browser_tab (живі вкладки чату для дозволених сайтів), browser_inspect (вбудований headless Chromium) або Playwright CLI проєкту.
allowed-tools: browser_tab browser_inspect workspace_read workspace_write workspace_apply_patch terminal_run
metadata:
  category: Тестування і QA
  tags: playwright,chromium,browser,css,dom,diagnostics
  origin: builtin
  version: "1"
---

# Діагностика через Playwright (Continuum)

## Інструменти в Continuum

У середовищі Continuum замість застарілого `js_repl` використовуйте:
- **`browser_tab`** — коли в чаті дозволено локальний або мережевий URL (`go`, `new-tab`, `switch`, `viewport`, `inspect`, `click`, `scroll`, `reload`, `screenshot`).
- **`browser_inspect`** — коли потрібно оглянути локальний HTML-файл у просторі без живого сервера або активну вкладку (`currentTab: true`).

## Порядок діагностики CSS і верстки

1. **Прочитайте вихідні HTML/SCSS/CSS** файли, щоб знати селектори цільових компонентів.
2. **Виконайте інспекцію реального рендеру**:
   - для живого URL у сесії чату викличте `browser_tab` (`action: "go"`, `action: "viewport"`, `action: "inspect"` зі `selector`, та `action: "screenshot"` якщо потрібно);
   - для статичного HTML-файлу викличте `browser_inspect`, передавши `file`, список `selectors` і за потреби `viewportWidth` / `viewportHeight`.
3. **Проаналізуйте фактичні дані Chromium**:
   - `horizontalOverflow` та порівняння `documentWidth` з `viewportWidth`;
   - `bounds` / `boundingBox` (`x`, `y`, `width`, `height`);
   - `styles` / `computedStyles` елемента і його `parent` (`display`, `position`, `width`, `height`, `overflow`, `overflowX`, `flexDirection`, `alignItems`, `justifyContent`, `visibility`, `opacity`, `zIndex`);
   - `consoleErrors` та `pageErrors`.
4. **Виправте першопричину** у CSS/SCSS/HTML/JS без коментарів і з дотриманням BEM.
5. **Повторіть `browser_tab` (`reload`, `viewport`, `inspect`, `screenshot`) або `browser_inspect` після редагування**, щоб підтвердити фактичне усунення проблеми.

Див. деталі інспекції CSS у `references/css-diagnostics.md`.
