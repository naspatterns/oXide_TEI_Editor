/**
 * Insert text at the editor's selection (v0.8.0): special characters and
 * snippets. Pure text — nothing is evaluated.
 *
 * Snippet markers: `${selection}` becomes the selected text (so a snippet
 * can wrap it), `${cursor}` is where the caret ends up (first one; the
 * others are removed). Without `${cursor}` the caret goes after the text.
 * A plain character has no markers: it replaces the selection, like typing.
 */
import type { EditorView } from '@codemirror/view';

export interface Insertion {
  text: string;
  /** Caret offset inside `text`. */
  cursor: number;
}

export function expandSnippet(body: string, selected: string): Insertion {
  const CURSOR = '${cursor}';
  // Split on the markers so text inside the selection is never re-scanned.
  const parts = body.split(/(\$\{cursor\}|\$\{selection\})/);
  let text = '';
  let cursor = -1;
  for (const part of parts) {
    if (part === CURSOR) {
      if (cursor === -1) cursor = text.length;
    } else if (part === '${selection}') {
      text += selected;
    } else {
      text += part;
    }
  }
  return { text, cursor: cursor === -1 ? text.length : cursor };
}

/**
 * Replace the main selection with `insertion` and put the caret where it
 * says. One undo step; userEvent "input" so it behaves like typing.
 */
export function insertIntoView(view: EditorView, insertion: Insertion): void {
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: insertion.text },
    selection: { anchor: from + insertion.cursor },
    userEvent: 'input',
    scrollIntoView: true,
  });
  view.focus();
}

/** A snippet at the selection (the selected text fills `${selection}`). */
export function insertSnippet(view: EditorView, body: string): void {
  const { from, to } = view.state.selection.main;
  insertIntoView(view, expandSnippet(body, view.state.sliceDoc(from, to)));
}

/** One character (or a few code points) at the selection. */
export function insertCharacters(view: EditorView, chars: string): void {
  insertIntoView(view, { text: chars, cursor: chars.length });
}
