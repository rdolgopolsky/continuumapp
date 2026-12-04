---
name: vanilla-javascript
description: Пиши чистий сучасний vanilla JavaScript (ES2022+) для браузерних компонентів, DOM-інтерактивності та модулів без сторонніх залежностей, без глобального сміття і без коментарів.
compatibility: Continuum Workspace Read/Write, Node.js перевірка синтаксису.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run browser_inspect
metadata:
  category: JavaScript і Налагодження
  tags: vanilla-js,javascript,esmodule,dom,events,browser
  origin: builtin
  version: "1"
---

# Сучасний Vanilla JavaScript

## Обов’язкові практики

1. Використовуйте лише `const` та `let` (жодного `var`), стрілкові або чисті іменовані функції, ранні повернення (`early return`) та декомпозицію на невеликі однозадачні функції.
2. **Безпечний DOM**:
   - Для користувацьких або модельних даних використовуйте `textContent` замість `innerHTML`, щоб виключити XSS.
   - Застосовуйте делегування подій (`container.addEventListener('click', ...)`) і `event.target.closest(...)` для списків/карток.
   - Керуйте життєвим циклом слухачів через `AbortController` для ініціалізації/очищення компонентів.
3. **Доступність інтеракції**: кнопки використовують `<button type="button">` з підтримкою клавіатури, коректних `aria-expanded` / `aria-pressed` станів.
4. **Нуль коментарів і нуль зайвих бібліотек**: не пишіть коментарів `//` чи `/* */` та не додавайте jQuery чи зовнішніх утиліт там, де достатньо нативного DOM API.

## Перевірка

1. Запустіть `node --check` для кожного зміненого `.js`/`.mjs` файлу.
2. Перевірте відсутність коментарів та коректність роботи сценаріїв (клік, стан, перемальовування).
