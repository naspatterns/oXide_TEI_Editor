/**
 * Service-worker registration and the update hand-over (audit H-3).
 *
 * A new build's service worker installs in the background and then WAITS.
 * This module notices that, lets the UI offer "Reload", and only on the
 * user's say-so tells the waiting worker to take over (`SKIP_WAITING`) and
 * reloads the page once it has. Nothing is swapped under a running session.
 *
 * Kept free of React so it can be unit-tested with a fake container.
 */

export interface UpdateHandle {
  /** Activate the waiting version and reload this tab when it is in control. */
  apply: () => void;
}

type Listener = (update: UpdateHandle) => void;

/** How often a long-lived tab asks the server whether a new build exists. */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

interface Options {
  container?: ServiceWorkerContainer;
  reload?: () => void;
  url?: string;
}

/**
 * Register the service worker and call `onUpdateReady` whenever a new
 * version is installed and waiting. Returns a cleanup function.
 */
export function watchServiceWorkerUpdates(
  onUpdateReady: Listener,
  options: Options = {},
): () => void {
  const container =
    options.container ?? (typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined);
  if (!container) return () => {};
  const reload = options.reload ?? (() => window.location.reload());

  let disposed = false;
  let reloadRequested = false;
  let registration: ServiceWorkerRegistration | undefined;

  // Reload only when THIS tab asked for the update. Another tab accepting it
  // also changes our controller — reloading here unasked could interrupt the
  // user mid-edit; this tab keeps running on its cached files instead.
  const onControllerChange = () => {
    if (reloadRequested) reload();
  };
  container.addEventListener('controllerchange', onControllerChange);

  const announce = (reg: ServiceWorkerRegistration) => {
    const waiting = reg.waiting;
    // No controller = first-ever install, not an update.
    if (disposed || !waiting || !container.controller) return;
    onUpdateReady({
      apply: () => {
        reloadRequested = true;
        waiting.postMessage({ type: 'SKIP_WAITING' });
      },
    });
  };

  const track = (reg: ServiceWorkerRegistration) => {
    registration = reg;
    announce(reg); // a version may already be waiting from an earlier visit
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed') announce(reg);
      });
    });
  };

  container
    .register(options.url ?? './sw.js')
    .then(track)
    .catch(() => {
      // Registration failed (unsupported context, blocked) — not critical.
    });

  const check = () => {
    registration?.update().catch(() => {
      // Offline or server unreachable: try again next time.
    });
  };
  const timer = setInterval(check, UPDATE_CHECK_INTERVAL_MS);
  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') check();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);

  return () => {
    disposed = true;
    clearInterval(timer);
    container.removeEventListener('controllerchange', onControllerChange);
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', onVisible);
  };
}
