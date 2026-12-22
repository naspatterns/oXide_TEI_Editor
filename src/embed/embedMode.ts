/**
 * Embed mode (v0.10.0): oXide running inside another web page's iframe and
 * driven by it through `postMessage` (src/embed/protocol.ts).
 *
 * Decided ONCE, at start-up, from the page URL (`?embed=1`) — or from the
 * build: the vendorable embed build (`npm run build:embed`, v0.11.0) is
 * always embedded, with or without the parameter. It never changes while the
 * page lives. This module is in the main bundle and stays tiny —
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
import type { Extension } from '@codemirror/state';
import type { ValidationError } from '../types/schema';
import type { ChromeState } from './protocol';

/** True only in the vendorable embed build (`define` in vite.embed.config.ts). */
export const IS_EMBED_BUILD: boolean = typeof __EMBED_BUILD__ !== 'undefined' && __EMBED_BUILD__;

function detectEmbedMode(): boolean {
  if (IS_EMBED_BUILD) return true;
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

// ─── Session state the host controls ────────────────────────────────────

/** A value components follow with useSyncExternalStore. */
function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: (): T => value,
    set(next: T): void {
      if (Object.is(value, next)) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function useStore<T>(s: { get: () => T; subscribe: (l: () => void) => () => void }): T {
  return useSyncExternalStore(s.subscribe, s.get, s.get);
}

/** An embed-mode URL parameter, read once at start-up (v0.11.0). */
function startParam(name: string): string | null {
  if (!embedMode) return null;
  try {
    return new URLSearchParams(location.search).get(name);
  } catch {
    return null;
  }
}

const readOnlyStore = store(startParam('mode') === 'view');

/** Host-controlled read-only switch of the embedded editor (view mode). */
export const setEmbedReadOnly = (value: boolean): void => readOnlyStore.set(value);
export const getEmbedReadOnly = (): boolean => readOnlyStore.get();
/** The read-only switch, for components (false outside embed mode). */
export const useEmbedReadOnly = (): boolean => useStore(readOnlyStore);

/** Which parts of the editor's frame are shown (v0.11.0). */
export const FULL_CHROME: ChromeState = {
  toolbar: true,
  menuBar: true,
  statusBar: true,
  breadcrumb: true,
  rightPanel: true,
  banner: true,
};
/** Editor and line numbers only; a host may add the status bar. */
export const VIEWER_CHROME: ChromeState = {
  toolbar: false,
  menuBar: false,
  statusBar: false,
  breadcrumb: false,
  rightPanel: false,
  banner: false,
};

/**
 * May the strip naming the controlling origin be hidden? Only when the host
 * page is of the SAME origin: it could do anything to this frame anyway. A
 * page of another origin can never hide it (v0.11.0).
 */
export function bannerMayBeHidden(win: Window = window): boolean {
  try {
    return win.parent !== win && win.parent.location.origin === win.location.origin;
  } catch {
    return false; // cross-origin: reading its location throws
  }
}

const chromeStore = store<ChromeState>(
  startParam('chrome') === 'viewer'
    ? { ...VIEWER_CHROME, banner: !bannerMayBeHidden() }
    : FULL_CHROME,
);
export const setEmbedChrome = (value: ChromeState): void => chromeStore.set(value);
export const getEmbedChrome = (): ChromeState => chromeStore.get();
export const useEmbedChrome = (): ChromeState => useStore(chromeStore);

/** The host has set the theme: the user's own theme toggle is off (v0.11.0). */
const hostThemeStore = store(false);
export const setHostThemed = (value: boolean): void => hostThemeStore.set(value);
export const useHostThemed = (): boolean => useStore(hostThemeStore);

/**
 * What the embed chunk adds to the editor of a document (v0.11.0:
 * highlights, cursor and click events). `docKey` = document id + version.
 * Null outside embed mode and until the chunk has loaded.
 */
export type EditorExtensionFactory = (docKey: string) => Extension;
/** The React key of a document's editor: a new key is a new text view. */
export const editorKeyOf = (doc: { id: string; documentVersion: number }): string =>
  `editor-${doc.id}-${doc.documentVersion}`;
const editorExtensionStore = store<EditorExtensionFactory | null>(null);
export const setEmbedEditorExtension = (f: EditorExtensionFactory | null): void =>
  editorExtensionStore.set(f);
export const useEmbedEditorExtension = (): EditorExtensionFactory | null =>
  useStore(editorExtensionStore);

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
