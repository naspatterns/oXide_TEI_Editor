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
import { get, update } from 'idb-keyval';
import { storageAllowed } from '../embed/embedMode';

const STORE_KEY = 'oxide-user-snippets';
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
  storageAllowed() ? get<unknown>(STORE_KEY) : Promise.resolve(sessionList);
async function updateList(updater: (raw: unknown) => unknown): Promise<void> {
  if (storageAllowed()) return update<unknown>(STORE_KEY, updater);
  sessionList = updater(sessionList);
}

export type LoadSnippetsResult = { snippets: Snippet[]; failed: boolean };

/** The user's snippets, newest first. `failed` = storage could not be read. */
export async function loadSnippets(): Promise<LoadSnippetsResult> {
  try {
    return { snippets: asList(await readList()), failed: false };
  } catch {
    return { snippets: [], failed: true };
  }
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
  return enqueueWrite(async () => {
    let outcome: SnippetWriteResult & { id?: string } = { ok: true };
    try {
      await updateList((raw) => {
        const list = asList(raw);
        const record: Snippet = {
          id: input.id ?? newId(),
          name: input.name.trim(),
          body: input.body,
          savedAt: Date.now(),
        };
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
      return outcome;
    } catch {
      return { ok: false, reason: 'storage' };
    }
  });
}

export async function deleteSnippet(id: string): Promise<SnippetWriteResult> {
  return enqueueWrite(async (): Promise<SnippetWriteResult> => {
    try {
      let found = false;
      await updateList((raw) => {
        const list = asList(raw);
        found = list.some((s) => s.id === id);
        return list.filter((s) => s.id !== id);
      });
      return found ? { ok: true } : { ok: false, reason: 'not-found' };
    } catch {
      return { ok: false, reason: 'storage' };
    }
  });
}

export const SNIPPET_PROBLEM_TEXT: Record<
  Exclude<SnippetWriteResult, { ok: true }>['reason'],
  string
> = {
  'empty-name': 'Give the snippet a name.',
  'too-large': `The snippet is too large (name up to ${MAX_SNIPPET_NAME} characters, text up to ${MAX_SNIPPET_BODY.toLocaleString('en')}).`,
  'too-many': `You already have ${MAX_SNIPPETS} snippets — delete one first.`,
  'not-found': 'That snippet no longer exists (deleted in another tab?).',
  storage:
    'The snippet could not be saved: the browser storage is not available (private mode, or full).',
};
