import { createRoot } from 'react-dom/client';
import { connectWeb } from './web-api';
import './styles/index.scss';
import 'highlight.js/styles/github-dark.css';

async function mount() {
  if (!window.continuum) window.continuum = await connectWeb();
  const { App } = await import('./App');
  createRoot(document.getElementById('root')!).render(<App />);
}

void mount().catch(error => {
  createRoot(document.getElementById('root')!).render(<main className="shell"><div className="page"><h1>Continuum</h1><p role="alert">{String(error instanceof Error ? error.message : error)}</p></div></main>);
});

