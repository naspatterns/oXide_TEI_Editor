/**
 * What the embedding page sees of, and does to, the text view (v0.11.0):
 * highlights, places (line / xml:id / character range), cursor and click
 * events. In the embed chunk; XmlEditor adds `extension(docKey)` to the
 * editor of the shown document (embedMode.ts `setEmbedEditorExtension`).
 *
 * OFFSETS. The host counts UTF-16 units in the text it gets from getText /
 * getDocument. CodeMirror keeps every line break as one character, so while
 * the host's text still has CRLF line ends (until the first edit) the two
 * differ by one per CRLF — `toDocPos` / `toHostOffset` convert.
 */
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { elementPathAt, findElementByXmlId } from '../schema/xmlTokenizer';
import { contentFingerprint } from '../utils/contentFingerprint';
import {
  HIGHLIGHT_STYLES,
  LIMITS,
  ProtocolError,
  type ClickData,
  type CursorData,
  type HighlightSet,
  type HighlightStyle,
  type Place,
  type RevealParams,
  type TextRange,
} from './protocol';
import './editorBridge.css';

/** Debounce of the `cursor` event. */
export const CURSOR_DEBOUNCE_MS = 150;

// ─── Offsets ───

/** Offsets of the CRLF pairs of the last text asked about (one scan per text). */
let crlf: { text: string; at: number[] } = { text: '', at: [] };
function crlfOffsets(text: string): number[] {
  if (crlf.text !== text) {
    const at: number[] = [];
    for (let i = text.indexOf('\r\n'); i !== -1; i = text.indexOf('\r\n', i + 2)) at.push(i);
    crlf = { text, at };
  }
  return crlf.at;
}

/** How many leading items `test` holds for (it holds for a prefix of 0…length-1). */
function countWhile(length: number, test: (i: number) => boolean): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (test(mid)) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Offset in `text` (may have CRLF) → position in the editor. */
export function toDocPos(text: string, offset: number): number {
  const at = crlfOffsets(text);
  const end = Math.min(offset, text.length);
  // Between a CR and its LF counts as before the break (one position there).
  return end - countWhile(at.length, (i) => at[i]! < end);
}

/** Position in the editor → offset in `text` (may have CRLF). */
export function toHostOffset(text: string, pos: number): number {
  const at = crlfOffsets(text);
  return pos + countWhile(at.length, (i) => at[i]! - i < pos);
}

/** Sorted, with overlapping and touching ranges joined. */
function merged(ranges: readonly TextRange[]): TextRange[] {
  const out: TextRange[] = [];
  for (const r of [...ranges].sort((x, y) => x.from - y.from)) {
    const last = out[out.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}

// ─── Highlights ───

const LINE = Object.fromEntries(
  HIGHLIGHT_STYLES.map((s) => [
    s,
    Decoration.line({ class: `oxide-hl-line oxide-hl-${s}`, highlight: s }),
  ]),
) as Record<HighlightStyle, Decoration>;
const MARK = Object.fromEntries(
  HIGHLIGHT_STYLES.map((s) => [
    s,
    Decoration.mark({ class: `oxide-hl-mark oxide-hl-${s}`, highlight: s }),
  ]),
) as Record<HighlightStyle, Decoration>;

interface BuiltHighlights {
  ranges: Range<Decoration>[];
  applied: number;
  ignored: number;
}

/**
 * The decorations for `sets` in `doc`. Merged per style first, so the cost is
 * bounded by the document, not by how often the host repeats a line. Lines
 * and ranges outside the text (and empty ranges) are counted as ignored;
 * partly outside ones are cut.
 */
export function buildHighlights(
  doc: Text,
  sets: readonly HighlightSet[],
  toPos: (offset: number) => number = (o) => o,
  textLength: number = doc.length,
): BuiltHighlights {
  const lines = new Map<HighlightStyle, TextRange[]>();
  const spans = new Map<HighlightStyle, TextRange[]>();
  let applied = 0;
  let ignored = 0;
  const add = (to: typeof lines, style: HighlightStyle, range: TextRange | null) => {
    if (!range) {
      ignored++;
      return;
    }
    applied++;
    const list = to.get(style);
    if (list) list.push(range);
    else to.set(style, [range]);
  };
  for (const { style, lines: single = [], lineRanges = [], ranges = [] } of sets) {
    for (const n of single) add(lines, style, n > doc.lines ? null : { from: n, to: n });
    for (const { from, to } of lineRanges)
      add(lines, style, from > doc.lines ? null : { from, to: Math.min(to, doc.lines) });
    for (const r of ranges) {
      const from = toPos(Math.min(r.from, textLength));
      const to = toPos(Math.min(r.to, textLength));
      add(spans, style, to <= from ? null : { from, to });
    }
  }
  const ranges: Range<Decoration>[] = [];
  for (const [style, list] of lines)
    for (const { from, to } of merged(list))
      for (let n = from; n <= to; n++) ranges.push(LINE[style].range(doc.line(n).from));
  for (const [style, list] of spans)
    for (const { from, to } of merged(list)) ranges.push(MARK[style].range(from, to));
  return { ranges, applied, ignored };
}

const setHighlightsEffect = StateEffect.define<{ ranges: Range<Decoration>[]; append: boolean }>();

/** One instance for every editor: it keeps its value when the extensions are rebuilt. */
const highlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = tr.docChanged ? value.map(tr.changes) : value;
    for (const e of tr.effects)
      if (e.is(setHighlightsEffect))
        next = e.value.append
          ? next.update({ add: e.value.ranges, sort: true })
          : Decoration.set(e.value.ranges, true);
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** The highlight styles at `pos`: marks around it and marks of its line. */
export function highlightsAt(state: EditorState, pos: number): HighlightStyle[] {
  const set = state.field(highlightField, false);
  if (!set) return [];
  const line = state.doc.lineAt(pos);
  const found = new Set<HighlightStyle>();
  set.between(line.from, line.to, (from, to, deco) => {
    const style = (deco.spec as { highlight: HighlightStyle }).highlight;
    if (from === to || (from <= pos && pos <= to)) found.add(style);
  });
  return HIGHLIGHT_STYLES.filter((s) => found.has(s));
}

// ─── Places ───

/** 1-based line/column of a position. */
export function placeOf(doc: Text, pos: number, text: string): Place {
  const line = doc.lineAt(pos);
  return { line: line.number, column: pos - line.from + 1, offset: toHostOffset(text, pos) };
}

/** Editor positions a `reveal` stands for; null: no such xml:id. */
export function resolveTarget(doc: Text, text: string, target: RevealParams): TextRange | null {
  if (target.xmlId !== undefined) {
    const tag = findElementByXmlId(text, target.xmlId);
    return tag && { from: toDocPos(text, tag.offset), to: toDocPos(text, tag.offset + tag.length) };
  }
  if (target.range)
    return { from: toDocPos(text, target.range.from), to: toDocPos(text, target.range.to) };
  const line = doc.line(Math.min(target.line!, doc.lines));
  return {
    from: Math.min(line.from + (target.column ?? 1) - 1, line.to),
    to: line.to,
  };
}

// ─── The bridge ───

export interface BridgeListener {
  /** The caret or the selection moved (debounced), or the text under it changed. */
  cursor(view: EditorView, docKey: string): void;
  click(view: EditorView, docKey: string, pos: number): void;
}

/** A setHighlights call, kept to restore the marks when the view is rebuilt. */
interface AppliedCall {
  /** Fingerprint of the text (LF line ends) it was made for. */
  revision: string;
  ranges: Range<Decoration>[];
}

const revisionOf = (doc: Text): string => contentFingerprint(doc.toString());

export class EditorBridge {
  private readonly views = new Map<string, EditorView>();
  private readonly waiting = new Set<() => void>();
  private calls: AppliedCall[] = [];
  private items = 0;

  private listener: BridgeListener | null = null;

  /** Who gets the events (null: nobody). */
  listen(listener: BridgeListener | null): void {
    this.listener = listener;
  }

  /** For the editor showing `docKey` (document id + version). */
  readonly extension = (docKey: string): Extension => [
    highlightField,
    this.viewPlugin(docKey),
    EditorView.domEventHandlers({
      click: (event, view) => {
        if (event.button !== 0 || !view.state.selection.main.empty) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        this.listener?.click(view, docKey, pos ?? view.state.selection.main.head);
        return false;
      },
    }),
  ];

  private viewPlugin(docKey: string): Extension {
    const { views, waiting } = this;
    const moved = (view: EditorView) => this.listener?.cursor(view, docKey);
    const restore = (view: EditorView) => this.restore(view);
    return ViewPlugin.fromClass(
      class {
        private timer: ReturnType<typeof setTimeout> | undefined;
        constructor(private readonly view: EditorView) {
          views.set(docKey, view);
          // After the constructor: a view may not dispatch while it is built.
          queueMicrotask(() => {
            if (views.get(docKey) !== view) return;
            restore(view);
            [...waiting].forEach((check) => check());
          });
        }
        update(update: ViewUpdate) {
          if (!update.selectionSet && !update.docChanged) return;
          clearTimeout(this.timer);
          this.timer = setTimeout(() => moved(this.view), CURSOR_DEBOUNCE_MS);
        }
        destroy() {
          clearTimeout(this.timer);
          if (views.get(docKey) === this.view) views.delete(docKey);
        }
      },
    );
  }

  /** The view showing `docKey`, once it exists. */
  async viewFor(docKey: string, timeoutMs = 10_000): Promise<EditorView> {
    const ready = () => this.views.get(docKey);
    // Let a view created in this very task finish (see viewPlugin).
    await Promise.resolve();
    const now = ready();
    if (now) return now;
    return new Promise((resolve, reject) => {
      const finish = () => {
        const view = ready();
        if (!view) return;
        clearTimeout(timer);
        this.waiting.delete(finish);
        resolve(view);
      };
      const timer = setTimeout(() => {
        this.waiting.delete(finish);
        reject(new ProtocolError('failed', 'The text view did not open'));
      }, timeoutMs);
      this.waiting.add(finish);
    });
  }

  /** Forget the highlights (a new document was loaded). */
  forgetHighlights(): void {
    this.calls = [];
    this.items = 0;
  }

  setHighlights(
    view: EditorView,
    text: string,
    sets: readonly HighlightSet[],
    append: boolean,
  ): { applied: number; ignored: number } {
    const count = sets.reduce(
      (n, s) => n + (s.lines?.length ?? 0) + (s.lineRanges?.length ?? 0) + (s.ranges?.length ?? 0),
      0,
    );
    // Appending cannot get around the limit of one call.
    if (append && this.items + Math.max(count, 1) > LIMITS.maxHighlightItems)
      throw new ProtocolError('too-large', 'Too many highlights');
    const doc = view.state.doc;
    const built = buildHighlights(doc, sets, (o) => toDocPos(text, o), text.length);
    if (!append) this.forgetHighlights();
    this.items += Math.max(count, 1);
    this.calls.push({ revision: revisionOf(doc), ranges: built.ranges });
    view.dispatch({ effects: setHighlightsEffect.of({ ranges: built.ranges, append }) });
    return { applied: built.applied, ignored: built.ignored };
  }

  /** A rebuilt view of the same text gets its marks back (discarded edits). */
  private restore(view: EditorView): void {
    if (this.calls.length === 0 || view.state.field(highlightField, false)?.size) return;
    const revision = revisionOf(view.state.doc);
    const ranges = this.calls.filter((c) => c.revision === revision).flatMap((c) => c.ranges);
    if (ranges.length > 0)
      view.dispatch({ effects: setHighlightsEffect.of({ ranges, append: false }) });
  }

  /** Go to a place; returns where the caret is. */
  reveal(view: EditorView, text: string, target: RevealParams): Place {
    const found = resolveTarget(view.state.doc, text, target);
    if (!found) throw new ProtocolError('not-found', 'No element with this xml:id');
    const { from, to } = found;
    view.dispatch({
      selection: target.select ? { anchor: from, head: to } : { anchor: from },
      // The start of the target is what has to be visible.
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
    });
    if (target.focus !== false) view.focus();
    return placeOf(view.state.doc, from, text);
  }
}

// ─── Event data ───

let lastText: { doc: Text; text: string } | null = null;
/** `doc.toString()`, once per text. */
function textOf(doc: Text): string {
  if (lastText?.doc !== doc) lastText = { doc, text: doc.toString() };
  return lastText.text;
}

/**
 * The text on screen as the host knows it: `hostText` (what getText returns;
 * it may have CRLF line ends) if that is what is shown — it lags a moment
 * behind while the user types — else the editor's own text.
 */
export function hostTextOnScreen(state: EditorState, hostText: string): string {
  const text = textOf(state.doc);
  return hostText === text || hostText.replace(/\r\n?/g, '\n') === text ? hostText : text;
}

export function cursorData(state: EditorState, hostText: string, at?: number): CursorData {
  const text = textOf(state.doc);
  const host = hostTextOnScreen(state, hostText);
  const { from, to, head } = state.selection.main;
  const pos = at ?? head;
  const path = elementPathAt(text, pos);
  return {
    revision: contentFingerprint(host),
    ...placeOf(state.doc, pos, host),
    selection: { from: toHostOffset(host, from), to: toHostOffset(host, to) },
    element: path[path.length - 1] ?? null,
    path,
  };
}

export function clickData(state: EditorState, hostText: string, pos: number): ClickData {
  return { ...cursorData(state, hostText, pos), highlights: highlightsAt(state, pos) };
}
