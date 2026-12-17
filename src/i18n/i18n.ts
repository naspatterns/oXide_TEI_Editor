/**
 * Translation lookup (v0.8.0). `t(key, ...params)` reads the current locale
 * (settings/preferences.ts) — usable anywhere, also outside React (schema
 * error builders run when the error is made). Components call `useT()` so
 * they re-render when the language changes. v0.9.0: the lookup itself lives
 * in translate.ts (React-free, used by the validation core); importing this
 * module connects it to the preference.
 */
import { useCallback } from 'react';
import {
  getPreference,
  setPreference,
  usePreference,
  LOCALES,
  type Locale,
} from '../settings/preferences';
import {
  setLocaleSource,
  t,
  translate,
  type MessageKey,
  type MessageParams as Params,
} from './translate';

export { LOCALES, t, translate, type Locale, type MessageKey };

// The core's `t()` (translate.ts) follows the user's language preference.
setLocaleSource(() => getPreference('locale'));

/** Language names, each written in its own language (for the switch). */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ko: '한국어' };

export const getLocale = (): Locale => getPreference('locale');
export const setLocale = (locale: Locale, options?: { persist?: boolean }): void =>
  setPreference('locale', locale, options);
export const useLocale = (): Locale => usePreference('locale');

/** `t` bound to the current locale; components re-render on a change. */
export function useT(): <K extends MessageKey>(key: K, ...params: Params<K>) => string {
  const locale = useLocale();
  return useCallback(
    <K extends MessageKey>(key: K, ...params: Params<K>) => translate(locale, key, ...params),
    [locale],
  );
}
