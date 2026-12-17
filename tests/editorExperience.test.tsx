import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SchemaProvider } from '../src/store/SchemaContext';
import { EditorProvider } from '../src/store/EditorContext';
import { useEditor } from '../src/store/useEditor';
import { createNewDocument } from '../src/types/workspace';
import { lintDocument } from '../src/components/Editor/validationLinter';
import { validateXml } from '../src/schema/xmlValidator';
import { parseSchematron, validateSchematron } from '../src/schema/schematron';
import { SETTLE_THRESHOLD, useSettledValue } from '../src/hooks/useSettledValue';
import { teiToHtmlCached } from '../src/components/Preview/previewCache';
import {
  flattenOutline,
  parseXmlToTreeTolerant,
  DEFAULT_EXPANDED_DEPTH,
} from '../src/components/Outline/outlineModel';

/**
 * v0.7.1 (plan R5) — the pieces of the editor-experience work that can be
 * pinned without a browser. The browser halves live in
 * e2e/editorState.spec.ts and e2e/editorExperience.spec.ts.
 */

afterEach(async () => {
  await act(async () => {
    await Promise.resolve();
  });
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderEditor() {
  return renderHook(() => useEditor(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <SchemaProvider>
        <EditorProvider>{children}</EditorProvider>
      </SchemaProvider>
    ),
  });
}

describe('reveal requests (item 3: no blind timers)', () => {
  it('scrollToLine becomes a request for the ACTIVE document with a fresh nonce', () => {
    const { result } = renderEditor();
    const active = result.current.multiTabState.activeDocumentId;
    expect(result.current.revealRequest).toBeNull();
    act(() => result.current.scrollToLine(4, 7));
    const first = result.current.revealRequest!;
    expect(first).toMatchObject({ docId: active, line: 4, column: 7 });
    act(() => result.current.goToLine(4, 7));
    const second = result.current.revealRequest!;
    // Same place twice is still two requests (a second click must work).
    expect(second.nonce).toBeGreaterThan(first.nonce);
  });

  it('a request names the document it is for, not whichever tab is active later', () => {
    const { result } = renderEditor();
    const a = result.current.multiTabState.activeDocumentId!;
    act(() => result.current.requestReveal({ docId: a }, 9));
    act(() => result.current.openTab(createNewDocument('b.xml', '<b/>')));
    expect(result.current.multiTabState.activeDocumentId).not.toBe(a);
    expect(result.current.revealRequest).toMatchObject({ docId: a, line: 9 });
  });

  it('openFileAsTab returns the id of the tab it opened (so a reveal can target it)', () => {
    const { result } = renderEditor();
    let id = '';
    act(() => {
      id = result.current.openFileAsTab('<x/>', 'x.xml', null, 'dir/x.xml');
    });
    expect(result.current.multiTabState.activeDocumentId).toBe(id);
  });
});

describe('"Checking…" until the first lint pass (item 5b)', () => {
  it('a new document starts as validating, and stops once its errors are set', () => {
    expect(createNewDocument('n.xml', '<n/>').isValidating).toBe(true);
    const { result } = renderEditor();
    expect(result.current.state.isValidating).toBe(true);
    act(() => result.current.setErrors([]));
    expect(result.current.state.isValidating).toBe(false);
  });
});

describe('lintDocument (item 5b: one parse per pass)', () => {
  const ISO = 'http://purl.oclc.org/dsdl/schematron';
  const rules = parseSchematron(
    `<schema xmlns="${ISO}"><pattern><rule context="p"><assert test="@n">p needs n</assert></rule></pattern></schema>`,
    'house',
  );
  const docs = [
    '<r><p/><p n="1"/></r>',
    '<r><p></r>',
    '<r>\n  <p>\n</r>',
    '<?xml version="1.0"?>\n<r/>',
  ];

  it.each(docs)('gives exactly the diagnostics of the old composition: %s', (doc) => {
    const old = [...validateXml(doc, null), ...validateSchematron(doc, rules)];
    expect(lintDocument(doc, null, rules)).toEqual(old);
  });

  it('parses the text once, shared by well-formedness and Schematron', () => {
    const spy = vi.spyOn(DOMParser.prototype, 'parseFromString');
    lintDocument('<r><p/></r>', null, rules);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('useSettledValue (item 5: derived views on large documents)', () => {
  it('passes small documents straight through', () => {
    const { result, rerender } = renderHook(({ v }) => useSettledValue(v, 'a'), {
      initialProps: { v: 'one' },
    });
    rerender({ v: 'two' });
    expect(result.current).toBe('two');
  });

  it('a large document follows only after a pause', () => {
    vi.useFakeTimers();
    const big = 'x'.repeat(SETTLE_THRESHOLD);
    const { result, rerender } = renderHook(({ v }) => useSettledValue(v, 'a', 300), {
      initialProps: { v: big },
    });
    rerender({ v: big + '1' });
    rerender({ v: big + '12' });
    expect(result.current).toBe(big);
    act(() => vi.advanceTimersByTime(299));
    expect(result.current).toBe(big);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(big + '12');
  });

  it('never shows the previous document after a tab switch', () => {
    vi.useFakeTimers();
    const big = 'x'.repeat(SETTLE_THRESHOLD);
    const other = 'y'.repeat(SETTLE_THRESHOLD);
    const { result, rerender } = renderHook(({ v, k }) => useSettledValue(v, k), {
      initialProps: { v: big, k: 'a' },
    });
    rerender({ v: other, k: 'b' });
    expect(result.current).toBe(other);
  });
});

describe('teiToHtmlCached (item 5a)', () => {
  it('does not transform the same text twice', () => {
    const before = teiToHtmlCached.transforms();
    const doc = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>cache ${Math.random()}</p></body></text></TEI>`;
    const html = teiToHtmlCached(doc);
    expect(teiToHtmlCached(doc)).toBe(html);
    expect(teiToHtmlCached.last()).toBe(html);
    expect(teiToHtmlCached.transforms()).toBe(before + 1);
    teiToHtmlCached(doc + ' ');
    expect(teiToHtmlCached.transforms()).toBe(before + 2);
  });
});

describe('flattenOutline (item 4: windowed outline rows)', () => {
  const deep = '<a>' + '<b>'.repeat(6) + '</b>'.repeat(6) + '<c/></a>';
  const root = parseXmlToTreeTolerant(deep).root!;

  it('expands the first levels by default and keeps document order', () => {
    const rows = flattenOutline(root, new Map());
    expect(rows.map((r) => r.node.name)).toEqual(['a', 'b', 'b', 'b', 'c']);
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 2, 3, 1]);
    expect(rows[3].expanded).toBe(false);
    expect(rows[3].depth).toBe(DEFAULT_EXPANDED_DEPTH);
    expect(rows[4].parentIndex).toBe(0);
  });

  it('follows overrides by child path', () => {
    const rows = flattenOutline(root, new Map([['0', false]]));
    expect(rows).toHaveLength(1);
    const opened = flattenOutline(root, new Map([['0.0.0.0', true]]));
    expect(opened.map((r) => r.node.name)).toEqual(['a', 'b', 'b', 'b', 'b', 'c']);
  });

  it('handles 20,000 siblings without recursion', () => {
    const leaf = (line: number) => ({ name: 'p', attributes: {}, children: [], line, column: 1 });
    const many = {
      name: 'r',
      attributes: {},
      children: Array.from({ length: 20000 }, (_, i) => leaf(i + 2)),
      line: 1,
      column: 1,
    };
    const rows = flattenOutline(many, new Map());
    expect(rows).toHaveLength(20001);
  });
});
