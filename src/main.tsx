// First: in embed mode this locks the storage APIs before anything reads them.
import { storageAllowed } from './embed/embedMode';
import './embed/embedBoot';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { prepareLocale } from './i18n/i18n';
import { installPendingWriteGuard } from './file/pendingWrites';
import { journalEntries } from './file/storageJournal';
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

// Closing or reloading while a schema is still being stored asks first
// (v0.10.1). Nothing is stored in embed mode.
if (storageAllowed()) {
  installPendingWriteGuard();
  // Snippet writes a reload interrupted: finish them now (the store is a
  // lazy chunk, fetched only when there is something to replay).
  if (journalEntries().some((e) => e.kind === 'snippet-put' || e.kind === 'snippet-delete'))
    void import('./file/snippetStore').then((m) => m.replayJournal()).catch(() => undefined);
}

// The chosen language's table is loaded before the first render (v0.10.1),
// so a Korean UI never starts in English. English needs no load.
void prepareLocale().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});

// The service worker is registered by <UpdateNotifier> (src/pwa/), which also
// handles the "new version available" hand-over.
