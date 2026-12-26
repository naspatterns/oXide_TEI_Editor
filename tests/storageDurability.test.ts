/**
 * v0.10.1 item 3: browser-storage writes a reload interrupts.
 *
 * An in-memory idb-keyval stands in for IndexedDB. "Interrupted" = the
 * `update` call never settles (the page went away mid-transaction); a
 * "reload" = fresh modules (vi.resetModules) over the same localStorage
 * and the same stored values.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
let interrupt = false;

vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async (key: string) => store.get(key)),
  set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  del: vi.fn(async (key: string) => void store.delete(key)),
  keys: vi.fn(async () => [...store.keys()]),
  update: vi.fn((key: string, updater: (old: unknown) => unknown) => {
    if (interrupt) return new Promise<void>(() => undefined);
    store.set(key, updater(store.get(key)));
    return Promise.resolve();
  }),
}));

const SCHEMAS = 'tei-editor-custom-schemas';
const SNIPPETS = 'oxide-user-snippets';
const schema = (id: string) => ({
  id,
  name: id,
  fileName: `${id}.rng`,
  rngXml: '<grammar/>',
  savedAt: 1,
});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store.clear();
  localStorage.clear();
  interrupt = false;
  vi.resetModules();
});
afterEach(() => {
  interrupt = false;
});

describe('storage journal', () => {
  it('records, lists and forgets entries; ignores junk', async () => {
    const j = await import('../src/file/storageJournal');
    const a = j.journalBegin({ kind: 'schema-remove', schemaId: 'custom_a' });
    const b = j.journalBegin({ kind: 'snippet-delete', snippetId: 'user:1' });
    expect(j.journalEntries().map((e) => e.kind)).toEqual(['schema-remove', 'snippet-delete']);
    j.journalDone(a);
    expect(j.journalEntries().map((e) => e.entry)).toEqual([b]);
    j.journalDiscard((op) => op.kind === 'snippet-delete');
    expect(j.journalEntries()).toEqual([]);
    expect(localStorage.getItem(j.JOURNAL_KEY)).toBe(null);
    localStorage.setItem(
      j.JOURNAL_KEY,
      '[{"kind":"schema-remove"},{"kind":"schema-remove","schemaId":"no-entry"},' +
        '{"kind":"nope","entry":"x"},{"kind":"snippet-put","entry":"y","snippet":{"id":"a"}},5]',
    );
    expect(j.journalEntries()).toEqual([]);
    localStorage.setItem(j.JOURNAL_KEY, '{not json');
    expect(j.journalEntries()).toEqual([]);
    j.journalDone(null); // no entry: nothing happens
  });
});

describe('schema removal', () => {
  it('a removal interrupted by a reload is applied on the next start', async () => {
    store.set(SCHEMAS, [schema('custom_gone'), schema('custom_kept')]);
    let s = await import('../src/schema/customSchemaStore');
    interrupt = true;
    void s.removeStoredSchema('custom_gone');
    await flush();
    expect((store.get(SCHEMAS) as { id: string }[]).map((r) => r.id)).toContain('custom_gone');
    // Reload.
    interrupt = false;
    vi.resetModules();
    s = await import('../src/schema/customSchemaStore');
    expect((await s.loadStoredSchemas()).map((r) => r.id)).toEqual(['custom_kept']);
    const j = await import('../src/file/storageJournal');
    expect(j.journalEntries()).toEqual([]);
  });

  it('uploading the schema again cancels a pending removal', async () => {
    store.set(SCHEMAS, [schema('custom_x')]);
    let s = await import('../src/schema/customSchemaStore');
    interrupt = true;
    void s.removeStoredSchema('custom_x');
    await flush();
    interrupt = false;
    vi.resetModules();
    s = await import('../src/schema/customSchemaStore');
    const { journalEntries } = await import('../src/file/storageJournal');
    // A new upload before the replay ran (e.g. from the file tree at start-up).
    const result = await s.saveStoredSchema({
      id: 'custom_x',
      name: 'x',
      fileName: 'x.rng',
      rngXml: '<grammar/>',
    });
    expect(result.stored).toBe(true);
    expect(journalEntries()).toEqual([]);
    expect((await s.loadStoredSchemas()).map((r) => r.id)).toEqual(['custom_x']);
  });

  it('a completed removal leaves no journal entry', async () => {
    store.set(SCHEMAS, [schema('custom_a')]);
    const s = await import('../src/schema/customSchemaStore');
    await s.removeStoredSchema('custom_a');
    const { journalEntries } = await import('../src/file/storageJournal');
    expect(journalEntries()).toEqual([]);
    expect(await s.loadStoredSchemas()).toEqual([]);
  });

  it('storing a schema counts as pending until it has committed', async () => {
    const s = await import('../src/schema/customSchemaStore');
    const p = await import('../src/file/pendingWrites');
    interrupt = true;
    void s.saveStoredSchema({ id: 'custom_big', name: 'big', fileName: 'big.rng', rngXml: '<g/>' });
    await flush();
    expect(p.pendingWriteCount()).toBe(1);
  });
});

describe('snippets', () => {
  it('a create and a delete interrupted by a reload are applied on the next start', async () => {
    let sn = await import('../src/file/snippetStore');
    const kept = await sn.saveSnippet({ name: 'kept', body: '<a/>' });
    const gone = await sn.saveSnippet({ name: 'gone', body: '<b/>' });
    const edited = await sn.saveSnippet({ name: 'edit-me', body: '<c/>' });
    expect(kept.ok && gone.ok && edited.ok).toBe(true);
    interrupt = true;
    void sn.deleteSnippet(gone.id!);
    void sn.saveSnippet({ name: 'fresh', body: '<d/>' });
    void sn.saveSnippet({ id: edited.id, name: 'edited', body: '<e/>' });
    await flush();
    // Reload.
    interrupt = false;
    vi.resetModules();
    sn = await import('../src/file/snippetStore');
    const { snippets, failed } = await sn.loadSnippets();
    expect(failed).toBe(false);
    expect(snippets.map((s) => s.name).sort()).toEqual(['edited', 'fresh', 'kept']);
    const { journalEntries } = await import('../src/file/storageJournal');
    expect(journalEntries()).toEqual([]);
  });

  it('replaying twice changes nothing (operations are idempotent)', async () => {
    let sn = await import('../src/file/snippetStore');
    interrupt = true;
    void sn.saveSnippet({ name: 'once', body: '<x/>' });
    await flush();
    const journal = localStorage.getItem('oxide-storage-journal');
    interrupt = false;
    vi.resetModules();
    sn = await import('../src/file/snippetStore');
    await sn.replayJournal();
    // Another tab replays the same entries (it read the journal earlier).
    localStorage.setItem('oxide-storage-journal', journal!);
    await sn.replayJournal();
    expect((store.get(SNIPPETS) as { name: string }[]).map((s) => s.name)).toEqual(['once']);
  });

  it('an edit of a snippet deleted meanwhile is not resurrected', async () => {
    const sn = await import('../src/file/snippetStore');
    const j = await import('../src/file/storageJournal');
    j.journalBegin({
      kind: 'snippet-put',
      snippet: { id: 'user:none', name: 'ghost', body: '<g/>' },
      create: false,
    });
    await sn.replayJournal();
    expect(store.get(SNIPPETS) ?? []).toEqual([]);
  });
});

describe('pending writes', () => {
  it('counts writes until they settle and guards unloading meanwhile', async () => {
    const p = await import('../src/file/pendingWrites');
    let finish!: () => void;
    let fail!: (e: Error) => void;
    const a = p.trackPendingWrite(new Promise<void>((r) => (finish = r)));
    const b = p.trackPendingWrite(new Promise<void>((_, r) => (fail = r)));
    expect(p.pendingWriteCount()).toBe(2);
    const target = new EventTarget() as unknown as Window;
    const remove = p.installPendingWriteGuard(target);
    const ask = () => {
      const e = new Event('beforeunload', { cancelable: true });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(ask()).toBe(true);
    finish();
    fail(new Error('quota'));
    await a;
    await b.catch(() => undefined);
    await flush();
    expect(p.pendingWriteCount()).toBe(0);
    expect(ask()).toBe(false);
    remove();
  });
});

describe('type-ahead hand-over', () => {
  it('hands the typed text over once, and only while fresh', async () => {
    vi.useFakeTimers();
    try {
      const t = await import('../src/hooks/typeAhead');
      t.setTypeAhead('abc');
      expect(t.takeTypeAhead()).toBe('abc');
      expect(t.takeTypeAhead()).toBe(null);
      t.setTypeAhead('late');
      vi.advanceTimersByTime(2500);
      expect(t.takeTypeAhead()).toBe(null);
      t.setTypeAhead('');
      expect(t.takeTypeAhead()).toBe(null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('types into a controlled field the way a keystroke does', async () => {
    const t = await import('../src/hooks/typeAhead');
    const input = document.createElement('input');
    input.value = 'x';
    const seen: string[] = [];
    input.addEventListener('input', () => seen.push(input.value));
    t.typeInto(input, 'yz');
    expect(input.value).toBe('xyz');
    expect(seen).toEqual(['xyz']);
    expect(input.selectionStart).toBe(3);
  });
});

describe('type-ahead reaches the dialog that opens', () => {
  it('useDialogFocus puts the held text into the initial field', async () => {
    const { render, screen } = await import('@testing-library/react');
    const { createElement, useState } = await import('react');
    const { useDialogFocus } = await import('../src/hooks/useDialogFocus');
    const { setTypeAhead } = await import('../src/hooks/typeAhead');
    function Dialog() {
      const [value, setValue] = useState('');
      const ref = useDialogFocus(true, () => undefined);
      return createElement(
        'div',
        { ref, role: 'dialog' },
        createElement('input', {
          'aria-label': 'search',
          'data-autofocus': true,
          value,
          onChange: (e: { target: { value: string } }) => setValue(e.target.value),
        }),
      );
    }
    setTypeAhead('note');
    render(createElement(Dialog));
    const input = screen.getByRole('textbox', { name: 'search' });
    expect(input).toHaveValue('note');
    expect(document.activeElement).toBe(input);
  });
});
