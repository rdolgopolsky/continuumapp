---
name: frontend-testing-debugging
description: Комплексно відтворюй і усувай UI-регресії, зламані взаємодії, помилки консолі та візуальні дефекти в рендереному веб-застосунку через Playwright та системні перевірки.
compatibility: Continuum browser_inspect, Playwright, npm scripts.
allowed-tools: browser_inspect workspace_read workspace_search workspace_write workspace_apply_patch terminal_run
metadata:
  category: Тестування і QA
  tags: frontend,testing,debugging,ui,regression,playwright
  origin: builtin
  version: "1"
---

# Тестування та налагодження фронтенду

## Робочий цикл

1. **Спочатку перевірте рендер**: запустіть `browser_inspect` на проблемному файлі або локальному сервері, щоб зафіксувати консольні помилки, обрізані елементи або невірні стилі.
2. **Зіставте DOM і код**: перевірте файли розмітки, SCSS та JS у точці збою, не покладаючись лише на припущення.
3. **Точкове виправлення**: виправте корінь проблеми в HTML/SCSS/JS з урахуванням BEM, плоского SCSS і повної відсутності коментарів.
4. **Підтвердіть результат**:
   - Повторно викличте `browser_inspect` на тому самому viewport та додатковому мобільному/десктопному розмірі.
   - Запустіть наявні збірні/тестові команди проєкту (`npm_script` / `terminal_run`), якщо вони є.

Не вважайте роботу завершеною, поки рендерена сторінка та тести фактично не підтвердять виправлення.
