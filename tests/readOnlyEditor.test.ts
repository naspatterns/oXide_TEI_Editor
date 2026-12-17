import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { createEditorExtensions, readOnlyExtensions } from '../src/components/Editor/extensions';

describe('read-only editor (embed mode, v0.10.0)', () => {
  it('drops every document change, keeps selection changes', () => {
    const state = EditorState.create({ doc: '<a/>', extensions: readOnlyExtensions() });
    expect(state.readOnly).toBe(true);
    const tr = state.update({ changes: { from: 0, insert: 'x' } });
    expect(tr.state.doc.toString()).toBe('<a/>');
    expect(state.update({ selection: { anchor: 2 } }).state.selection.main.head).toBe(2);
  });

  it('is marked for assistive technology', () => {
    const view = new EditorView({
      state: EditorState.create({ doc: '<a/>', extensions: readOnlyExtensions() }),
    });
    expect(view.contentDOM.getAttribute('aria-readonly')).toBe('true');
    view.destroy();
  });

  it('createEditorExtensions adds it only when asked', () => {
    const plain = createEditorExtensions(null);
    const ro = createEditorExtensions(null, undefined, false, null, {}, { readOnly: true });
    expect(ro.length).toBe(plain.length + readOnlyExtensions().length);
    const state = EditorState.create({ doc: '<a/>', extensions: ro });
    expect(state.update({ changes: { from: 0, insert: 'x' } }).state.doc.toString()).toBe('<a/>');
  });
});
