/**
 * Imported FIRST by src/main.tsx (module evaluation follows import order), so
 * that in embed mode the storage APIs are locked before any other app module
 * — preferences read localStorage while they load — runs. See embedMode.ts.
 */
import { isEmbedMode, lockDownStorage } from './embedMode';

if (isEmbedMode() && typeof window !== 'undefined') {
  lockDownStorage(window);
  document.documentElement.dataset.embed = 'true';
}
