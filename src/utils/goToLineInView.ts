import { EditorView } from '@codemirror/view';

/**
 * Move the cursor to a 1-based line (and column) in a CodeMirror view and
 * scroll it into view.
 *
 * The line is CLAMPED to the document's [1, doc.lines] range. CodeMirror's
 * `Text.line()` throws `RangeError` for an out-of-range line, which is
 * reachable in normal use — e.g. an AI "go to line N" action, or a stored
 * error/line number targeting a document that has since been shrunk. The
 * try/catch is a final backstop (e.g. a NaN line).
 *
 * Single source of truth for jumping to a line (XmlEditor serves EditorContext
 * reveal requests with it). It replaced a second, unclamped copy in the removed
 * useEditorActions hook, which threw (audit #4).
 */
export function goToLineInView(view: EditorView, line: number, column?: number): void {
  try {
    const targetLine = Math.max(1, Math.min(line, view.state.doc.lines));
    const lineInfo = view.state.doc.line(targetLine);
    // Column (1-based, v0.7.1) clamped into the line.
    const offset = column && column > 1 ? Math.min(column - 1, lineInfo.length) : 0;
    view.dispatch({
      selection: { anchor: lineInfo.from + offset },
      effects: EditorView.scrollIntoView(lineInfo.from + offset, { y: 'center' }),
    });
    view.focus();
  } catch (e) {
    console.warn('goToLine failed:', e);
  }
}
