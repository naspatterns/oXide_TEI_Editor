/**
 * Translation lookup (v0.8.0). `t(key, ...params)` reads the current locale
 * (settings/preferences.ts) — usable anywhere, also outside React (schema
 * error builders run when the error is made). Components call `useT()` so
 * they re-render when the language changes. v0.9.0: the lookup itself lives
 * in translate.ts (React-free, used by the validation core); importing this
 * module connects it to the preference.
 *
 * v0.10.1: non-English tables are loaded on demand. `setLocale` loads the
 * table first and then switches, so the UI never shows a half-switched
 * language; a preference that changes some other way (another tab, a
 * reload of preferences) starts the load and re-renders when it arrives.
 * `useLocale()` is the language the UI can actually show right now.
 */
import { useCallback, useSyncExternalStore } from 'react';
import {
  getPreference,
  setPreference,
  subscribePreferences,
  LOCALES,
  type Locale,
} from '../settings/preferences';
import {
  isLocaleTableLoaded,
  loadLocaleTable,
  setLocaleSource,
  t,
  translate,
  type MessageKey,
  type MessageParams as Params,
} from './translate';

export { LOCALES, loadLocaleTable, t, translate, type Locale, type MessageKey };

// The core's `t()` (translate.ts) follows the user's language preference.
setLocaleSource(() => getPreference('locale'));

/** Language names, each written in its own language (for the switch). */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ko: '한국어' };

export const getLocale = (): Locale => getPreference('locale');

/** The language the UI shows: the preference once its table is loaded. */
function effectiveLocale(): Locale {
  const wanted = getPreference('locale');
  return isLocaleTableLoaded(wanted) ? wanted : 'en';
}

const listeners = new Set<() => void>();
let shown: Locale = effectiveLocale();

function refresh(): void {
  const next = effectiveLocale();
  if (next !== shown) {
    shown = next;
    listeners.forEach((l) => l());
  }
  const wanted = getPreference('locale');
  if (!isLocaleTableLoaded(wanted)) {
    loadLocaleTable(wanted).then(refresh, () => {
      // Offline without the chunk cached: stay in the language shown.
    });
  }
}
subscribePreferences(refresh);
refresh();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Switch the UI language. Synchronous when the table is already loaded;
 * otherwise the table is loaded first and the switch happens when it has
 * arrived (a failed load leaves the language as it was).
 */
export function setLocale(locale: Locale, options?: { persist?: boolean }): void {
  if (isLocaleTableLoaded(locale)) {
    setPreference('locale', locale, options);
    return;
  }
  loadLocaleTable(locale).then(
    () => setPreference('locale', locale, options),
    () => {
      // Offline without the chunk cached: stay in the language shown.
    },
  );
}

/** Before the first render: load the chosen language (no flash of English). */
export function prepareLocale(): Promise<void> {
  return loadLocaleTable(getPreference('locale')).then(refresh, refresh);
}

export const useLocale = (): Locale =>
  useSyncExternalStore(
    subscribe,
    () => shown,
    () => shown,
  );

/** `t` bound to the current locale; components re-render on a change. */
export function useT(): <K extends MessageKey>(key: K, ...params: Params<K>) => string {
  const locale = useLocale();
  return useCallback(
    <K extends MessageKey>(key: K, ...params: Params<K>) => translate(locale, key, ...params),
    [locale],
  );
}
