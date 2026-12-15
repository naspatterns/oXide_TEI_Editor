/**
 * Service-worker registration and the update hand-over (audit H-3, v0.6.2).
 *
 * A new build's service worker installs in the background and then WAITS.
 * This module notices that, lets the UI offer "Reload", and only on the
 * user's say-so tells the waiting worker to take over (`SKIP_WAITING`) and
 * reloads the page once it has. Nothing is swapped under a running session.
 *
 * v0.6.2: the "Reload" action looks at the registration when it is CLICKED,
 * not when the notice appeared — the worker it was announced for may have
 * been replaced by a newer deploy, or another tab may already have activated
 * it (then nothing would ever happen). When another tab activates an update,
 * this tab is told so (it keeps running its own build until the user
 * reloads; it is never reloaded without a click). The page also reports
 * which build it runs, so the worker keeps that build's cache.
 *
 * Kept free of React so it can be unit-tested with a fake container.
 */

export interface UpdateHandle {
  /** Switch this tab to the newest version (activating it first if needed). */
  apply: () => void;
}

/**
 * - 'waiting': a new version is installed and waits for a reload;
 * - 'activated-elsewhere': another tab switched to a new version — this tab
 *   still runs the old one until it is reloaded.
 */
export type UpdateReason = 'waiting' | 'activated-elsewhere';

type Listener = (update: UpdateHandle, reason: UpdateReason) => void;

/** How often a long-lived tab asks the server whether a new build exists. */
const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** After "Reload", how long to wait for the new worker before reloading anyway. */
const APPLY_TIMEOUT_MS = 10_000;

interface Options {
  container?: ServiceWorkerContainer;
  reload?: () => void;
  url?: string;
  /** Cache name of the build this page runs (reported to the worker). */
  generation?: string;
  applyTimeoutMs?: number;
}

/**
 * Register the service worker and call `onUpdateReady` whenever a new
 * version is installed and waiting, or was activated by another tab.
 * Returns a cleanup function.
 */
export function watchServiceWorkerUpdates(
  onUpdateReady: Listener,
  options: Options = {},
): () => void {
  const container =
    options.container ?? (typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined);
  if (!container) return () => {};
  const reload = options.reload ?? (() => window.location.reload());
  const applyTimeoutMs = options.applyTimeoutMs ?? APPLY_TIMEOUT_MS;

  let disposed = false;
  let reloadRequested = false;
  let reloaded = false;
  let updatedElsewhere = false;
  let hadController = Boolean(container.controller);
  let registration: ServiceWorkerRegistration | undefined;
  let applyTimer: ReturnType<typeof setTimeout> | undefined;

  const doReload = () => {
    if (reloaded) return;
    reloaded = true;
    if (applyTimer) clearTimeout(applyTimer);
    reload();
  };

  const reportGeneration = () => {
    if (!options.generation) return;
    try {
      container.controller?.postMessage({ type: 'CLIENT_GENERATION', cache: options.generation });
    } catch {
      // controller went away — reported again on the next controller change
    }
  };

  const handle: UpdateHandle = {
    apply: () => {
      if (disposed) return;
      const waiting = registration?.waiting;
      // Nothing waiting (another tab already activated it) or this tab's
      // controller already changed: the new version is in charge — reload.
      if (!waiting || updatedElsewhere) {
        doReload();
        return;
      }
      reloadRequested = true;
      waiting.postMessage({ type: 'SKIP_WAITING' });
      // If that worker is replaced by a newer one before it activates, the
      // newer one is told too (announce below); as a last resort reload after
      // a while so the click is never a no-op.
      applyTimer = setTimeout(doReload, applyTimeoutMs);
    },
  };

  const onControllerChange = () => {
    if (disposed) return;
    reportGeneration();
    if (reloadRequested) {
      doReload();
      return;
    }
    if (!hadController) {
      // The very first install taking control — not an update.
      hadController = true;
      return;
    }
    // Another tab accepted an update. Reloading here unasked could interrupt
    // the user mid-edit: tell them instead, and reload only on their click.
    updatedElsewhere = true;
    onUpdateReady(handle, 'activated-elsewhere');
  };
  container.addEventListener('controllerchange', onControllerChange);

  const announce = (reg: ServiceWorkerRegistration) => {
    const waiting = reg.waiting;
    // No controller = first-ever install, not an update.
    if (disposed || !waiting || !container.controller) return;
    if (reloadRequested) {
      // The user already asked; a newer worker replaced the one we told.
      waiting.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    onUpdateReady(handle, 'waiting');
  };

  const track = (reg: ServiceWorkerRegistration) => {
    registration = reg;
    reportGeneration();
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
    if (applyTimer) clearTimeout(applyTimer);
    container.removeEventListener('controllerchange', onControllerChange);
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', onVisible);
  };
}
