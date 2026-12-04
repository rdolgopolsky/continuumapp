---
name: scss-architecture
description: Підтримуй чисту плоску архітектуру SCSS/CSS за BEM без зайвої вкладеності, без каскадних перевизначень і без коментарів, зберігаючи існуючі змінні, шари та модулі.
compatibility: Continuum Workspace Read/Write; за потреби збірка sass або перевірка через browser_inspect.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch terminal_run browser_inspect
metadata:
  category: Фронтенд і Верстка
  tags: scss,sass,css,bem,cascade,tokens,nesting
  origin: builtin
  version: "1"
---

# Архітектура SCSS

## Суворі правила написання SCSS

1. **Плоский BEM без зайвої вкладеності**:
   - Під кореневим блоком `.card` дозволено вкладати лише прямі суфікси BEM (`&__title`, `&__action`, `&--featured`), псевдокласи (`&:hover`, `&:focus-visible`) та `@media` / `@container` запити.
   - Усі `&__` та `&--` є рівноправними сусідами на 1-му рівні під `.card`. Для стилізації елемента у модифікованому стані пишіть `.card--featured .card__title` або `.card__title--featured`, але ніколи не вкладайте `&__` всередину `&--`.
   - Заборонено вкладати дочірні селектори або теги глибше (`> div`, `ul li a`, `.wrapper .inner .item`).
2. **Не копіюйте legacy-порушення**: якщо старий файл має глибоку вкладеність, ID-селектори чи `!important`, не повторюйте їх у нових правилах.
3. **Каскад і специфічність**:
   - Тримайте специфічність мінімальною (одиночні BEM-класи).
   - Не використовуйте `!important` для маскування конфлікту шарів чи неправильного порядку імпортів; з’ясуйте, який саме правило перемагає.
   - Використовуйте наявні CSS-токени (`var(--...)`) та змінні проєкту, не дублюйте магічні кольори чи відступи.
4. **Нуль коментарів**: не додавайте жодних SCSS- або CSS-коментарів.

## Коректний зразок

```scss
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border-radius: 12px;

  &__title {
    margin: 0;
    font-size: 1.125rem;
    font-weight: 600;
  }

  &--featured {
    border: 1px solid #38bdf8;
  }

  @media (max-width: 640px) {
    padding: 12px;
  }
}
```

## Критерії перевірки

1. Глибина вкладеності селекторів не перевищує суфікси `&__` / `&--` та медіа-запити.
2. Відсутні селектори типу `.block > div`, `#id`, `!important` (крім вимушених утиліт) і коментарі `//` чи `/* */`.
3. Після змін перевірте компільований CSS або фактичний вигляд через `browser_inspect`.

Деталі винятків (наприклад, rich-text або сторонні форми) наведені в `references/nesting-rules.md`.
