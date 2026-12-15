import { useEffect } from 'react';
import { useToast } from '../components/Toast/useToast';
import { watchServiceWorkerUpdates } from './serviceWorkerUpdates';

/**
 * Registers the service worker (production builds only — in dev its
 * cache-first strategy would serve stale modules) and tells the user when a
 * new version is ready. The notice stays until answered; "Reload" switches
 * to the new version. Unsaved documents are protected by the usual
 * leave-page prompt and by autosave.
 */
export function UpdateNotifier() {
  const { showToast } = useToast();

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let shown = false;
    return watchServiceWorkerUpdates((update) => {
      if (shown) return;
      shown = true;
      showToast({
        type: 'info',
        message: 'A new version of oXide is ready. Save your work, then reload to update.',
        duration: 0, // stays until dismissed
        action: { label: 'Reload', onClick: update.apply },
      });
    });
  }, [showToast]);

  return null;
}
