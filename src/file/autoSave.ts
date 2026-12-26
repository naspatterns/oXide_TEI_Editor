/**
 * IndexedDB-based autosave.
 *
 * Every 30 seconds, snapshots ALL dirty documents (not just the active tab)
 * so a crash can recover a whole multi-tab session.
 *
 * MULTI-INSTANCE ISOLATION (P2): each app instance (page load) owns its own
 * record, keyed `tei-editor-autosave:<instanceId>`. Two browser tabs of the
 * app therefore never overwrite each other's recovery copy. On startup an
 * instance offers recovery only from records belonging to instances that are
 * NOT currently alive — determined by a BroadcastChannel ping, not by a
 * timestamp heuristic (a just-crashed instance's record is recent yet must
 * still be offered; a live sibling's record is recent and must NOT be).
 *
 * RETENTION (v0.6.2): a record is deleted only when its documents were
 * recovered into a live instance (and that instance's own copy is stored) or
 * the user pressed Discard. Never by age: a crash on Friday must still be
 * offered on Monday. Every recoverable record is offered at once, so an older
 * one cannot hide behind a newer one. Dismissing the prompt keeps them all.
 *
 * WHERE (v0.12.1): in the app's own database. Records that v0.12.0 or earlier
 * left in the old one are carried over when recovery looks for them, except
 * those of a tab that is still alive (src/storage/legacyStore.ts).
 *
 * All read/write entry points accept an optional `onError` callback so the
 * UI layer can surface failures (e.g. Private Mode in Firefox/Safari)
 * instead of relying on console warnings nobody will see.
 */
import { storageAllowed } from '../embed/embedMode';
import { forgetLegacyAutosave, moveAutosaves } from '../storage/legacyStore';
import {
  AUTOSAVE_KEY,
  AUTOSAVE_KEY_PREFIX,
  LIVENESS_CHANNEL,
  LIVENESS_LOCK_PREFIX,
  isAutosaveKey,
  type AutosaveKey,
} from '../storage/names';
import { autosaveKeys, deleteAutosave, readAutosave, writeAutosave } from '../storage/records';

// Only the BroadcastChannel FALLBACK waits this long (Web Locks is instant and
// deterministic). Kept generous so a briefly-busy sibling still answers in time.
const LIVENESS_WAIT_MS = 1000;
const AUTOSAVE_INTERVAL = 30_000; // 30 seconds

/** Stable per-page-load identifier for this app instance. */
function generateInstanceId(): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return uuid;
  } catch {
    // crypto unavailable — fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const INSTANCE_ID = generateInstanceId();
const SELF_KEY: AutosaveKey = `${AUTOSAVE_KEY_PREFIX}${INSTANCE_ID}`;

/** One document inside an autosave snapshot. */
export interface AutosavedDocument {
  fileName: string | null;
  content: string;
  /**
   * A schema the USER chose for this document (selector / loading a file for
   * it) — recovery restores it instead of re-detecting (v0.6.3). Absent when
   * the schema follows the document's own declaration.
   */
  schemaId?: string;
  schemaSource?: 'user';
}

/** The record this instance writes to IndexedDB. */
export interface InstanceSnapshot {
  instanceId: string;
  documents: AutosavedDocument[];
  timestamp: number;
}

/** A recovery candidate handed to the UI (carries its source key for clearing). */
export interface RecoverableSnapshot {
  documents: AutosavedDocument[];
  timestamp: number;
  /** IndexedDB key this snapshot came from — pass to clearSnapshotByKey. */
  sourceKey: string;
  /** Owning instance id, or null for a migrated legacy record. */
  instanceId: string | null;
}

/** Pre-P2 multi-doc format ({documents,timestamp}) and pre-v0.2.4 single-doc format. */
interface LegacyMultiDoc {
  documents: AutosavedDocument[];
  timestamp: number;
}
interface LegacySingleDoc {
  content: string;
  fileName: string | null;
  timestamp: number;
}

export type AutosaveErrorPhase = 'save' | 'load';
export type AutosaveErrorHandler = (phase: AutosaveErrorPhase, error: unknown) => void;

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start autosaving at regular intervals.
 *
 * `getSnapshot` is called at each tick and must return the documents worth
 * recovering (i.e. the dirty ones). The caller should hand in a stable
 * function that reads current state through a ref — the interval is created
 * once and must NOT be restarted on every keystroke, or it never fires.
 */
export function startAutoSave(
  getSnapshot: () => AutosavedDocument[],
  onError?: AutosaveErrorHandler,
) {
  stopAutoSave();
  // Embed mode (v0.10.0): the host owns the text — nothing is autosaved.
  if (!storageAllowed()) return;
  timer = setInterval(() => {
    void saveSnapshotToIDB(getSnapshot(), onError);
  }, AUTOSAVE_INTERVAL);
}

/** Stop autosaving */
export function stopAutoSave() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

/**
 * Persist THIS instance's snapshot. An empty snapshot (nothing dirty) clears
 * this instance's record instead — everything is on disk, so there is nothing
 * to recover and no reason to prompt (or linger) on next launch.
 */
export async function saveSnapshotToIDB(
  documents: AutosavedDocument[],
  onError?: AutosaveErrorHandler,
): Promise<boolean> {
  if (!storageAllowed()) return false;
  try {
    if (documents.length === 0) {
      await deleteAutosave(SELF_KEY);
      return true;
    }
    const data: InstanceSnapshot = { instanceId: INSTANCE_ID, documents, timestamp: Date.now() };
    await writeAutosave(SELF_KEY, data);
    return true;
  } catch (error) {
    // IndexedDB unavailable (Private Mode, quota exceeded, ...) — log and
    // hand the error to the caller so the UI can decide how to react.
    console.warn('Autosave unavailable (IndexedDB error):', error);
    onError?.('save', error);
    return false;
  }
}

// ─── Liveness (which instances are currently alive) ───
//
// Primary mechanism: the Web Locks API. Each instance holds an exclusive lock
// named by its id for its whole lifetime, so a peer can tell — DETERMINISTICALLY
// and with no timing window — whether we are alive by finding that lock
// unavailable. This replaces the old fixed 250 ms BroadcastChannel ping window,
// which misclassified a sibling whose main thread was busy (corpus validation,
// a heavy Schematron pass) as crashed and then deleted its live recovery record
// (audit P5). BroadcastChannel remains the fallback for browsers without locks.

const instanceLockName = (id: string): string => `${LIVENESS_LOCK_PREFIX}${id}`;

function locksAvailable(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function';
}

let responder: BroadcastChannel | null = null;
let selfLockHeld = false;

/**
 * Begin advertising this instance as alive. Call once on startup. Without it, a
 * live sibling would look dead and its open document would be wrongly offered
 * for recovery — and its record deleted — in a newly-opened tab.
 */
export function initAutosaveLiveness(): void {
  // Embed mode: no lock, no channel — an embedded instance has no record.
  if (!storageAllowed()) return;
  // Hold a lifetime lock so peers can detect us via the Web Locks API. The
  // callback returns a promise that never settles, so the lock stays held until
  // this page is destroyed (which releases it automatically).
  if (!selfLockHeld && locksAvailable()) {
    selfLockHeld = true;
    try {
      void navigator.locks.request(
        instanceLockName(INSTANCE_ID),
        { mode: 'exclusive' },
        () =>
          new Promise<never>(() => {
            /* held until page unload */
          }),
      );
    } catch {
      selfLockHeld = false;
    }
  }

  // Fallback liveness (no Web Locks): answer pings from other instances.
  if (responder || typeof BroadcastChannel === 'undefined') return;
  try {
    responder = new BroadcastChannel(LIVENESS_CHANNEL);
    responder.onmessage = (e: MessageEvent) => {
      if (e.data?.type === 'ping' && e.data.from !== INSTANCE_ID) {
        responder?.postMessage({ type: 'pong', from: INSTANCE_ID });
      }
    };
  } catch {
    responder = null;
  }
}

/**
 * Return the ids (among `candidateIds`) of instances that are currently alive.
 *
 * Prefers the Web Locks API: an instance is alive iff its lifetime lock is
 * unavailable (held). Deterministic, no timing window — a busy-but-alive
 * sibling can no longer be mistaken for crashed. Falls back to a
 * BroadcastChannel ping when Web Locks is unavailable. An empty result means
 * "none detected alive", so every candidate is offered (crash-safe).
 */
async function getLiveInstanceIds(candidateIds: string[]): Promise<Set<string>> {
  if (locksAvailable()) {
    const live = new Set<string>();
    await Promise.all(
      candidateIds.map(async (id) => {
        if (await isInstanceLockHeld(id)) live.add(id);
      }),
    );
    return live;
  }
  return getLiveInstanceIdsViaChannel();
}

/**
 * True when instance `id`'s lifetime lock is held (i.e. it is alive). `ifAvailable`
 * makes this non-blocking: a held lock yields a null grant (→ alive); a free
 * lock is granted momentarily (callback returns immediately, releasing it) → dead.
 */
function isInstanceLockHeld(id: string): Promise<boolean> {
  return navigator.locks
    .request(
      instanceLockName(id),
      { ifAvailable: true, mode: 'exclusive' },
      (lock) => lock === null,
    )
    .catch(() => false);
}

/**
 * BroadcastChannel fallback: ping and collect whoever answers within the
 * window. Returns an empty set when BroadcastChannel is unavailable.
 */
function getLiveInstanceIdsViaChannel(timeoutMs: number = LIVENESS_WAIT_MS): Promise<Set<string>> {
  const live = new Set<string>();
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(live);

  return new Promise((resolve) => {
    let ch: BroadcastChannel;
    try {
      ch = new BroadcastChannel(LIVENESS_CHANNEL);
    } catch {
      resolve(live);
      return;
    }
    ch.onmessage = (e: MessageEvent) => {
      if (e.data?.type === 'pong' && e.data.from !== INSTANCE_ID) {
        live.add(e.data.from);
      }
    };
    try {
      ch.postMessage({ type: 'ping', from: INSTANCE_ID });
    } catch {
      // ignore — resolve with whatever answered
    }
    setTimeout(() => {
      try {
        ch.close();
      } catch {
        /* already closed */
      }
      resolve(live);
    }, timeoutMs);
  });
}

// ─── Recovery ───

function migrateLegacy(
  value: LegacyMultiDoc | LegacySingleDoc | undefined,
): { documents: AutosavedDocument[]; timestamp: number } | null {
  if (!value) return null;
  if ('documents' in value) {
    return value.documents.length > 0
      ? { documents: value.documents, timestamp: value.timestamp }
      : null;
  }
  if (typeof value.content === 'string' && value.content.length > 0) {
    return {
      documents: [{ fileName: value.fileName ?? null, content: value.content }],
      timestamp: value.timestamp,
    };
  }
  return null;
}

/** A stored record as a recovery candidate; null when it holds no document. */
function snapshotOf(key: AutosaveKey, value: unknown): RecoverableSnapshot | null {
  if (key === AUTOSAVE_KEY) {
    // Pre-P2 legacy single record
    const migrated = migrateLegacy(value as LegacyMultiDoc | LegacySingleDoc | undefined);
    return migrated && { ...migrated, sourceKey: key, instanceId: null };
  }
  const snap = value as InstanceSnapshot | undefined;
  if (!snap?.documents?.length) return null;
  return {
    documents: snap.documents,
    timestamp: snap.timestamp,
    sourceKey: key,
    instanceId: snap.instanceId ?? null,
  };
}

/**
 * Read every OTHER instance's snapshot from IndexedDB (plus a migrated legacy
 * record if present). Deletes nothing — see RETENTION above. Pure of
 * liveness — see {@link pickRecoverable}.
 *
 * Exported for tests.
 */
export async function collectSnapshots(
  onError?: AutosaveErrorHandler,
): Promise<RecoverableSnapshot[]> {
  // Embed mode: another session's documents are never read (v0.10.0).
  if (!storageAllowed()) return [];
  try {
    const out: RecoverableSnapshot[] = [];
    for (const key of await autosaveKeys()) {
      if (key === SELF_KEY) continue;
      const snapshot = snapshotOf(key, await readAutosave(key));
      if (snapshot) out.push(snapshot);
    }
    return out;
  } catch (error) {
    console.warn('Autosave recovery unavailable (IndexedDB error):', error);
    onError?.('load', error);
    return [];
  }
}

/**
 * Every snapshot whose owning instance is NOT currently alive, newest first.
 * Legacy records (instanceId null) are always eligible. Pure — exported for
 * tests.
 */
export function pickRecoverable(
  candidates: RecoverableSnapshot[],
  liveIds: Set<string>,
): RecoverableSnapshot[] {
  return candidates
    .filter((c) => c.instanceId === null || !liveIds.has(c.instanceId)) // not owned by a live tab
    .sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Retrieve every recoverable snapshot from crashed/closed instances (newest
 * first; empty when there is none). Live instances are detected first so that
 * a document open in another tab is not offered here.
 */
export async function loadRecoverableSnapshots(
  onError?: AutosaveErrorHandler,
): Promise<RecoverableSnapshot[]> {
  if (!storageAllowed()) return [];
  // v0.12.1: first bring over what an earlier version left in its database.
  // Whatever could not be moved is offered from there.
  const unmoved = await moveAutosaves(getLiveInstanceIds);
  const candidates = await collectSnapshots(onError);
  for (const [key, value] of unmoved) {
    const snapshot = snapshotOf(key, value);
    if (snapshot && !candidates.some((c) => c.sourceKey === key)) candidates.push(snapshot);
  }
  if (candidates.length === 0) return [];
  // Only real (non-legacy) instance ids can be probed for liveness; legacy
  // records (instanceId null) are always eligible via pickRecoverable.
  const candidateIds = candidates
    .map((c) => c.instanceId)
    .filter((id): id is string => id !== null);
  const liveIds = await getLiveInstanceIds(candidateIds);
  return pickRecoverable(candidates, liveIds);
}

/**
 * Keep only `documents` in a dead instance's record (the ones that could not
 * be recovered), so they are offered again instead of being lost.
 */
export async function keepSnapshotDocuments(
  snapshot: RecoverableSnapshot,
  documents: AutosavedDocument[],
): Promise<void> {
  if (!storageAllowed()) return;
  try {
    if (!isAutosaveKey(snapshot.sourceKey)) return;
    if (documents.length === 0) {
      await deleteAutosave(snapshot.sourceKey);
    } else {
      await writeAutosave(snapshot.sourceKey, {
        instanceId: snapshot.instanceId,
        documents,
        timestamp: snapshot.timestamp,
      });
    }
    await forgetLegacyAutosave(snapshot.sourceKey);
  } catch {
    // Private Mode / storage gone — the record (if any) stays as it was.
  }
}

/** Delete a specific snapshot record (used when recovering or discarding). */
export async function clearSnapshotByKey(key: string): Promise<void> {
  if (!storageAllowed()) return;
  try {
    if (!isAutosaveKey(key)) return;
    await deleteAutosave(key);
    await forgetLegacyAutosave(key);
  } catch {
    // Ignore — Private Mode / already gone
  }
}

/** Clear THIS instance's snapshot (handles Private Mode). */
export async function clearAutoSave(): Promise<void> {
  await clearSnapshotByKey(SELF_KEY);
}
