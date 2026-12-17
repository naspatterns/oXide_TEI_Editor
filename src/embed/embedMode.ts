/**
 * Embed mode (v0.10.0): oXide running inside another web page's iframe and
 * driven by it through `postMessage` (src/embed/protocol.ts).
 *
 * Decided ONCE, at start-up, from the page URL (`?embed=1`); it never changes
 * while the page lives. This module is in the main bundle and stays tiny —
 * the message handling itself is a lazy chunk (EmbedController).
 *
 * STORAGE ISOLATION. A static host (GitHub Pages) cannot say who may frame
 * the page, so ANY page can embed oXide. In embed mode the app therefore
 * neither reads nor writes any persistent browser storage:
 *  - every storage module asks `storageAllowed()` first (autosave + its
 *    liveness lock/channel, stored schemas, user snippets, preferences, the
 *    theme, quick-tag usage counts) and keeps things in memory instead;
 *  - as a second wall, `lockDownStorage()` (run before any other app module,
 *    see src/main.tsx) makes `localStorage`, `sessionStorage` and `indexedDB`
 *    throw for every script in the page, so a code path that forgot the check
 *    fails closed instead of reading what a normal session left behind.
 * Embedded documents are therefore not autosaved: the host owns the text and
 * gets every change and every save (docs/embedding-protocol.md).
 */
import { useSyncExternalStore } from 'react';
import type { ValidationError } from '../types/schema';

function detectEmbedMode(): boolean {
  try {
    if (typeof location === 'undefined') return false;
    return new URLSearchParams(location.search).get('embed') === '1';
  } catch {
    return false;
  }
}

let embedMode = detectEmbedMode();

/** True when the page was opened as an embedded editor (`?embed=1`). */
export function isEmbedMode(): boolean {
  return embedMode;
}

/** False in embed mode: no persistent storage is read or written. */
export function storageAllowed(): boolean {
  return !embedMode;
}

/** Tests only: switch embed mode for the modules that ask at call time. */
export function __setEmbedModeForTests(value: boolean): void {
  embedMode = value;
}

/** What the storage lock throws (a DOMException where available). */
function storageBlocked(name: string): Error {
  const message = `${name} is not available in oXide's embed mode`;
  try {
    return new DOMException(message, 'SecurityError');
  } catch {
    return new Error(message);
  }
}

/** The storage APIs locked in embed mode. */
export const LOCKED_STORAGE_APIS = ['localStorage', 'sessionStorage', 'indexedDB'] as const;

/**
 * Make the page's persistent storage APIs throw (embed mode). Returns the
 * names it could lock. Never throws: a property the browser does not let us
 * redefine stays as it is (the `storageAllowed()` checks still hold).
 */
export function lockDownStorage(target: object = globalThis): string[] {
  const locked: string[] = [];
  for (const name of LOCKED_STORAGE_APIS) {
    try {
      Object.defineProperty(target, name, {
        configurable: false,
        enumerable: true,
        get() {
          throw storageBlocked(name);
        },
      });
      locked.push(name);
    } catch {
      // not configurable here — rely on storageAllowed()
    }
  }
  return locked;
}

// ─── Session state the host controls (read-only, save hand-over) ──────────

let readOnly = false;
const readOnlyListeners = new Set<() => void>();

/** Host-controlled read-only switch of the embedded editor. */
export function setEmbedReadOnly(value: boolean): void {
  if (readOnly === value) return;
  readOnly = value;
  readOnlyListeners.forEach((l) => l());
}

export function getEmbedReadOnly(): boolean {
  return readOnly;
}

function subscribeReadOnly(listener: () => void): () => void {
  readOnlyListeners.add(listener);
  return () => readOnlyListeners.delete(listener);
}

/** The read-only switch, for components (false outside embed mode). */
export function useEmbedReadOnly(): boolean {
  return useSyncExternalStore(subscribeReadOnly, getEmbedReadOnly, getEmbedReadOnly);
}

/**
 * Save in embed mode sends the text to the host instead of opening a file
 * picker. The embed controller registers the hand-over once the host has
 * connected; until then there is none (and Save says so).
 */
type HostSaveHandler = () => boolean;
let hostSave: HostSaveHandler | null = null;

export function setHostSaveHandler(handler: HostSaveHandler | null): void {
  hostSave = handler;
}

/** Hand the active document to the host. False when no host is connected. */
export function requestHostSave(): boolean {
  return hostSave ? hostSave() : false;
}

/**
 * Every finished lint pass, with the exact text it checked (embed mode: the
 * host's `validation` events must name the revision they are for).
 */
export type LintListener = (docId: string, errors: ValidationError[], text: string) => void;
let lintListener: LintListener | null = null;

export function setLintListener(listener: LintListener | null): void {
  lintListener = listener;
}

/** Called by the editor after each lint pass (cheap when nobody listens). */
export function notifyLintResult(
  docId: string,
  errors: ValidationError[],
  text: () => string,
): void {
  if (lintListener) lintListener(docId, errors, text());
}
