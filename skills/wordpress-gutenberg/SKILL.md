---
name: wordpress-gutenberg
description: Розробляй і підтримуй кастомні блоки Gutenberg та блок-теми WordPress (block.json, theme.json, render.php, editor/view скрипти, плоский BEM SCSS без коментарів).
compatibility: Continuum Workspace Read/Write, npm build, browser_inspect.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run browser_inspect
metadata:
  category: WordPress
  tags: wordpress,gutenberg,blocks,block-json,theme-json,bem
  origin: builtin
  version: "1"
---

# WordPress та Блоки Gutenberg

## Архітектурні стандарти

1. **Маніфест `block.json`**: кожен блок описується в `block.json` (`apiVersion: 3`, `name`, `attributes`, `supports`, `editorScript`, `style`, `viewScript`, `render`).
2. **Розмітка і стилі**:
   - У `render.php` та `edit.js` використовуйте `get_block_wrapper_attributes` / `useBlockProps` і строгі BEM-класи власного блоку.
   - Стилі `style.scss` і `editor.scss` пишіть за плоским BEM без зайвої вкладеності та без коментарів.
   - Усі виводи в PHP мають екрануватися (`esc_html`, `esc_attr`, `esc_url`, `wp_kses_post`).
3. **Глобальні токени**: синхронізуйте палітру, типографіку та відступи з `theme.json`, а не дублюйте їх жорстко в стилях блоку.

## Перевірка

1. Перевірте валідність JSON (`block.json`, `theme.json`) та збірку скриптів/стилів (`npm run build`).
2. Перевірте відсутність коментарів у JS/SCSS та безпечне екранування у PHP-рендері.
