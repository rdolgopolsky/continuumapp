---
name: responsive-qa
description: Перевіряй і виправляй адаптивність інтерфейсу на мобільних, планшетних і десктопних брейкпоїнтах, усуваючи горизонтальне переповнення, обрізання тексту та зламані взаємодії.
compatibility: Continuum browser_tab / browser_inspect (Playwright Chromium) та редагування SCSS/HTML.
allowed-tools: workspace_read workspace_write workspace_apply_patch browser_tab browser_inspect
metadata:
  category: Тестування і QA
  tags: responsive,mobile,breakpoints,overflow,qa,layout
  origin: builtin
  version: "1"
---

# Адаптивний QA (Responsive QA)

## Методологія перевірки

1. Якщо сторінка відкривається за дозволеним URL у чаті — використовуйте **`browser_tab`** (`go`, `viewport`, `inspect`, `screenshot`, `reload`). Якщо потрібно перевірити статичний HTML-файл без живого сервера — використовуйте `browser_inspect`. Протестуйте макет на потрібних ширинах (або щонайменше `375x812`, `768x1024`, `1440x900`).
2. Перевірте у фактичній відповіді інструмента:
   - `horizontalOverflow === false` (`documentWidth <= viewportWidth`).
   - Видимість ключових елементів (`bounds` / `boundingBox !== null`, `width > 0`, `height > 0`).
   - Фактичні `styles` / `computedStyles` (`width`, `maxWidth`, `boxSizing`, `display`, `alignItems`, `flexDirection`).
3. Виправляйте переповнення через правильний flex/grid (`min-width: 0`, `flex-wrap: wrap`, `max-width: 100%`, `box-sizing: border-box`) замість сліпого `overflow: hidden` по всій сторінці.
4. Переконайтеся, що нові адаптивні правила в SCSS оформлені всередині свого BEM-блоку та не містять коментарів.

## Критерій завершення

Усі цільові брейкпоїнти після правки повторно перевірено (`reload` + `inspect` / `screenshot`) без `horizontalOverflow`, із коректними розмірами ключових елементів та без консольних помилок.
