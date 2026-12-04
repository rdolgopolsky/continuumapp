---
name: gsap-animation
description: Створюй і оптимізуй продуктивні анімації GSAP та ScrollTrigger (gsap.context, GPU-властивості transform/opacity, prefers-reduced-motion, безпечне очищення) без коментарів у коді.
compatibility: Continuum Workspace Read/Write та browser_inspect.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run browser_inspect
metadata:
  category: Фронтенд і Верстка
  tags: gsap,animation,scrolltrigger,performance,motion,javascript
  origin: builtin
  version: "1"
---

# Анімації GSAP

## Правила продуктивності та надійності

1. **Лише композитні властивості**: анімуйте `x`, `y`, `scale`, `rotation`, `opacity` (`transform`/`opacity`) замість `top`, `left`, `width`, `height`, щоб уникнути layout thrashing.
2. **Контекст і очищення**: обгортайте ініціалізацію в `gsap.context(() => { ... }, container)` або зберігайте посилання на `ScrollTrigger` для коректного `revert()`/`kill()` при перемонтуванні.
3. **Доступність руху**: перевіряйте `window.matchMedia('(prefers-reduced-motion: reduce)')` — при увімкненому режимі зменшення руху відображайте фінальний стан миттєво без тривалих рухів.
4. **Не ламайте початкову доступність DOM**: якщо JS/GSAP затримується, критичний контент не повинен залишатися назавжди з `opacity: 0` без fallback.
5. **Нуль коментарів**: без `//` та `/* */` у JS і SCSS.

## Перевірка

1. `node --check` для JS-модуля.
2. Перевірка через `browser_inspect` відсутності консольних помилок та видимості елементів після рендеру.
