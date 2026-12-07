import type { BrowserTab } from '../state/types';

export interface BrowserFixturePage {
  key: 'arcade' | 'tokens' | 'docs';
  title: string;
  url: string;
  html: string;
}

export const BROWSER_FIXTURE_PAGES: Record<'arcade' | 'tokens' | 'docs', BrowserFixturePage> = {
  arcade: {
    key: 'arcade',
    title: 'Continuum Arcade — Dev Preview (Fixture)',
    url: 'http://127.0.0.1:5173/arcade-preview',
    html: `<!doctype html>
<html lang="uk">
  <head>
    <meta charset="utf-8">
    <style>
      body { margin: 0; font-family: "Segoe UI", sans-serif; background: #141621; color: #eef0fb; padding: 24px; }
      .card { background: #1d2030; border: 1px solid #30344b; border-radius: 12px; padding: 20px; max-width: 560px; }
      .tag { display: inline-block; padding: 4px 10px; border-radius: 999px; background: rgba(169,154,250,.18); color: #cbbfff; font-size: 12px; }
      .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 16px; }
      .stat { background: #171925; border-radius: 8px; padding: 12px; }
      .stat strong { display: block; font-size: 20px; color: #a99afa; }
    </style>
  </head>
  <body>
    <div class="card">
      <span class="tag">Локальний HTML Fixture</span>
      <h2>Continuum Arcade — Ігровий цикл</h2>
      <p>Демонстраційна сторінка для перевірки браузера без зовнішніх мережевих запитів.</p>
      <div class="grid">
        <div class="stat"><span>FPS</span><strong>60</strong></div>
        <div class="stat"><span>Сутність</span><strong>Player</strong></div>
        <div class="stat"><span>Комбо</span><strong>x4</strong></div>
      </div>
    </div>
  </body>
</html>`,
  },
  tokens: {
    key: 'tokens',
    title: 'UI 2.0 Токени — Локальний перегляд',
    url: 'http://127.0.0.1:5173/design-tokens',
    html: `<!doctype html>
<html lang="uk">
  <head>
    <meta charset="utf-8">
    <style>
      body { margin: 0; font-family: "Segoe UI", sans-serif; background: #f7f7fb; color: #1e1e30; padding: 24px; }
      .row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
      .chip { padding: 8px 14px; border-radius: 8px; background: #7655d3; color: #fff; font-weight: 600; }
      .chip-soft { padding: 8px 14px; border-radius: 8px; background: #ebe7fa; color: #5a38b5; }
    </style>
  </head>
  <body>
    <h2>Палітра Continuum UI 2.0 (Fixture)</h2>
    <p>Збереження стану вкладки браузера при перемиканні до редактора.</p>
    <div class="row">
      <span class="chip">Фірмовий акцент</span>
      <span class="chip-soft">Вибрана поверхня</span>
    </div>
  </body>
</html>`,
  },
  docs: {
    key: 'docs',
    title: 'Локальна довідка API',
    url: 'http://127.0.0.1:5173/local-docs',
    html: `<!doctype html>
<html lang="uk">
  <head>
    <meta charset="utf-8">
    <style>
      body { margin: 0; font-family: "Segoe UI", sans-serif; background: #151722; color: #e9ebf7; padding: 24px; }
      code { background: #232638; padding: 2px 6px; border-radius: 4px; color: #c8bdff; }
    </style>
  </head>
  <body>
    <h2>Контракти Continuum (Fixture)</h2>
    <p>Локальний перегляд без реальної браузерної сесії користувача.</p>
    <p>Метод: <code>PlayerController.update(deltaSec, moveAxis)</code></p>
  </body>
</html>`,
  },
};

export function createInitialBrowserTabs(): BrowserTab[] {
  return [
    {
      id: 'btab-1',
      title: BROWSER_FIXTURE_PAGES.arcade.title,
      url: BROWSER_FIXTURE_PAGES.arcade.url,
      pageKey: 'arcade',
      history: ['arcade'],
      historyIndex: 0,
      allowedForAgent: true,
      viewportWidth: 1280,
    },
    {
      id: 'btab-2',
      title: BROWSER_FIXTURE_PAGES.tokens.title,
      url: BROWSER_FIXTURE_PAGES.tokens.url,
      pageKey: 'tokens',
      history: ['tokens'],
      historyIndex: 0,
      allowedForAgent: false,
      viewportWidth: 1024,
    },
  ];
}
