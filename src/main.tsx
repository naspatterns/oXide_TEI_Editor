// First: in embed mode this locks the storage APIs before anything reads them.
import { storageAllowed } from './embed/embedMode';
import './embed/embedBoot';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Apply saved theme preference (with Private Mode fallback)
try {
  // Embed mode (v0.10.0): no stored preference is read — system theme only.
  const savedTheme = storageAllowed() ? localStorage.getItem('tei-editor-theme') : null;
  if (
    savedTheme === 'dark' ||
    (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)
  ) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch {
  // localStorage unavailable (Private Mode) — use system preference
  if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// The service worker is registered by <UpdateNotifier> (src/pwa/), which also
// handles the "new version available" hand-over.
