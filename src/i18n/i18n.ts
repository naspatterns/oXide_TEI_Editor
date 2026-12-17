/**
 * Translation lookup (v0.8.0). `t(key, ...params)` reads the current locale
 * (settings/preferences.ts) — usable anywhere, also outside React (schema
 * error builders run when the error is made). Components call `useT()` so
 * they re-render when the language changes.
 */
import { useCallback } from 'react';
import {
  getPreference,
  setPreference,
  usePreference,
  LOCALES,
  type Locale,
} from '../settings/preferences';
import { en, ko, type MessageKey, type Messages } from './messages';

export { LOCALES, type Locale, type MessageKey };

const TABLES: Record<Locale, Messages> = { en, ko };

/** Language names, each written in its own language (for the switch). */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ko: '한국어' };

type Params<K extends MessageKey> = Messages[K] extends (...args: infer A) => string ? A : [];

export function translate<K extends MessageKey>(
  locale: Locale,
  key: K,
  ...params: Params<K>
): string {
  const entry = (TABLES[locale] ?? en)[key] as string | ((...args: unknown[]) => string);
  return typeof entry === 'function' ? entry(...params) : entry;
}

export function t<K extends MessageKey>(key: K, ...params: Params<K>): string {
  return translate(getPreference('locale'), key, ...params);
}

export const getLocale = (): Locale => getPreference('locale');
export const setLocale = (locale: Locale): void => setPreference('locale', locale);
export const useLocale = (): Locale => usePreference('locale');

/** `t` bound to the current locale; components re-render on a change. */
export function useT(): <K extends MessageKey>(key: K, ...params: Params<K>) => string {
  const locale = useLocale();
  return useCallback(
    <K extends MessageKey>(key: K, ...params: Params<K>) => translate(locale, key, ...params),
    [locale],
  );
}
