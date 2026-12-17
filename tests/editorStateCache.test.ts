/**
 * Per-document editor state cache (v0.7.1, plan R5 item 1).
 * The browser behaviour (scroll, folds, caret, Ln/Col) is in
 * e2e/editorState.spec.ts; this pins the safety rules of the cache itself.
 */
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { history, undo, undoDepth } from '@codemirror/commands';
import { codeFolding, foldEffect, foldedRanges } from '@codemirror/language';
import {
  captureEditorState,
  EditorStateCache,
  restorableState,
  selectionAt,
} from '../src/components/Editor/editorStateCache';

const extensions = [history(), codeFolding()];

function edited(text: string, insert: string, at: number) {
  let state = EditorState.create({ doc: text, extensions });
  state = state.update({
    changes: { from: at, insert },
    selection: { anchor: at + insert.length },
  }).state;
  return state;
}

/** Run `undo` on a state without a view. */
function undone(state: EditorState): EditorState {
  let next = state;
  undo({
    state,
    dispatch: (tr) => {
      next = tr.state;
    },
  });
  return next;
}

describe('editor state cache', () => {
  it('restores history, selection and folds onto the same text', () => {
    let state = edited('<a>\n<b/>\n</a>', 'X', 4);
    state = state.update({ effects: foldEffect.of({ from: 3, to: 10 }) }).state;
    const content = state.doc.toString();
    const entry = captureEditorState(state, content, 0, null)!;
    expect(entry).not.toBeNull();
    expect('doc' in entry.json).toBe(false); // the text is not kept twice

    const init = restorableState(entry, content, 0)!;
    const restored = EditorState.fromJSON(init.json, { extensions }, init.fields);
    expect(restored.doc.toString()).toBe(content);
    expect(restored.selection.main.head).toBe(5);
    expect(undoDepth(restored)).toBe(1);
    expect(foldedRanges(restored).size).toBe(1);
    expect(undone(restored).doc.toString()).toBe('<a>\n<b/>\n</a>');
  });

  it('never restores onto different text (no stale history, no resurrected text)', () => {
    const state = edited('<a>one</a>', 'X', 3);
    const entry = captureEditorState(state, state.doc.toString(), 0, null)!;
    expect(restorableState(entry, '<a>replaced</a>', 0)).toBeUndefined();
    // Same length, different text: still refused.
    expect(restorableState(entry, '<a>Yone</a>', 0)).toBeUndefined();
  });

  it('refuses a state whose text is not the document text', () => {
    const state = edited('<a>one</a>', 'X', 3);
    expect(captureEditorState(state, '<a>one</a>', 0, null)).toBeNull();
    expect(captureEditorState(state, '<a>Yone</a>', 0, null)).toBeNull();
  });

  it('a reload (documentVersion bump) discards the entry', () => {
    const state = edited('<a/>', 'X', 0);
    const entry = captureEditorState(state, state.doc.toString(), 0, null)!;
    expect(restorableState(entry, state.doc.toString(), 1)).toBeUndefined();
  });

  it("undo isolation: each document's entry carries only its own history", () => {
    const cache = new EditorStateCache();
    const a = edited('<a>alpha</a>', 'A', 3);
    const b = edited('<b>beta</b>', 'B', 3);
    cache.set('a', captureEditorState(a, a.doc.toString(), 0, null));
    cache.set('b', captureEditorState(b, b.doc.toString(), 0, null));
    const ia = restorableState(cache.get('a'), a.doc.toString(), 0)!;
    const ra = EditorState.fromJSON(ia.json, { extensions }, ia.fields);
    expect(undone(ra).doc.toString()).toBe('<a>alpha</a>');
    // A's entry can never be restored onto B's text.
    expect(restorableState(cache.get('a'), b.doc.toString(), 0)).toBeUndefined();
  });

  it('closing a tab drops its entry', () => {
    const cache = new EditorStateCache();
    const s = edited('<a/>', 'X', 0);
    cache.set('a', captureEditorState(s, s.doc.toString(), 0, null));
    cache.set('b', captureEditorState(s, s.doc.toString(), 0, null));
    cache.prune(['b']);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(1);
  });

  it('selectionAt places the caret at a line/column, clamped', () => {
    const text = 'ab\ncdef\ng';
    expect(selectionAt(text, 2, 3).main.head).toBe(5);
    expect(selectionAt(text, 2, 99).main.head).toBe(7);
    expect(selectionAt(text, 99, 1).main.head).toBe(8);
    expect(selectionAt(text, 1, 1).main.head).toBe(0);
  });
});
