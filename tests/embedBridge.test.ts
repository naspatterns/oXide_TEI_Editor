/** The text view as an embedding page uses it (v0.11.0), on real editors. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState, Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  CURSOR_DEBOUNCE_MS,
  EditorBridge,
  buildHighlights,
  clickData,
  cursorData,
  highlightsAt,
  hostTextOnScreen,
  resolveTarget,
  toDocPos,
  toHostOffset,
} from '../src/embed/editorBridge';
import { LIMITS } from '../src/embed/protocol';
import { elementPathAt, findElementByXmlId } from '../src/schema/xmlTokenizer';
import { contentFingerprint } from '../src/utils/contentFingerprint';

// jsdom has no layout; CodeMirror measures after scrolling.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

const views: EditorView[] = [];
function open(bridge: EditorBridge, key: string, doc: string) {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [bridge.extension(key)] }),
    parent: document.body,
  });
  views.push(view);
  return view;
}
afterEach(() => {
  views.splice(0).forEach((v) => v.destroy());
  vi.useRealTimers();
});

/** [text of the line, classes] of every marked line, and the marked spans. */
const marks = (view: EditorView) => ({
  lines: [...view.dom.querySelectorAll('.oxide-hl-line')].map((e) => e.textContent),
  spans: [...view.dom.querySelectorAll('.oxide-hl-mark')].map((e) => e.textContent),
});

describe('offsets with CRLF line ends', () => {
  const crlf = 'ab\r\nc\r\n\r\nd';
  const doc = Text.of(crlf.split(/\r\n/));
  it('maps every place back and forth', () => {
    for (let pos = 0; pos <= doc.length; pos++) {
      const offset = toHostOffset(crlf, pos);
      expect(crlf.slice(0, offset).replace(/\r\n/g, '\n').length, `pos ${pos}`).toBe(pos);
      expect(toDocPos(crlf, offset)).toBe(pos);
    }
  });
  it('between CR and LF: the place before the break; past the end: the end', () => {
    expect(toDocPos(crlf, 3)).toBe(2);
    expect(toDocPos(crlf, 4)).toBe(3);
    expect(toDocPos(crlf, 999)).toBe(doc.length);
  });
  it('plain LF text: unchanged', () => {
    expect(toDocPos('a\nb', 2)).toBe(2);
    expect(toHostOffset('a\nb', 2)).toBe(2);
  });
});

describe('element path and xml:id', () => {
  const xml =
    '<?xml version="1.0"?><!-- <x> --><a xml:id="r"><b n="1>2"/><c xml:id=\'c1\'>t</c>u</a>';
  const path = (at: string, add = 0) =>
    elementPathAt(xml, xml.indexOf(at) + add).map((e) => e.name + (e.xmlId ? `#${e.xmlId}` : ''));
  it('root first; inside a tag counts as that element', () => {
    expect(path('t</c>')).toEqual(['a#r', 'c#c1']);
    expect(path('<b', 2)).toEqual(['a#r', 'b']);
    expect(path('</c>', 2)).toEqual(['a#r', 'c#c1']);
    expect(path('u</a>')).toEqual(['a#r']);
    expect(path('<a xml', 0)).toEqual([]);
    expect(path('<x>', 1)).toEqual([]);
    expect(elementPathAt(xml, xml.length)).toEqual([]);
  });
  it('finds the start tag by id, not text that looks like it', () => {
    const doc = '<a><!-- <p xml:id="x"/> -->x<p n="x"/><p xml:id="x">1</p><p xml:id="x">2</p></a>';
    expect(findElementByXmlId(doc, 'x')!.offset).toBe(doc.indexOf('<p xml:id="x">1'));
    expect(findElementByXmlId(doc, 'y')).toBeNull();
    expect(findElementByXmlId(doc, '')).toBeNull();
  });
});

describe('highlights', () => {
  it('lines, line ranges and character ranges; outside the text is ignored', async () => {
    const bridge = new EditorBridge();
    const text = 'one\ntwo\nthree\nfour';
    const view = open(bridge, 'k', text);
    const r = bridge.setHighlights(
      view,
      text,
      [
        { style: 'changed', lines: [1, 99], lineRanges: [{ from: 3, to: 100 }] },
        {
          style: 'info',
          ranges: [
            { from: 4, to: 6 },
            { from: 5, to: 7 },
            { from: 9, to: 9 },
            { from: 500, to: 600 },
          ],
        },
      ],
      false,
    );
    expect(r).toEqual({ applied: 4, ignored: 3 });
    expect(marks(view)).toEqual({ lines: ['one', 'three', 'four'], spans: ['two'] });
    expect(view.dom.querySelector('.oxide-hl-line')!.className).toContain('oxide-hl-changed');
    expect(highlightsAt(view.state, 5)).toEqual(['info']);
    expect(highlightsAt(view.state, 0)).toEqual(['changed']);
  });

  it('replace, append, clear', () => {
    const bridge = new EditorBridge();
    const text = 'one\ntwo\nthree';
    const view = open(bridge, 'k', text);
    bridge.setHighlights(view, text, [{ style: 'changed', lines: [1] }], false);
    bridge.setHighlights(view, text, [{ style: 'added', lines: [2] }], true);
    expect(marks(view).lines).toEqual(['one', 'two']);
    bridge.setHighlights(view, text, [{ style: 'added', lines: [3] }], false);
    expect(marks(view).lines).toEqual(['three']);
    bridge.setHighlights(view, text, [], false);
    expect(marks(view).lines).toEqual([]);
  });

  it('stay on their line while the user types', () => {
    const bridge = new EditorBridge();
    const text = 'one\ntwo';
    const view = open(bridge, 'k', text);
    bridge.setHighlights(view, text, [{ style: 'changed', lines: [2] }], false);
    view.dispatch({ changes: { from: 0, insert: 'zero\n' } });
    expect(marks(view).lines).toEqual(['two']);
  });

  it('come back when the same text is shown again, not on another text', async () => {
    const bridge = new EditorBridge();
    const text = 'one\ntwo\nthree';
    const first = open(bridge, 'd-0', text);
    bridge.setHighlights(first, text, [{ style: 'changed', lines: [2] }], false);
    bridge.setHighlights(first, text, [{ style: 'info', lines: [3] }], true);
    first.destroy();
    const same = open(bridge, 'd-1', text);
    const other = open(bridge, 'd-2', 'one\n2\nthree');
    await Promise.resolve();
    expect(marks(same).lines).toEqual(['two', 'three']);
    expect(marks(other).lines).toEqual([]);
    bridge.forgetHighlights();
    const later = open(bridge, 'd-3', text);
    await Promise.resolve();
    expect(marks(later).lines).toEqual([]);
  });

  it('appending cannot exceed the limit of one call; replacing starts over', () => {
    const bridge = new EditorBridge();
    const text = 'x';
    const view = open(bridge, 'k', text);
    const many = Array.from({ length: LIMITS.maxHighlightItems }, () => 1);
    bridge.setHighlights(view, text, [{ style: 'info', lines: many }], false);
    expect(() =>
      bridge.setHighlights(view, text, [{ style: 'info', lines: [1] }], true),
    ).toThrowError(expect.objectContaining({ code: 'too-large' }) as Error);
    bridge.setHighlights(view, text, [{ style: 'info', lines: many }], false);
    // Empty appended calls count too: they would otherwise pile up.
    expect(() => bridge.setHighlights(view, text, [], true)).toThrow();
  });

  it('merged before drawing: 20,000 overlapping ranges cost one mark', () => {
    const doc = Text.of(['x'.repeat(100)]);
    const ranges = Array.from({ length: 20_000 }, (_, i) => ({ from: i % 50, to: (i % 50) + 10 }));
    const lineRanges = Array.from({ length: 1000 }, () => ({ from: 1, to: 10_000_000 }));
    const built = buildHighlights(doc, [{ style: 'info', ranges, lineRanges }]);
    expect(built.ranges).toHaveLength(2);
    expect(built.applied).toBe(21_000);
  });

  it('CRLF text: offsets are those of the host', () => {
    const bridge = new EditorBridge();
    const text = 'one\r\ntwo\r\nthree';
    const view = open(bridge, 'k', text);
    const from = text.indexOf('three');
    bridge.setHighlights(view, text, [{ style: 'info', ranges: [{ from, to: from + 2 }] }], false);
    expect(marks(view).spans).toEqual(['th']);
  });
});

describe('reveal', () => {
  const text = '<a>\n  <p xml:id="p1">one</p>\n</a>';
  it('caret at the start, or the target selected', () => {
    const bridge = new EditorBridge();
    const view = open(bridge, 'k', text);
    const sel = () =>
      view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
    expect(bridge.reveal(view, text, { xmlId: 'p1' })).toEqual({ line: 2, column: 3, offset: 6 });
    expect(sel()).toBe('');
    bridge.reveal(view, text, { xmlId: 'p1', select: true });
    expect(sel()).toBe('<p xml:id="p1">');
    bridge.reveal(view, text, { line: 2, column: 3, select: true });
    expect(sel()).toBe('<p xml:id="p1">one</p>');
    const from = text.indexOf('one');
    expect(bridge.reveal(view, text, { range: { from, to: from + 3 }, select: true }).column).toBe(
      18,
    );
    expect(sel()).toBe('one');
  });
  it('focus: only unless it is turned off', () => {
    const bridge = new EditorBridge();
    const view = open(bridge, 'k', text);
    bridge.reveal(view, text, { line: 1, focus: false });
    expect(view.hasFocus).toBe(false);
    bridge.reveal(view, text, { range: { from: 0, to: 0 } });
    expect(view.dom.ownerDocument.activeElement).toBe(view.contentDOM);
  });
  it('no such id: not-found; lines, columns and offsets past the end are cut', () => {
    const bridge = new EditorBridge();
    const view = open(bridge, 'k', text);
    expect(() => bridge.reveal(view, text, { xmlId: 'zz' })).toThrowError(
      expect.objectContaining({ code: 'not-found' }) as Error,
    );
    const doc = view.state.doc;
    expect(resolveTarget(doc, text, { line: 999, column: 999 })).toEqual({
      from: text.length,
      to: text.length,
    });
    expect(resolveTarget(doc, text, { range: { from: 5, to: 9999 } })).toEqual({
      from: 5,
      to: text.length,
    });
  });
});

describe('views and events', () => {
  it('viewFor waits for the view, and gives up', async () => {
    const bridge = new EditorBridge();
    const wait = bridge.viewFor('later', 1000);
    setTimeout(() => open(bridge, 'later', 'x'), 5);
    expect((await wait).state.doc.toString()).toBe('x');
    await expect(bridge.viewFor('never', 10)).rejects.toMatchObject({ code: 'failed' });
    views.splice(0).forEach((v) => v.destroy());
    await expect(bridge.viewFor('later', 10)).rejects.toMatchObject({ code: 'failed' });
  });

  it('cursor: once per pause; not after the view is gone', () => {
    vi.useFakeTimers();
    const bridge = new EditorBridge();
    const cursor = vi.fn();
    bridge.listen({ cursor, click: vi.fn() });
    const view = open(bridge, 'k', 'hello');
    view.dispatch({ selection: { anchor: 1 } });
    view.dispatch({ selection: { anchor: 2 } });
    vi.advanceTimersByTime(CURSOR_DEBOUNCE_MS);
    expect(cursor.mock.calls).toEqual([[view, 'k']]);
    view.dispatch({ selection: { anchor: 3 } });
    view.destroy();
    vi.advanceTimersByTime(CURSOR_DEBOUNCE_MS);
    expect(cursor).toHaveBeenCalledTimes(1);
  });

  it('click: a plain main-button click only', () => {
    const bridge = new EditorBridge();
    const click = vi.fn();
    bridge.listen({ cursor: vi.fn(), click });
    const view = open(bridge, 'k', 'hello');
    vi.spyOn(view, 'posAtCoords').mockReturnValue(4 as never);
    const send = (init: MouseEventInit) =>
      view.contentDOM.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
    send({});
    expect(click).toHaveBeenCalledWith(view, 'k', 4);
    send({ button: 2 });
    view.dispatch({ selection: { anchor: 0, head: 3 } });
    send({}); // the end of a drag that selected something
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('event data: place, selection, element and path, in the host’s offsets', () => {
    const text = '<a xml:id="r">\r\n<b>word</b></a>';
    const bridge = new EditorBridge();
    const view = open(bridge, 'k', text);
    const at = toDocPos(text, text.indexOf('word'));
    view.dispatch({ selection: { anchor: at, head: at + 2 } });
    bridge.setHighlights(view, text, [{ style: 'changed', lines: [2] }], false);
    const from = text.indexOf('word');
    expect(cursorData(view.state, text)).toEqual({
      revision: contentFingerprint(text),
      line: 2,
      column: 6,
      offset: from + 2,
      selection: { from, to: from + 2 },
      element: { name: 'b', xmlId: null },
      path: [
        { name: 'a', xmlId: 'r' },
        { name: 'b', xmlId: null },
      ],
    });
    expect(clickData(view.state, text, 0)).toMatchObject({
      line: 1,
      offset: 0,
      element: null,
      path: [],
      highlights: [],
    });
    expect(clickData(view.state, text, at).highlights).toEqual(['changed']);
    // While typing, the app's text lags behind: the text on screen counts.
    expect(hostTextOnScreen(view.state, 'something else')).toBe(text.replace('\r\n', '\n'));
  });
});

describe('many marks on a large text', () => {
  const measure = (eol: string, sets: (text: string) => HighlightSet[]) => {
    const text = Array.from({ length: 60_000 }, (_, i) => `<p n="${i}">some words here</p>`).join(
      eol,
    );
    const doc = Text.of(text.split(eol));
    const start = performance.now();
    const built = buildHighlights(doc, sets(text), (o) => toDocPos(text, o), text.length);
    return { built, ms: performance.now() - start };
  };
  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('20,000 character ranges (%s)', { timeout: 120_000 }, (_, eol) => {
    const { built, ms } = measure(eol, (text) => [
      {
        style: 'info',
        ranges: Array.from({ length: 20_000 }, (_, i) => {
          const from = Math.floor((text.length / 20_000) * i);
          return { from, to: from + 2 };
        }),
      },
    ]);
    expect(built.ranges.length).toBeGreaterThan(19_000);
    expect(ms).toBeLessThan(1_500);
  });
  it('20,000 line ranges over the whole text', { timeout: 120_000 }, () => {
    const { built, ms } = measure('\n', () => [
      {
        style: 'info',
        lineRanges: Array.from({ length: 20_000 }, () => ({ from: 1, to: 60_000 })),
      },
    ]);
    expect(built).toMatchObject({ applied: 20_000, ignored: 0 });
    expect(built.ranges).toHaveLength(60_000);
    expect(ms).toBeLessThan(1_500);
  });
});

describe('offset conversion', () => {
  it('agrees with a character-by-character count', () => {
    for (const text of ['', 'ab', '\r\n', 'a\r\n\r\nb', '\r\r\n\n', 'x\r\ny\r\n', 'a\rb\nc\r\nd']) {
      for (let o = 0; o <= text.length + 2; o++) {
        const at = Math.min(o, text.length);
        const inside = text[at - 1] === '\r' && text[at] === '\n';
        const before = text.slice(0, inside ? at - 1 : at);
        expect(toDocPos(text, o), JSON.stringify([text, o])).toBe(
          before.replace(/\r\n/g, '\n').length,
        );
      }
      const short = text.replace(/\r\n/g, '\n');
      for (let p = 0; p <= short.length; p++) {
        const back = toHostOffset(text, p);
        expect(toDocPos(text, back), JSON.stringify([text, p, back])).toBe(p);
      }
    }
  });
});

describe('details found by bug injection', () => {
  it('the cursor event waits until the caret rests', () => {
    vi.useFakeTimers();
    const bridge = new EditorBridge();
    const cursor = vi.fn();
    bridge.listen({ cursor, click: vi.fn() });
    const view = open(bridge, 'k', '<a>text</a>');
    for (const anchor of [1, 2, 3]) {
      view.dispatch({ selection: { anchor } });
      vi.advanceTimersByTime(CURSOR_DEBOUNCE_MS - 1);
    }
    expect(cursor).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cursor).toHaveBeenCalledTimes(1);
  });

  it('a click names only the marks it hits, not the others of its line', () => {
    const bridge = new EditorBridge();
    const view = open(bridge, 'k', '<a>one two</a>');
    bridge.setHighlights(
      view,
      '<a>one two</a>',
      [
        { style: 'info', ranges: [{ from: 3, to: 6 }] },
        { style: 'warning', ranges: [{ from: 7, to: 10 }] },
        { style: 'changed', lines: [1] },
      ],
      false,
    );
    expect(highlightsAt(view.state, 4)).toEqual(['changed', 'info']);
    expect(highlightsAt(view.state, 9)).toEqual(['changed', 'warning']);
  });
});
