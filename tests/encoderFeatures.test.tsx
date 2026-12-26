/**
 * Encoder conveniences (v0.8.0, plan R6 item 4): verse template, special-
 * character palette, user snippets.
 *
 * Gap (v0.7.2): no verse template in New Document, no way to insert a
 * character but the OS's own input methods, no snippets.
 */
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import { validateXml } from '../src/schema/xmlValidator';
import { detectSchemaIdFromContent } from '../src/utils/schemaDetector';
import { TEMPLATES, getTemplateContent } from '../src/file/templates';
import { expandSnippet, insertCharacters, insertSnippet } from '../src/utils/insertText';
import {
  BUILT_IN_SNIPPETS,
  MAX_SNIPPETS,
  MAX_SNIPPET_BODY,
  deleteSnippet,
  loadSnippets,
  saveSnippet,
} from '../src/file/snippetStore';
import {
  CHARACTERS,
  CHARACTER_GROUPS,
  characterReference,
  codePoints,
  searchCharacters,
} from '../src/components/Insert/characterTable';
import CharacterPalette from '../src/components/Insert/CharacterPalette';
import SnippetsDialog from '../src/components/Insert/SnippetsDialog';
import type { SchemaInfo } from '../src/types/schema';

// In-memory IndexedDB: `update` is one atomic read-modify-write.
const idb = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  failReads: false,
  failWrites: false,
}));
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async (k: string) => {
    await new Promise((r) => setTimeout(r, 0));
    if (idb.failReads) throw new DOMException('InvalidStateError');
    return idb.data.get(k);
  }),
  set: vi.fn(async (k: string, v: unknown) => {
    if (idb.failWrites) throw new DOMException('QuotaExceededError');
    idb.data.set(k, JSON.parse(JSON.stringify(v)));
  }),
  del: vi.fn(async (k: string) => void idb.data.delete(k)),
  keys: vi.fn(async () => [...idb.data.keys()]),
  update: vi.fn(async (k: string, updater: (old: unknown) => unknown) => {
    await new Promise((r) => setTimeout(r, 0));
    if (idb.failWrites) throw new DOMException('QuotaExceededError');
    idb.data.set(k, JSON.parse(JSON.stringify(updater(idb.data.get(k)))));
  }),
}));

// jsdom has no layout: the list scrolls the active option into view.
Element.prototype.scrollIntoView = function scrollIntoView() {};

beforeEach(() => {
  idb.data.clear();
  idb.failReads = false;
  idb.failWrites = false;
});
afterEach(() => cleanup());

let lite: SchemaInfo;
let all: SchemaInfo;
beforeAll(async () => {
  const engine = new SchemaEngine();
  lite = await engine.loadBuiltin('tei_lite');
  all = await engine.loadBuiltin('tei_all');
});

describe('verse template', () => {
  it('is offered in New Document', () => {
    expect(TEMPLATES.find((t) => t.id === 'verse')).toMatchObject({ name: 'Verse' });
  });

  it('is valid against built-in TEI Lite and TEI All, with no reference warnings', () => {
    const doc = getTemplateContent('verse');
    expect(doc).toContain('<lg type="stanza" n="1">');
    expect(doc).toContain('<l n="1">');
    expect(detectSchemaIdFromContent(doc)).toBe('tei_lite');
    expect(validateXml(doc, lite)).toEqual([]);
    expect(validateXml(doc, all)).toEqual([]);
    expect(validateXml(doc, lite, { references: true })).toEqual([]);
    expect(validateXml(doc, all, { references: true })).toEqual([]);
  });
});

describe('snippet expansion', () => {
  it('${selection} takes the selected text, ${cursor} places the caret', () => {
    expect(expandSnippet('<hi>${selection}</hi>', 'word')).toEqual({
      text: '<hi>word</hi>',
      cursor: 13,
    });
    expect(expandSnippet('<l>${cursor}</l>', '')).toEqual({ text: '<l></l>', cursor: 3 });
    expect(expandSnippet('<a>${cursor}${selection}</a>', 'x')).toEqual({
      text: '<a>x</a>',
      cursor: 3,
    });
    // the first ${cursor} wins, the rest are dropped
    expect(expandSnippet('${cursor}a${cursor}b', '')).toEqual({ text: 'ab', cursor: 0 });
  });

  it('selected text that looks like a marker is inserted verbatim (not re-expanded)', () => {
    expect(expandSnippet('[${selection}]', '${cursor}${selection}')).toEqual({
      text: '[${cursor}${selection}]',
      cursor: 23,
    });
  });

  it('every built-in snippet is valid TEI Lite and TEI All in its place once filled in', () => {
    const TEI = (body: string) =>
      `<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>t</title></titleStmt><publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader><text><body>${body}</body></text></TEI>`;
    for (const s of BUILT_IN_SNIPPETS) {
      const filler = /quantity|n="\$\{cursor/.test(s.body) ? '3' : 'x';
      const { text } = expandSnippet(s.body.replace('${cursor}', filler), 'text');
      const block = /^<(div|lg)/.test(text);
      const doc = TEI(block ? text : `<p>${text}</p>`);
      expect([s.id, validateXml(doc, lite).map((e) => e.message)]).toEqual([s.id, []]);
      expect([s.id, validateXml(doc, all).map((e) => e.message)]).toEqual([s.id, []]);
    }
  });
});

describe('insertion into the editor', () => {
  const view = (doc: string, anchor: number, head = anchor) =>
    new EditorView({
      state: EditorState.create({ doc, selection: { anchor, head } }),
      parent: document.body,
    });

  it('a character replaces the selection, caret after it, one undoable input', () => {
    const v = view('abc def', 4, 7);
    insertCharacters(v, 'ā');
    expect(v.state.doc.toString()).toBe('abc ā');
    expect(v.state.selection.main.head).toBe(5);
    v.destroy();
  });

  it('a combining sequence goes in whole', () => {
    const v = view('r', 1);
    insertCharacters(v, '̥');
    expect(v.state.doc.toString()).toBe('r̥');
    v.destroy();
  });

  it('a snippet wraps the selection and puts the caret at ${cursor}', () => {
    const v = view('one teh two', 4, 7);
    insertSnippet(v, '<choice><sic>${selection}</sic><corr>${cursor}</corr></choice>');
    expect(v.state.doc.toString()).toBe('one <choice><sic>teh</sic><corr></corr></choice> two');
    expect(v.state.selection.main.head).toBe('one <choice><sic>teh</sic><corr>'.length);
    v.destroy();
  });
});

describe('character table', () => {
  it('entries are unique per group, names lower case, groups known', () => {
    const seen = new Set<string>();
    for (const e of CHARACTERS) {
      const key = `${e.group}:${e.char}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(e.name).toBe(e.name.toLowerCase());
      expect(CHARACTER_GROUPS).toContain(e.group);
    }
    expect(CHARACTERS.length).toBeGreaterThan(150);
  });

  it('search by name words, alias, code point or the character', () => {
    expect(searchCharacters('a macron').map((e) => e.char)).toContain('ā');
    expect(searchCharacters('dot below').map((e) => e.char)).toEqual(
      expect.arrayContaining(['ṛ', 'ṭ', 'ḍ', 'ṇ', 'ṣ']),
    );
    expect(searchCharacters('visarga').map((e) => e.char)).toContain('ḥ');
    expect(searchCharacters('U+0101').map((e) => e.char)).toEqual(['ā']);
    expect(searchCharacters('ā')[0].char).toBe('ā');
    expect(searchCharacters('zero width joiner')[0].char).toBe('\u200d');
    // one-letter words are letters, not substrings of "letter"
    expect(searchCharacters('dot below r').map((e) => e.char)).toEqual(['ṛ', 'Ṛ', 'ṝ']);
    expect(searchCharacters('macron')[0].name).toContain('macron');
    expect(searchCharacters('no such thing')).toEqual([]);
    expect(searchCharacters('')).toHaveLength(CHARACTERS.length);
  });

  it('code points and character references', () => {
    expect(codePoints('r̥')).toBe('U+0072 U+0325');
    expect(characterReference('‍')).toBe('&#x200D;');
    expect(characterReference('𝔄')).toBe('&#x1D504;');
  });
});

describe('CharacterPalette', () => {
  // (the group <select> has <option>s too)
  const charOptions = () =>
    within(screen.getByRole('listbox', { name: 'Characters' })).getAllByRole('option');

  it('is a modal dialog with focus in the search field', () => {
    render(<CharacterPalette open onClose={() => {}} onInsert={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('combobox', { name: /Search characters/ })).toHaveFocus();
  });

  it('search, arrows and Enter insert the active character', () => {
    const onInsert = vi.fn();
    render(<CharacterPalette open onClose={() => {}} onInsert={onInsert} />);
    const search = screen.getByRole('combobox', { name: /Search characters/ });
    fireEvent.change(search, { target: { value: 'macron' } });
    const options = charOptions();
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(search).toHaveAttribute('aria-activedescendant', options[0].id);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(charOptions()[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onInsert).toHaveBeenCalledWith(searchCharacters('macron')[1].char);
  });

  it('the Enter that ends an IME composition does not insert', () => {
    const onInsert = vi.fn();
    render(<CharacterPalette open onClose={() => {}} onInsert={onInsert} />);
    const search = screen.getByRole('combobox', { name: /Search characters/ });
    fireEvent.keyDown(search, { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
    expect(onInsert).not.toHaveBeenCalled();
  });

  it('a click inserts without taking focus; reference form on request', () => {
    const onInsert = vi.fn();
    render(<CharacterPalette open onClose={() => {}} onInsert={onInsert} />);
    const search = screen.getByRole('combobox', { name: /Search characters/ });
    fireEvent.change(search, { target: { value: 'zero width joiner' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /character reference/ }));
    const option = charOptions()[0];
    expect(fireEvent.mouseDown(option)).toBe(false); // default prevented → focus stays
    fireEvent.click(option);
    expect(onInsert).toHaveBeenCalledWith('&#x200D;');
  });

  it('Escape closes; nothing matched → Insert disabled', () => {
    const onClose = vi.fn();
    render(<CharacterPalette open onClose={onClose} onInsert={() => {}} />);
    const search = screen.getByRole('combobox', { name: /Search characters/ });
    fireEvent.change(search, { target: { value: 'qqqq' } });
    expect(screen.getByRole('button', { name: 'Insert' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('snippet store', () => {
  it('create, edit, delete — atomically, newest first', async () => {
    const a = await saveSnippet({ name: ' A ', body: '<a/>' });
    const b = await saveSnippet({ name: 'B', body: '<b/>' });
    expect(a.ok && b.ok).toBe(true);
    expect((await loadSnippets()).snippets.map((s) => s.name)).toEqual(['B', 'A']);
    expect(await saveSnippet({ id: a.id, name: 'A2', body: '<a2/>' })).toMatchObject({
      ok: true,
      id: a.id,
    });
    expect((await loadSnippets()).snippets.map((s) => s.body)).toEqual(['<b/>', '<a2/>']);
    expect(await deleteSnippet(b.id!)).toEqual({ ok: true });
    expect((await loadSnippets()).snippets.map((s) => s.name)).toEqual(['A2']);
  });

  it('parallel saves are all kept (no lost update)', async () => {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => saveSnippet({ name: `s${i}`, body: 'x' })),
    );
    expect((await loadSnippets()).snippets).toHaveLength(10);
  });

  it('refusals: empty name, too large, too many, unknown id, built-ins', async () => {
    expect(await saveSnippet({ name: '  ', body: 'x' })).toEqual({
      ok: false,
      reason: 'empty-name',
    });
    expect(await saveSnippet({ name: 'big', body: 'x'.repeat(MAX_SNIPPET_BODY + 1) })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(await saveSnippet({ id: 'user:gone', name: 'n', body: 'x' })).toEqual({
      ok: false,
      reason: 'not-found',
    });
    expect(await saveSnippet({ id: 'builtin:pb', name: 'n', body: 'x' })).toEqual({
      ok: false,
      reason: 'not-found',
    });
    expect(await deleteSnippet('builtin:pb')).toEqual({ ok: false, reason: 'not-found' });
    idb.data.set(
      'oxide-user-snippets',
      Array.from({ length: MAX_SNIPPETS }, (_, i) => ({
        id: `user:${i}`,
        name: `n${i}`,
        body: 'x',
      })),
    );
    expect(await saveSnippet({ name: 'one more', body: 'x' })).toEqual({
      ok: false,
      reason: 'too-many',
    });
  });

  it('storage failures are reported, not thrown', async () => {
    idb.failWrites = true;
    expect(await saveSnippet({ name: 'n', body: 'x' })).toEqual({ ok: false, reason: 'storage' });
    expect(await deleteSnippet('user:1')).toEqual({ ok: false, reason: 'storage' });
    idb.failReads = true;
    expect(await loadSnippets()).toEqual({ snippets: [], failed: true });
  });

  it('damaged records are ignored', async () => {
    idb.data.set('oxide-user-snippets', [
      { id: 'user:1', name: 'ok', body: 'x' },
      { id: 2 },
      null,
      'junk',
    ]);
    expect((await loadSnippets()).snippets.map((s) => s.name)).toEqual(['ok']);
  });
});

describe('SnippetsDialog', () => {
  it('lists user snippets before the built-ins; built-ins are read-only (Copy…)', async () => {
    await saveSnippet({ name: 'Mine', body: '<mine/>' });
    render(<SnippetsDialog open onClose={() => {}} onInsert={() => {}} />);
    await screen.findByText('Mine');
    const names = screen.getAllByRole('option').map((o) => o.textContent);
    expect(names[0]).toContain('Mine');
    expect(names).toHaveLength(BUILT_IN_SNIPPETS.length + 1);
    expect(screen.getByRole('button', { name: 'Edit…' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search snippets' }), {
      key: 'ArrowDown',
    });
    expect(screen.queryByRole('button', { name: 'Edit…' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy…' })).toBeInTheDocument();
  });

  it('create → appears and inserts with Enter', async () => {
    const onInsert = vi.fn();
    render(<SnippetsDialog open onClose={() => {}} onInsert={onInsert} />);
    fireEvent.click(screen.getByRole('button', { name: 'New…' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: 'Stanza' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), {
      target: { value: '<lg>${cursor}</lg>' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByTestId('snippets-message')).toHaveTextContent('Saved “Stanza”.');
    const search = screen.getByRole('combobox', { name: 'Search snippets' });
    fireEvent.change(search, { target: { value: 'stanza' } });
    // user's first, then the built-in "Verse stanza"
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Stanza');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onInsert).toHaveBeenCalledWith('<lg>${cursor}</lg>');
  });

  it('an HTML-looking body is shown as text, never as markup', async () => {
    await saveSnippet({
      name: 'Danger',
      body: '<img src=x onerror="alert(1)"><script>x()</script>',
    });
    const { container } = render(<SnippetsDialog open onClose={() => {}} onInsert={() => {}} />);
    await screen.findByText('Danger');
    expect(container.querySelector('img, script')).toBeNull();
    expect(screen.getByLabelText('Text of Danger')).toHaveTextContent(
      '<img src=x onerror="alert(1)"><script>x()</script>',
    );
  });

  it('delete asks inline (Keep focused), Escape goes back, Delete removes', async () => {
    await saveSnippet({ name: 'Old', body: 'x' });
    const onClose = vi.fn();
    render(<SnippetsDialog open onClose={onClose} onInsert={() => {}} />);
    await screen.findByText('Old');
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }));
    expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Old')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByTestId('snippets-message')).toHaveTextContent('Deleted “Old”.');
    await waitFor(() => expect(screen.queryByText('Old')).toBeNull());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('a failed save keeps the form and says why; unreadable storage is shown', async () => {
    idb.failWrites = true;
    render(<SnippetsDialog open onClose={() => {}} onInsert={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'New…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const msg = await screen.findByRole('alert');
    expect(msg).toHaveTextContent(/could not be saved/);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('n');
    cleanup();
    idb.failReads = true;
    render(<SnippetsDialog open onClose={() => {}} onInsert={() => {}} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be read/);
    expect(screen.getAllByRole('option')).toHaveLength(BUILT_IN_SNIPPETS.length);
  });
});
