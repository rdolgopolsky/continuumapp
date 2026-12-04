---
name: accessibility-audit
description: Проводь аудит і виправлення доступності (WCAG 2.1 AA): семантичний HTML, навігація з клавіатури, видимий focus-visible, ARIA-атрибути та контрастність без погіршення дизайну.
compatibility: Continuum Workspace Read/Write та browser_inspect.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch browser_inspect
metadata:
  category: Тестування і QA
  tags: accessibility,a11y,wcag,aria,keyboard,focus
  origin: builtin
  version: "1"
---

# Аудит доступності (Accessibility)

## Контрольні вимоги WCAG 2.1 AA

1. **Семантика**: використовуйте нативні `<button>`, `<a href>`, `<nav>`, `<main>`, `<header>`, `<h1>`..`<h3>` у логічній ієрархії замість клікабельних `<div>` чи `<span>`.
2. **Клавіатура та фокус**:
   - Кожен інтерактивний елемент має бути досяжним через `Tab`, активуватися `Enter`/`Space` і мати видимий стиль `:focus-visible`.
   - Модальні вікна або розкривні меню керують `aria-expanded`, `aria-controls` і коректно повертають фокус при закритті.
3. **Текстові альтернативи та мітки**: `<img>` мають змістовний `alt` (або `alt=""` для декоративних), поля форм пов’язані з `<label for="...">`, іконкові кнопки мають `aria-label`.
4. **Дотримання BEM/SCSS без коментарів**: стилі станів фокусу додавайте в межах відповідного BEM-блоку.

## Перевірка

Перевірте DOM-структуру та атрибути через `browser_inspect` (наявність ролей, видимі розміри елементів, відсутність порожніх інтерактивних елементів).
