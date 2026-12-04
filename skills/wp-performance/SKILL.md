---
name: wp-performance
description: Діагностуй і покращуй продуктивність WordPress-сайтів і тем (оптимізація запитів, autoloaded options, кешування, cron, завантаження скриптів і стилів) із вимірюваною перевіркою.
compatibility: Continuum Workspace Read/Write та інструменти аналізу проєкту.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run
metadata:
  category: WordPress
  tags: wordpress,performance,caching,queries,assets,optimization
  origin: builtin
  version: "1"
---

# Продуктивність WordPress

## Фокус аудиту

1. **Завантаження асетів**: перевірте `wp_enqueue_script` / `wp_enqueue_style` — зайві глобальні скрипти мають підключатися умовно лише на потрібних сторінках або блоках; використовуйте стратегію `defer`/`async` там, де це безпечно.
2. **Запити до БД та цикли**: уникайте `WP_Query` без ліміту (`posts_per_page => -1` або без `no_found_rows => true` для непагінованих вибірок) та N+1 мета-запитів (`update_meta_cache`).
3. **Опції та кеш**: перегляньте `update_option(..., ..., false)` для великих даних, що не потрібні на кожному запиті (`autoload`), і використовуйте `wp_cache_get` / transients із чіткою інвалідацією.
4. **Збереження поведінки**: оптимізації не повинні ламати хуки, розмітку, BEM-класи чи сумісність із плагінами.

## Верифікація

Зафіксуйте конкретні зміни в точках підключення/запитах, перевірте синтаксис PHP/JS і збірку асетів після правок.
