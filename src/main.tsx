import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Register relative-path service worker for offline shell caching & GitHub Pages compatibility
if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(<App />);
