/**
 * Lazy loader for the XPath 2.0+ engine (fontoxpath, MIT) — v0.7.0.
 *
 * The library is a separate chunk (dynamic import), fetched only when a
 * Schematron rule set contains an expression the native XPath 1.0 engine
 * may not run. It never touches the network at evaluation time and uses no
 * eval / new Function, so the production CSP (`script-src 'self'`) holds.
 *
 * A failed download is remembered as 'failed' (the rules that need the
 * engine are then listed as skipped, with the error) until `retry` is
 * requested; a later success replaces it.
 *
 * The status is an external store (subscribe / snapshot) so React components
 * can follow it with useSyncExternalStore, and so the counts shown for a
 * rule set change everywhere at once.
 */

export type FontoXPath = typeof import('fontoxpath');

export type XPath2EngineStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface XPath2EngineSnapshot {
  status: XPath2EngineStatus;
  error?: string;
  /** Bumped on every change (status or prepared rule sets). */
  version: number;
}

let engine: FontoXPath | null = null;
let pending: Promise<FontoXPath | null> | null = null;
let snapshot: XPath2EngineSnapshot = { status: 'idle', version: 0 };
const listeners = new Set<() => void>();

/**
 * The module as imported. Node (v0.9.0 library) loads fontoxpath's CommonJS
 * build, whose functions are then only on `default`; bundlers give the ESM
 * build with named exports.
 */
function fontoxpathModule(mod: FontoXPath | { default: FontoXPath }): FontoXPath {
  return 'evaluateXPath' in mod ? mod : mod.default;
}

const importFontoxpath = (): Promise<FontoXPath> => import('fontoxpath').then(fontoxpathModule);

let importer: () => Promise<FontoXPath> = importFontoxpath;

function publish(next: Omit<XPath2EngineSnapshot, 'version'>): void {
  snapshot = { ...next, version: snapshot.version + 1 };
  for (const l of listeners) l();
}

/** Something derived from the engine changed (e.g. a rule set was prepared). */
export function notifyXPath2Change(): void {
  publish({ status: snapshot.status, error: snapshot.error });
}

export function subscribeXPath2Engine(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getXPath2EngineSnapshot(): XPath2EngineSnapshot {
  return snapshot;
}

/** The loaded engine, or null while it is not loaded. */
export function getXPath2Engine(): FontoXPath | null {
  return engine;
}

/**
 * Load the engine once. Resolves to null when it cannot be loaded; a failure
 * is not retried unless `retry` is set (the lint pass runs every keystroke).
 */
export function loadXPath2Engine(options: { retry?: boolean } = {}): Promise<FontoXPath | null> {
  if (engine) return Promise.resolve(engine);
  if (pending) return pending;
  if (snapshot.status === 'failed' && !options.retry) return Promise.resolve(null);
  publish({ status: 'loading' });
  pending = importer().then(
    (mod) => {
      engine = mod;
      pending = null;
      publish({ status: 'ready' });
      return mod;
    },
    (err: unknown) => {
      pending = null;
      publish({ status: 'failed', error: err instanceof Error ? err.message : String(err) });
      return null;
    },
  );
  return pending;
}

/** Tests: replace the importer and forget the loaded engine. */
export function __setXPath2ImporterForTests(next: (() => Promise<FontoXPath>) | null): void {
  importer = next ?? importFontoxpath;
  engine = null;
  pending = null;
  publish({ status: 'idle' });
}
