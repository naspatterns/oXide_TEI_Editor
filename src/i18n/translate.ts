/**
 * The React-free half of the translation lookup (v0.9.0). The validation
 * core (schema error builders, the schema detector) calls `t()` from here so
 * its import graph holds no React and no browser storage; the UI's i18n.ts
 * re-exports these and installs the locale source (the user's preference).
 * Until a source is installed — in Node, the library and the CLI — messages
 * are English.
 */
import { en, ko, type MessageKey, type Messages } from './messages';

export type { MessageKey };

export type Locale = 'en' | 'ko';
export const LOCALES: readonly Locale[] = ['en', 'ko'];

const TABLES: Record<Locale, Messages> = { en, ko };

export type MessageParams<K extends MessageKey> = Messages[K] extends (...args: infer A) => string
  ? A
  : [];

export function translate<K extends MessageKey>(
  locale: Locale,
  key: K,
  ...params: MessageParams<K>
): string {
  const entry = (TABLES[locale] ?? en)[key] as string | ((...args: unknown[]) => string);
  return typeof entry === 'function' ? entry(...params) : entry;
}

let localeSource: () => Locale = () => 'en';

/** Where `t()` reads the current locale from (the UI installs its preference). */
export function setLocaleSource(source: () => Locale): void {
  localeSource = source;
}

/** The current locale, as the installed source reports it. */
export function currentLocale(): Locale {
  return localeSource();
}

export function t<K extends MessageKey>(key: K, ...params: MessageParams<K>): string {
  return translate(localeSource(), key, ...params);
}
