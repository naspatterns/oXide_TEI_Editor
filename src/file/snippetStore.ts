/**
 * User snippets (v0.8.0, plan R6 item 4), stored in IndexedDB with the same
 * care as stored schemas (customSchemaStore.ts):
 * - every write is ONE readwrite transaction (`update`), so two tabs saving
 *   at the same time cannot overwrite each other's snippet;
 * - within a page, writes run one at a time (a delete right after a save is
 *   applied after it);
 * - every write returns whether it worked, and why not — the UI shows it.
 *
 * A snippet is TEXT. Its body is inserted into the document as typed; the
 * only markers are `${cursor}` (where the caret goes) and `${selection}`
 * (the selected text). Nothing is evaluated, nothing is rendered as HTML.
 */
import { storageAllowed } from '../embed/embedMode';
import { SNIPPETS_KEY } from '../storage/names';
import { readList as readStored, updateList as updateStored } from '../storage/records';
import { journalBegin, journalDone, journalEntries, type JournalOp } from './storageJournal';

export const MAX_SNIPPETS = 200;
export const MAX_SNIPPET_NAME = 80;
export const MAX_SNIPPET_BODY = 100_000;

export interface Snippet {
  id: string;
  name: string;
  body: string;
  /** Built-in snippets cannot be edited or deleted (copy one to change it). */
  builtIn?: boolean;
  savedAt?: number;
}

/** A few common TEI structures. Valid inside <body>/<div> of TEI Lite. */
export const BUILT_IN_SNIPPETS: readonly Snippet[] = [
  {
    id: 'builtin:div',
    name: 'Division with heading',
    body: '<div type="${cursor}">\n  <head></head>\n  <p>${selection}</p>\n</div>',
    builtIn: true,
  },
  {
    id: 'builtin:lg',
    name: 'Verse stanza (lg / l)',
    body: '<lg type="stanza">\n  <l>${cursor}${selection}</l>\n  <l></l>\n</lg>',
    builtIn: true,
  },
  {
    id: 'builtin:note',
    name: 'Note',
    body: '<note place="foot">${cursor}${selection}</note>',
    builtIn: true,
  },
  {
    id: 'builtin:choice-sic',
    name: 'Correction (choice / sic / corr)',
    body: '<choice><sic>${selection}</sic><corr>${cursor}</corr></choice>',
    builtIn: true,
  },
  {
    id: 'builtin:choice-abbr',
    name: 'Abbreviation (choice / abbr / expan)',
    body: '<choice><abbr>${selection}</abbr><expan>${cursor}</expan></choice>',
    builtIn: true,
  },
  {
    // <name type="person">, not <persName>: TEI Lite has no persName.
    id: 'builtin:name-person',
    name: 'Person name with reference (name type="person")',
    body: '<name type="person" ref="#${cursor}">${selection}</name>',
    builtIn: true,
  },
  {
    id: 'builtin:gap',
    name: 'Gap (illegible)',
    body: '<gap reason="illegible" quantity="${cursor}" unit="chars"/>',
    builtIn: true,
  },
  {
    id: 'builtin:pb',
    name: 'Page break',
    body: '<pb n="${cursor}"/>',
    builtIn: true,
  },
];

function isSnippet(v: unknown): v is Snippet {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return typeof r.id === 'string' && typeof r.name === 'string' && typeof r.body === 'string';
}

function asList(raw: unknown): Snippet[] {
  return Array.isArray(raw)
    ? raw
        .filter(isSnippet)
        .map((s) => ({ id: s.id, name: s.name, body: s.body, savedAt: s.savedAt }))
    : [];
}

// Embed mode (v0.10.0): the snippets a normal session stored are never read;
// snippets made in an embedded editor live in this page only.
let sessionList: unknown = undefined;
const readList = (): Promise<unknown> =>
  storageAllowed() ? readStored(SNIPPETS_KEY) : Promise.resolve(sessionList);
async function updateList(updater: (raw: unknown) => unknown): Promise<void> {
  if (storageAllowed()) return updateStored(SNIPPETS_KEY, updater);
  sessionList = updater(sessionList);
}

export type LoadSnippetsResult = { snippets: Snippet[]; failed: boolean };

/** The user's snippets, newest first. `failed` = storage could not be read. */
export async function loadSnippets(): Promise<LoadSnippetsResult> {
  try {
    // v0.10.1: writes that had not committed when the page went away.
    await replayJournal();
    return { snippets: asList(await readList()), failed: false };
  } catch {
    return { snippets: [], failed: true };
  }
}

/** Apply one journalled change to the list (the same rules as when it was made). */
function applyOp(list: Snippet[], op: JournalOp): Snippet[] {
  if (op.kind === 'snippet-delete') return list.filter((s) => s.id !== op.snippetId);
  if (op.kind !== 'snippet-put') return list;
  const record = { ...op.snippet };
  if (list.some((s) => s.id === record.id))
    return list.map((s) => (s.id === record.id ? record : s));
  if (!op.create || list.length >= MAX_SNIPPETS) return list;
  return [record, ...list];
}

/**
 * Replay journalled snippet writes that never committed (see
 * storageJournal.ts). Runs before every read, and once at start-up (main.tsx)
 * so the stored list is right even before the snippets dialog is opened.
 */
export async function replayJournal(): Promise<void> {
  if (!storageAllowed()) return;
  const ops = journalEntries().filter(
    (e) => e.kind === 'snippet-put' || e.kind === 'snippet-delete',
  );
  if (ops.length === 0) return;
  await enqueueWrite(async () => {
    await updateList((raw) => ops.reduce(applyOp, asList(raw)));
    for (const op of ops) journalDone(op.entry);
  });
}

export type SnippetWriteResult =
  | { ok: true }
  | { ok: false; reason: 'empty-name' | 'too-large' | 'too-many' | 'not-found' | 'storage' };

/** Why a name/body cannot be saved, or null. */
export function snippetProblem(name: string, body: string): 'empty-name' | 'too-large' | null {
  if (name.trim() === '') return 'empty-name';
  if (name.length > MAX_SNIPPET_NAME || body.length > MAX_SNIPPET_BODY) return 'too-large';
  return null;
}

let writeQueue: Promise<unknown> = Promise.resolve();
function enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(write, write);
  writeQueue = run.catch(() => undefined);
  return run;
}

const newId = () =>
  `user:${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;

/** Create (no id) or replace (id) a user snippet, atomically. */
export async function saveSnippet(input: {
  id?: string;
  name: string;
  body: string;
}): Promise<SnippetWriteResult & { id?: string }> {
  const problem = snippetProblem(input.name, input.body);
  if (problem) return { ok: false, reason: problem };
  if (input.id?.startsWith('builtin:')) return { ok: false, reason: 'not-found' };
  const record: Snippet = {
    id: input.id ?? newId(),
    name: input.name.trim(),
    body: input.body,
    savedAt: Date.now(),
  };
  // v0.10.1: journalled first, so a reload before the commit cannot lose it.
  const entry = storageAllowed()
    ? journalBegin({ kind: 'snippet-put', snippet: record, create: input.id === undefined })
    : null;
  return enqueueWrite(async () => {
    let outcome: SnippetWriteResult & { id?: string } = { ok: true };
    try {
      await updateList((raw) => {
        const list = asList(raw);
        if (input.id !== undefined) {
          if (!list.some((s) => s.id === input.id)) {
            outcome = { ok: false, reason: 'not-found' };
            return list;
          }
          outcome = { ok: true, id: record.id };
          return list.map((s) => (s.id === input.id ? record : s));
        }
        if (list.length >= MAX_SNIPPETS) {
          outcome = { ok: false, reason: 'too-many' };
          return list;
        }
        outcome = { ok: true, id: record.id };
        return [record, ...list];
      });
      journalDone(entry);
      return outcome;
    } catch {
      // Reported as failed: it must not come back on the next start.
      journalDone(entry);
      return { ok: false, reason: 'storage' };
    }
  });
}

export async function deleteSnippet(id: string): Promise<SnippetWriteResult> {
  const entry = storageAllowed() ? journalBegin({ kind: 'snippet-delete', snippetId: id }) : null;
  return enqueueWrite(async (): Promise<SnippetWriteResult> => {
    try {
      let found = false;
      await updateList((raw) => {
        const list = asList(raw);
        found = list.some((s) => s.id === id);
        return list.filter((s) => s.id !== id);
      });
      journalDone(entry);
      return found ? { ok: true } : { ok: false, reason: 'not-found' };
    } catch {
      // Reported as failed: it must not come back on the next start.
      journalDone(entry);
      return { ok: false, reason: 'storage' };
    }
  });
}

/** Why a write failed (the dialog words it in the UI language). */
export type SnippetProblem = Exclude<SnippetWriteResult, { ok: true }>['reason'];
