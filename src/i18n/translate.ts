/**
 * The React-free half of the translation lookup (v0.9.0). The validation
 * core (schema error builders, the schema detector) calls `t()` from here so
 * its import graph holds no React and no browser storage; the UI's i18n.ts
 * re-exports these and installs the locale source (the user's preference).
 * Until a source is installed — in Node, the library and the CLI — messages
 * are English.
 *
 * v0.10.1: only English is bundled here. Other tables are loaded on demand
 * (`loadLocaleTable`) and registered; until a table has arrived, lookups in
 * that language answer in English (the UI loads the chosen language before
 * its first render and before switching, so this is never visible there).
 */
import { en, type MessageKey, type Messages } from './messages';

export type { MessageKey };

export type Locale = 'en' | 'ko';
export const LOCALES: readonly Locale[] = ['en', 'ko'];

const TABLES: Partial<Record<Locale, Messages>> = { en };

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

/** Make a language's table available (the loader below, or tests). */
export function registerLocaleTable(locale: Locale, table: Messages): void {
  TABLES[locale] = table;
}

export function isLocaleTableLoaded(locale: Locale): boolean {
  return TABLES[locale] !== undefined;
}

const LOADERS: Record<Exclude<Locale, 'en'>, () => Promise<Messages>> = {
  ko: () => import('./ko').then((m) => m.ko),
};

const pending = new Map<Locale, Promise<void>>();

/**
 * Load a language's table (its own chunk, precached by the service worker).
 * Resolves when it is registered; a failed load rejects and can be retried.
 */
export function loadLocaleTable(locale: Locale): Promise<void> {
  if (isLocaleTableLoaded(locale) || locale === 'en') return Promise.resolve();
  let p = pending.get(locale);
  if (!p) {
    p = LOADERS[locale]().then(
      (table) => {
        registerLocaleTable(locale, table);
        pending.delete(locale);
      },
      (err: unknown) => {
        pending.delete(locale);
        throw err;
      },
    );
    pending.set(locale, p);
  }
  return p;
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
