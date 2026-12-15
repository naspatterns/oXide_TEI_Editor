import { useEffect, useRef } from 'react';
import { useToast } from '../components/Toast/useToast';
import { watchServiceWorkerUpdates, type UpdateReason } from './serviceWorkerUpdates';

const MESSAGES: Record<UpdateReason, string> = {
  waiting: 'A new version of oXide is ready. Save your work, then reload to update.',
  'activated-elsewhere':
    'oXide was updated in another tab. Save your work, then reload this tab to use the new version.',
};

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
    if (!import.meta.env.PROD) return;
    let shownId: string | null = null;
    return watchServiceWorkerUpdates(
      (update, reason) => {
        if (shownId && toastsRef.current.some((t) => t.id === shownId)) return; // still on screen
        shownId = showToast({
          type: 'info',
          message: MESSAGES[reason],
          duration: 0, // stays until dismissed
          action: { label: 'Reload', onClick: update.apply },
        });
      },
      { generation: `oxide-tei-v${__BUILD_STAMP__}` },
    );
  }, [showToast]);

  return null;
}
