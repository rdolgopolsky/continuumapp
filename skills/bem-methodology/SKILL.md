---
name: bem-methodology
description: Застосовуй сувору методологію BEM для нових і змінених HTML/JSX/Nunjucks/CSS/SCSS-компонентів без копіювання застарілих архітектурних порушень та без коментарів у коді.
compatibility: Continuum Workspace Read/Write та перевірка верстки/стилів.
allowed-tools: workspace_read workspace_search workspace_write workspace_apply_patch browser_inspect
metadata:
  category: Фронтенд і Верстка
  tags: bem,html,css,scss,components,markup
  origin: builtin
  version: "1"
---

# Методологія BEM

## Критичне правило Sass + BEM

- Усі `&__елементи` та `&--модифікатори` у SCSS розміщуйте лише на 1-му рівні безпосередньо всередині `.block`. Якщо потрібно змінити елемент у модифікованій картці, пишіть окремий плоский селектор `.card--featured .card__title` (або `.card__title--featured`), але ніколи не вкладайте `&__` усередину `&--` блоку.
- ЗАБОРОНЕНО додавати будь-які HTML-, CSS-, SCSS- та JS-коментарі в згенеровані файли.

## Принципи та обов’язкові правила

1. Кожен незалежний UI-компонент оформлюється як **Блок** (`.card`, `.product-card`, `.site-header`).
2. Внутрішні структурні частини блоку оформлюються як **Елементи** через подвійне підкреслення: `.product-card__title`, `.product-card__price`, `.product-card__action`. Ніколи не створюйте подвійну вкладеність у назві класу типу `.block__a__b`.
3. Варіації стану, теми чи розміру оформлюються як **Модифікатори** через подвійний дефіс: `.product-card--featured`, `.product-card__action--primary`. Модифікатор завжди використовується разом із базовим класом блоку або елемента.
4. Заборонено стилізувати власні компоненти через структуру DOM (`.card > div > span`, `.card ul li a`), ID-селектори (`#hero`) чи довільні не-BEM класи (`.title`, `.btn-red`, `.left-box`) у новому коді.
5. **Нуль коментарів**: не додавайте жодних HTML-, CSS-, SCSS- чи JS-коментарів у файлах проєкту.
6. Не копіюйте старі порушення BEM із legacy-коду в нові компоненти; виправляйте порушення у зміненій частині без ламання публічних контрактів і JS-хуків.

## Приклад коректної структури

```html
<article class="product-card product-card--featured">
  <h2 class="product-card__title">Назва товару</h2>
  <p class="product-card__price">1299 ₴</p>
  <button class="product-card__button product-card__button--primary" type="button">Купити</button>
</article>
```

## Перевірка перед завершенням

1. Перегляньте кожен атрибут `class` у створеній або зміненій розмітці: усі власні класи мають відповідати схемі `block`, `block__element` або `block--modifier`.
2. Переконайтеся, що відповідні селектори в SCSS/CSS використовують суфікси `&__` і `&--` або плоскі класи `.block__element`.
3. Перевірте відсутність коментарів у змінених файлах.

Додатковий чекліст доступний у `references/checklist.md`.
