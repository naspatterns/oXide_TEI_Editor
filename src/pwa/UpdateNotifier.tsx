import { useEffect, useRef } from 'react';
import { useToast } from '../components/Toast/useToast';
import { watchServiceWorkerUpdates, type UpdateReason } from './serviceWorkerUpdates';
import { t } from '../i18n/i18n';

/** The notice, in the UI language at the time it is shown. */
const message = (reason: UpdateReason): string =>
  reason === 'waiting' ? t('files.update.waiting') : t('files.update.activatedElsewhere');

/**
 * Registers the service worker (production builds only — in dev its
 * cache-first strategy would serve stale modules) and tells the user when a
 * new version is ready. The notice stays until answered; "Reload" switches
 * to the new version (whichever is newest when it is clicked). At most one
 * notice is shown at a time; a later update shows it again only if the user
 * dismissed it. Unsaved documents are protected by the usual leave-page
 * prompt and by autosave — this tab is never reloaded without a click.
 */
export function UpdateNotifier() {
  const { showToast, toasts } = useToast();
  const toastsRef = useRef(toasts);
  useEffect(() => {
    toastsRef.current = toasts;
  });

  useEffect(() => {
    // The embed build (v0.11.0) ships no service worker: this is a build-time
    // constant, so the registration code is not even in that bundle.
    if (typeof __EMBED_BUILD__ !== 'undefined' && __EMBED_BUILD__) return;
    if (!import.meta.env.PROD) return;
    let shownId: string | null = null;
    return watchServiceWorkerUpdates(
      (update, reason) => {
        if (shownId && toastsRef.current.some((toast) => toast.id === shownId)) return; // still on screen
        shownId = showToast({
          type: 'info',
          message: message(reason),
          duration: 0, // stays until dismissed
          action: { label: t('files.update.reload'), onClick: update.apply },
        });
      },
      { generation: `oxide-tei-v${__BUILD_STAMP__}` },
    );
  }, [showToast]);

  return null;
}
