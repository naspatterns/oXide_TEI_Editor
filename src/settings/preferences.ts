/**
 * User preferences that persist across sessions (v0.8.0): the UI language
 * and the reference checks.
 *
 * A tiny external store (not a React context): non-React code — schema
 * error builders, the validator option in batch runs — reads it directly
 * with `getPreference`, components subscribe with `usePreference`. Stored in
 * localStorage (one key per preference); a change in another tab of the app
 * is picked up through the `storage` event. When localStorage is unavailable
 * (private mode) the values live for the session only.
 */
import { useSyncExternalStore } from 'react';
import { LOCALES, type Locale } from '../i18n/translate';
import { storageAllowed } from '../embed/embedMode';

export { LOCALES, type Locale };

export interface Preferences {
  /** UI language. Default: from navigator.language (Korean → 'ko'), else 'en'. */
  locale: Locale;
  /**
   * Warn about same-document pointers ("#id") that name no ID and about
   * certainly-malformed URIs in anyURI attributes. Default on. Advisory only.
   */
  referenceChecks: boolean;
}

export const PREFERENCE_KEYS: { readonly [K in keyof Preferences]: string } = {
  locale: 'oxide-locale',
  referenceChecks: 'oxide-reference-checks',
};

/** First-run language: Korean when the browser prefers it, else English. */
export function defaultLocale(languages: readonly string[] | undefined): Locale {
  for (const lang of languages ?? []) {
    const base = lang.toLowerCase().split('-')[0];
    if (base === 'ko') return 'ko';
    if (base === 'en') return 'en';
  }
  return 'en';
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

function readStored(key: string): string | null {
  // Embed mode (v0.10.0): nothing stored by a normal session is read.
  if (!storageAllowed()) return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parse<K extends keyof Preferences>(key: K, raw: string | null): Preferences[K] {
  if (key === 'locale') {
    return (
      (LOCALES as readonly string[]).includes(raw ?? '') ? raw : defaultLocale(browserLanguages())
    ) as Preferences[K];
  }
  return (raw === null ? true : raw === 'true') as Preferences[K];
}

function load(): Preferences {
  return {
    locale: parse('locale', readStored(PREFERENCE_KEYS.locale)),
    referenceChecks: parse('referenceChecks', readStored(PREFERENCE_KEYS.referenceChecks)),
  };
}

let current: Preferences = load();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function applyDocumentLanguage(): void {
  if (typeof document !== 'undefined') document.documentElement.lang = current.locale;
}
applyDocumentLanguage();

export function getPreference<K extends keyof Preferences>(key: K): Preferences[K] {
  return current[key];
}

/**
 * Change a preference, persist it, and re-render its subscribers.
 * `persist: false` keeps the value for this page only — a launch link's
 * `lang=` must not change the language the user chose (v0.10.0). Nothing is
 * persisted in embed mode.
 */
export function setPreference<K extends keyof Preferences>(
  key: K,
  value: Preferences[K],
  options: { persist?: boolean } = {},
): void {
  if (current[key] === value) return;
  current = { ...current, [key]: value };
  if (options.persist !== false && storageAllowed()) {
    try {
      localStorage.setItem(PREFERENCE_KEYS[key], String(value));
    } catch {
      // private mode: kept for this session only
    }
  }
  if (key === 'locale') applyDocumentLanguage();
  notify();
}

export function subscribePreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-read every preference from storage (tests; the storage event). */
export function reloadPreferences(): void {
  current = load();
  applyDocumentLanguage();
  notify();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!storageAllowed()) return;
    if (e.key === null || (Object.values(PREFERENCE_KEYS) as string[]).includes(e.key))
      reloadPreferences();
  });
}

export function usePreference<K extends keyof Preferences>(key: K): Preferences[K] {
  return useSyncExternalStore(
    subscribePreferences,
    () => current[key],
    () => current[key],
  );
}
