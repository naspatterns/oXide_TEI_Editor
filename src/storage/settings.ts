/**
 * The app's localStorage access (v0.12.1) — the only module that names
 * `localStorage`. Small settings, and the storage journal.
 *
 * Settings moved to names with one prefix. A setting that has only its former
 * key is copied on read; the former key is LEFT in place: a tab of v0.12.0
 * that is still open would react to its removal by falling back to the
 * default language, and an offline start may still run the older version.
 * Once the new key exists, the former one is ignored.
 *
 * Nothing here touches a key that is not listed in names.ts. Without
 * localStorage (private mode) reads give null and writes false; in embed mode
 * the API is not touched at all.
 */
import { storageAllowed } from '../embed/embedMode';
import { JOURNAL_KEY, SETTINGS, type Setting } from './names';

export function readSetting(setting: Setting): string | null {
  if (!storageAllowed()) return null;
  const { key, formerKey } = SETTINGS[setting];
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return value;
    const former = localStorage.getItem(formerKey);
    if (former !== null) writeSetting(setting, former);
    return former;
  } catch {
    return null;
  }
}

export function writeSetting(setting: Setting, value: string): boolean {
  if (!storageAllowed()) return false;
  try {
    localStorage.setItem(SETTINGS[setting].key, value);
    return true;
  } catch {
    return false; // private mode, quota
  }
}

/** The raw text of the storage journal (src/file/storageJournal.ts). */
export function readJournalText(): string | null {
  if (!storageAllowed()) return null;
  try {
    return localStorage.getItem(JOURNAL_KEY);
  } catch {
    return null;
  }
}

/** Replace the journal's text; null removes the key. */
export function writeJournalText(text: string | null): boolean {
  if (!storageAllowed()) return false;
  try {
    if (text === null) localStorage.removeItem(JOURNAL_KEY);
    else localStorage.setItem(JOURNAL_KEY, text);
    return true;
  } catch {
    return false;
  }
}
