# Діагностика CSS у Chromium

- Невидимий елемент: перевірте у `computedStyles` поля `display`, `visibility`, `opacity`, `width`, `height` та `boundingBox === null`.
- Горизонтальний скрол на сторінці: перевірте `horizontalOverflow: true` і знайдіть через `selectors` дочірній блок із фіксованою шириною (`width` > `viewportWidth`), `white-space: nowrap` або flex-елемент без `min-width: 0`.
- Порушене вирівнювання: перевірте `display`, `flexDirection`, `alignItems`, `justifyContent`, `gridTemplateColumns`, `margin`, `padding`.
- Накладання/перекриття: порівняйте `boundingBox` сусідніх елементів та `position` / `zIndex`.
