---
name: webpack-gulp-maintainer
description: Діагностуй і підтримуй збірки Webpack 5, Gulp 4, npm-скрипти, компіляцію SCSS/JS і доставку асетів без порушення наявної конфігурації.
compatibility: Continuum Workspace Read/Write та npm/npx/node у дозволеному просторі.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run npm_script
metadata:
  category: Збірка та Інфраструктура
  tags: webpack,gulp,build,npm,scss,assets,bundler
  origin: builtin
  version: "1"
---

# Супровід Webpack 5 та Gulp 4

## Порядок діагностики збірки

1. **Прочитайте конфігурацію**: спочатку огляньте `package.json` (`scripts`, `dependencies`, `devDependencies`), `webpack.config.*`, `gulpfile.*`, `.browserslistrc` і вхідні точки асетів.
2. **Локалізуйте збій**: запустіть потрібний build-скрипт (`npm_script`) і зафіксуйте точне повідомлення компілятора або плагіна (Sass `@use/@import`, невірний entry path, відсутній loader).
3. **Зберігайте сумісність**:
   - Не мігруйте робочий Webpack/Gulp пайплайн на інший збирач без прямого запиту користувача.
   - Не ламайте вихідні шляхи (`dist/`, `build/`, маніфести асетів), на які покладаються HTML/PHP-шаблони.
   - Не залишайте коментарів у конфігах та JS/SCSS файлах.
4. **Верифікація**: після змін запустіть production build (`npm run build` або цільовий task) і переконайтеся, що артефакти збірки фактично згенеровані.
