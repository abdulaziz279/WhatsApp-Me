import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Recover automatically once when a GitHub Pages redeploy replaces hashed JS chunks
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'whatsapp-me-preload-retried';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

// Clear retry flags after a clean boot
window.setTimeout(() => {
  try {
    sessionStorage.removeItem('whatsapp-me-preload-retried');
    sessionStorage.removeItem('whatsapp-me-asset-recover');
  } catch {
    // ignore
  }
}, 5000);

// Register relative-path service worker in production (GitHub Pages & deployed PWA);
// in dev mode, clean up any old registrations so Vite HMR/dep hashes never conflict.
try {
  if (import.meta.env.DEV) {
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      void navigator.serviceWorker.getRegistrations().then((regs) =>
        Promise.all(regs.map((r) => r.unregister()))
      ).catch(() => undefined);
    }
    if ('caches' in window) {
      void caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('whatsapp-me-shell-')).map((k) => caches.delete(k)))
      ).catch(() => undefined);
    }
  } else if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.protocol === 'http:')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .then((reg) => {
          void reg.update().catch(() => undefined);
        })
        .catch(() => undefined);
    });
  }
} catch {
  // Ignore environments that block service worker access
}

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(<App />);
  } catch (err) {
    console.error('Failed to mount WhatsApp Me:', err);
    rootEl.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:sans-serif;text-align:center;"><div><h2 style="margin:0 0 8px;">Unable to start WhatsApp Me</h2><p style="margin:0 0 16px;color:#54656f;">Please reload the page to try again.</p><button onclick="location.reload()" style="padding:10px 20px;border:0;border-radius:8px;background:#008069;color:#fff;font-weight:600;cursor:pointer;">Reload App</button></div></div>';
  }
}
