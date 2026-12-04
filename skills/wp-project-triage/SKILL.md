---
name: wp-project-triage
description: Проводь детерміновану інспекцію WordPress-проєкту (тема, блок-тема, плагін, Gutenberg, композиція асетів, composer/npm скрипти) без зміни файлів перед початком роботи.
compatibility: Continuum Workspace Read/Search.
allowed-tools: workspace_list workspace_read workspace_search
metadata:
  category: WordPress
  tags: wordpress,wp,triage,theme,plugin,inspection
  origin: builtin
  version: "1"
---

# Тріаж WordPress-проєкту

## Послідовність інспекції

1. Визначте тип проєкту у корені (`workspace_list`): тема (`style.css` + `functions.php`), блок-тема (`theme.json` + `templates/`), плагін (`*.php` з `Plugin Name:`) чи повний сайт (`wp-content/`).
2. Перевірте інструментарій збірки та тестів (`package.json`, `composer.json`, `webpack.config.*`, `gulpfile.*`, `phpunit.xml*`).
3. Проаналізуйте підключення скриптів і стилів (`wp_enqueue_style`, `wp_enqueue_script`, `block.json`), маршрути REST/AJAX та обробники форм.
4. Підготуйте стислу структурну мапу: точка входу, шаблони, стилі/скрипти, команди збірки та ризикові залежності перед внесенням правок.

## Критерії завершення

Не починайте редагування, поки не зафіксовано реальні шляхи файлів, схему збірки асетів та наявні тестові команди.
