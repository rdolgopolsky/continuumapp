---
name: javascript-debugger
description: Діагностуй і виправляй першопричини помилок виконання, зламаних подій, проблем таймінгу, замикань і життєвого циклу в JavaScript ES-модулях та DOM-логіці.
compatibility: Continuum Workspace Read/Write, Node.js, browser_inspect.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run browser_inspect
metadata:
  category: JavaScript і Налагодження
  tags: javascript,debug,runtime,events,lifecycle,bugfix
  origin: builtin
  version: "1"
---

# Налагодження JavaScript

## Методологія пошуку першопричини

1. **Відтворіть і локалізуйте збій**: перегляньте текст винятку, консольні помилки браузера (`browser_inspect`) або результат тесту (`terminal_run`) замість вгадування.
2. **Перевірте типові першопричини**:
   - Скрипт виконується до `DOMContentLoaded` або посилається на елемент, якого ще немає в DOM.
   - Слухач навішений напряму на динамічно створені елементи замість делегування подій.
   - Застарілі посилання після перерендеру, витоки слухачів або відсутній `AbortController`.
   - Помилковий порядок `async/await`, невідловлені проміси, `null`/`undefined` у доступі до властивостей.
   - Конфлікт класів чи `data-*` атрибутів між JS і HTML/SCSS.
3. **Виправляйте корінь проблеми, а не симптом**: не маскуйте помилку порожніми `try/catch` без обробки; усувайте саму некоректну умову або стан.
4. **Нуль коментарів**: не залишайте відлагоджувальних `console.log` чи коментарів у фінальному JS.

## Верифікація виправлення

1. Проженіть `node --check <file>` або наявні юніт-тести.
2. Переконайтеся через `browser_inspect` або інтеграційний тест, що консольні помилки зникли й взаємодія працює.
