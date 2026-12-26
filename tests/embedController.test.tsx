/**
 * EmbedController (v0.10.0) with the app contexts mocked: the protocol
 * handlers, the events it sends, and that every message targets the pinned
 * host origin. The real app + real cross-origin host are in
 * e2e/embedding.spec.ts.
 */
import { act, render, screen } from '@testing-library/react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenDocument } from '../src/types/workspace';

const state = vi.hoisted(() => ({
  docs: [] as Partial<OpenDocument>[],
  active: null as string | null,
  closeTab: vi.fn(),
  requestReveal: vi.fn(),
  applySaveResult: vi.fn(),
  loadHostDocument: vi.fn(),
  resetTabContent: vi.fn(),
  toast: { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

vi.mock('../src/store/useEditor', () => ({
  useEditor: () => ({
    multiTabState: { openDocuments: state.docs, activeDocumentId: state.active },
    closeTab: state.closeTab,
    requestReveal: state.requestReveal,
    applySaveResult: state.applySaveResult,
    resetTabContent: state.resetTabContent,
  }),
}));
vi.mock('../src/hooks/useActiveSchema', () => ({ useActiveSchema: () => ({ id: 'tei_lite' }) }));
vi.mock('../src/components/Toast/useToast', () => ({ useToast: () => state.toast }));
vi.mock('../src/components/SchemaIntake/useSchemaIntake', async (orig) => ({
  ...(await orig<object>()),
  useSchemaIntake: () => ({ loadHostDocument: state.loadHostDocument }),
}));

import EmbedController, { EVENT_DEBOUNCE_MS } from '../src/embed/EmbedController';
import { HostLoadError } from '../src/components/SchemaIntake/useSchemaIntake';
import {
  FULL_CHROME,
  VIEWER_CHROME,
  bannerMayBeHidden,
  editorKeyOf,
  getEmbedChrome,
  getEmbedReadOnly,
  notifyLintResult,
  requestHostSave,
  setEmbedChrome,
  setEmbedReadOnly,
  setHostThemed,
  useEmbedEditorExtension,
  type EditorExtensionFactory,
} from '../src/embed/embedMode';
import { PROTOCOL } from '../src/embed/protocol';
import { RngGrammar } from '../src/schema/relaxng';
import { contentFingerprint } from '../src/utils/contentFingerprint';
import { setLocale } from '../src/i18n/i18n';

const HOST = 'https://host.example';
let parentWin: Window;
let sent: { message: Record<string, unknown>; origin: string }[];
let savedParent: PropertyDescriptor | undefined;

function fromHost(data: unknown, origin = HOST, source: Window | null = parentWin) {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, origin, source }));
  });
}
const req = (id: number, method: string, params?: unknown) => ({
  protocol: PROTOCOL,
  version: 1,
  type: 'request',
  id,
  method,
  params,
});
const responses = () =>
  new Map(sent.filter((s) => s.message.type === 'response').map((s) => [s.message.id, s.message]));
const events = (name: string) =>
  sent
    .filter((s) => s.message.type === 'event' && s.message.event === name)
    .map((s) => s.message.data);
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

function doc(
  id: string,
  content: string,
  extra: Partial<OpenDocument> = {},
): Partial<OpenDocument> {
  return {
    id,
    content,
    fileName: `${id}.xml`,
    isDirty: false,
    errors: [],
    isValidating: false,
    documentVersion: 0,
    ...extra,
  };
}

// jsdom has no layout; CodeMirror measures after scrolling.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

const views: EditorView[] = [];
/** Shows the active document in a real editor, as XmlEditor does. */
function showEditor() {
  let factory: EditorExtensionFactory | null = null;
  const Probe = () => ((factory = useEmbedEditorExtension()), null);
  const probe = render(<Probe />);
  const active = state.docs.find((d) => d.id === state.active) as OpenDocument;
  const view = new EditorView({
    state: EditorState.create({
      doc: active.content,
      extensions: [factory!(editorKeyOf(active))],
    }),
    parent: document.body,
  });
  probe.unmount();
  views.push(view);
  return view;
}

beforeEach(() => {
  vi.stubGlobal('__APP_VERSION__', '0.10.0-test');
  const iframe = document.createElement('iframe');
  document.body.appendChild(iframe);
  parentWin = iframe.contentWindow!;
  sent = [];
  vi.spyOn(parentWin, 'postMessage').mockImplementation(((message: unknown, origin: string) => {
    sent.push({ message: message as Record<string, unknown>, origin });
  }) as typeof parentWin.postMessage);
  savedParent = Object.getOwnPropertyDescriptor(window, 'parent');
  Object.defineProperty(window, 'parent', { configurable: true, get: () => parentWin });
  state.docs = [doc('d1', '<a/>')];
  state.active = 'd1';
  for (const f of [
    state.closeTab,
    state.requestReveal,
    state.applySaveResult,
    state.loadHostDocument,
    state.resetTabContent,
  ])
    f.mockReset();
  Object.values(state.toast).forEach((f) => f.mockReset());
});

afterEach(() => {
  if (savedParent) Object.defineProperty(window, 'parent', savedParent);
  else delete (window as unknown as Record<string, unknown>).parent;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setEmbedReadOnly(false);
  setEmbedChrome(FULL_CHROME);
  setHostThemed(false);
  views.splice(0).forEach((view) => view.destroy());
  setLocale('en');
  document.body.innerHTML = '';
});

describe('EmbedController', () => {
  it('waits for the host, then names the controlling origin', () => {
    render(<EmbedController />);
    expect(screen.getByTestId('embed-banner')).toHaveTextContent(/Waiting/i);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    expect(screen.getByTestId('embed-banner')).toHaveAttribute('data-origin', HOST);
    expect(screen.getByTestId('embed-banner')).toHaveTextContent(HOST);
    expect(sent[0]).toMatchObject({
      origin: HOST,
      message: { type: 'ready', appVersion: '0.10.0-test' },
    });
  });

  it('load: opens the host document, closes the others, applies read-only', async () => {
    state.docs = [doc('old', '<x/>'), doc('d1', '<a/>')];
    state.loadHostDocument.mockResolvedValue({ id: 'd1', schemaId: 'tei_all' });
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(
      req(1, 'load', {
        text: '<a/>',
        name: '../../‮evil.xml',
        schema: { builtin: 'tei_all' },
        readOnly: true,
      }),
    );
    await flush();
    expect(state.loadHostDocument).toHaveBeenCalledWith({
      text: '<a/>',
      name: 'evil.xml',
      schema: { builtin: 'tei_all' },
    });
    expect(state.closeTab).toHaveBeenCalledWith('old');
    expect(state.closeTab).not.toHaveBeenCalledWith('d1');
    expect(getEmbedReadOnly()).toBe(true);
    expect(responses().get(1)).toMatchObject({
      ok: true,
      result: { revision: contentFingerprint('<a/>'), schemaId: 'tei_all' },
    });
    expect(screen.getByTestId('embed-read-only')).toBeInTheDocument();
  });

  it('load: schema / Schematron problems become protocol error codes', async () => {
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    state.loadHostDocument.mockRejectedValueOnce(new HostLoadError('schema', 'bad rng'));
    fromHost(req(1, 'load', { text: '' }));
    state.loadHostDocument.mockRejectedValueOnce(new HostLoadError('schematron', 'bad sch'));
    fromHost(req(2, 'load', { text: '' }));
    state.loadHostDocument.mockRejectedValueOnce(new Error('other'));
    fromHost(req(3, 'load', { text: '' }));
    await flush();
    expect(responses().get(1)).toMatchObject({
      ok: false,
      error: { code: 'schema-error', message: 'bad rng' },
    });
    expect(responses().get(2)).toMatchObject({ ok: false, error: { code: 'schematron-error' } });
    expect(responses().get(3)).toMatchObject({ ok: false, error: { code: 'failed' } });
    expect(state.closeTab).not.toHaveBeenCalled();
  });

  it('getText / getValidation / reveal / setReadOnly / setLanguage', async () => {
    state.docs = [
      doc('d1', '<a>', {
        isDirty: true,
        errors: [{ message: 'Unclosed', line: 1, column: 1, severity: 'error' }] as never,
      }),
    ];
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(req(1, 'getText'));
    fromHost(req(2, 'getValidation'));
    fromHost(req(3, 'reveal', { line: 9, column: 7 }));
    fromHost(req(4, 'setReadOnly', { readOnly: true }));
    fromHost(req(5, 'setLanguage', { locale: 'ko' }));
    await flush();
    const r = responses();
    expect(r.get(1)).toMatchObject({ ok: true, result: { text: '<a>', dirty: true } });
    expect(r.get(2)).toMatchObject({
      ok: true,
      result: { wellFormed: false, errorCount: 1, diagnostics: [{ source: 'well-formedness' }] },
    });
    expect(state.requestReveal).toHaveBeenCalledWith({ docId: 'd1' }, 9, 7);
    expect(getEmbedReadOnly()).toBe(true);
    expect(document.documentElement.lang).toBe('ko');
    expect(localStorage.getItem('oxide-tei:locale')).not.toBe('ko');
  });

  it('no document: getText / reveal say so; getValidation is null while validating', async () => {
    state.docs = [];
    state.active = null;
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(req(1, 'getText'));
    fromHost(req(2, 'reveal', { line: 1 }));
    fromHost(req(3, 'getValidation'));
    await flush();
    expect(responses().get(1)).toMatchObject({ ok: false, error: { code: 'no-document' } });
    expect(responses().get(2)).toMatchObject({ ok: false, error: { code: 'no-document' } });
    expect(responses().get(3)).toMatchObject({ ok: true, result: null });
  });

  it('Save hands the text to the host; markSaved applies it; unknown revisions are refused', async () => {
    state.docs = [doc('d1', '<a>edited</a>', { isDirty: true })];
    render(<EmbedController />);
    expect(requestHostSave()).toBe(false); // not connected yet
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    let ok = false;
    act(() => {
      ok = requestHostSave();
    });
    expect(ok).toBe(true);
    const [save] = events('save') as { revision: string; text: string; name: string }[];
    expect(save).toEqual({
      revision: contentFingerprint('<a>edited</a>'),
      text: '<a>edited</a>',
      name: 'd1.xml',
    });
    expect(state.toast.info).toHaveBeenCalled();
    fromHost(req(1, 'markSaved', { revision: 'nope' }));
    fromHost(req(2, 'markSaved', { revision: save!.revision }));
    fromHost(req(3, 'markSaved', { revision: save!.revision })); // only once
    await flush();
    expect(responses().get(1)).toMatchObject({ ok: false, error: { code: 'unknown-revision' } });
    expect(responses().get(2)).toMatchObject({ ok: true, result: { dirty: false } });
    expect(responses().get(3)).toMatchObject({ ok: false, error: { code: 'unknown-revision' } });
    expect(state.applySaveResult).toHaveBeenCalledWith('d1', {
      fileName: 'd1.xml',
      fileHandle: null,
      savedContent: '<a>edited</a>',
    });
  });

  it('change, dirty and validation events (debounced), all to the host origin only', async () => {
    vi.useFakeTimers();
    const { rerender } = render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    act(() => vi.advanceTimersByTime(EVENT_DEBOUNCE_MS));
    expect(events('change')).toHaveLength(1);
    state.docs = [doc('d1', '<a>1</a>', { isDirty: true })];
    rerender(<EmbedController />);
    state.docs = [doc('d1', '<a>12</a>', { isDirty: true })];
    rerender(<EmbedController />);
    expect(events('dirty')).toEqual([{ dirty: true, revision: contentFingerprint('<a>1</a>') }]);
    act(() => vi.advanceTimersByTime(EVENT_DEBOUNCE_MS));
    expect(events('change').at(-1)).toMatchObject({ text: '<a>12</a>', length: 9, dirty: true });
    expect(events('change')).toHaveLength(2); // the intermediate text was debounced away

    // A pass for a document that is not the active one is not reported.
    notifyLintResult('other-doc', [], () => '<x/>');
    act(() => vi.advanceTimersByTime(EVENT_DEBOUNCE_MS));
    expect(events('validation')).toEqual([]);
    notifyLintResult('d1', [], () => '<a>12</a>');
    act(() => vi.advanceTimersByTime(EVENT_DEBOUNCE_MS));
    expect(events('validation')).toEqual([
      expect.objectContaining({ revision: contentFingerprint('<a>12</a>'), schemaId: 'tei_lite' }),
    ]);
    for (const s of sent) expect(s.origin).toBe(HOST);
  });

  it('validation data carries the codes, names and lists of a diagnostic (v0.12.0)', () => {
    state.docs = [doc('d1', '<a><c/></a>')];
    state.active = 'd1';
    vi.useFakeTimers();
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    // The bridge switches the engine's complete lists on.
    const grammar = new RngGrammar(
      '<element name="a" xmlns="http://relaxng.org/ns/structure/1.0"><optional><element name="b"><empty/></element></optional></element>',
    );
    notifyLintResult('d1', grammar.validate('<a><c/></a>'), () => '<a><c/></a>');
    act(() => vi.advanceTimersByTime(EVENT_DEBOUNCE_MS));
    vi.useRealTimers();
    const [data] = events('validation') as { diagnostics: object[] }[];
    expect(data.diagnostics).toEqual([
      expect.objectContaining({
        message: 'Unknown element <c>',
        code: 'unknown-element',
        element: 'c',
        parent: 'a',
        expectedElements: ['b'],
      }),
    ]);
    // It is posted to another window: it must survive structured cloning.
    expect(structuredClone(data)).toEqual(data);
  });

  it('ignores a host on another origin or a frame that is not the parent', async () => {
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' }, HOST, window);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' }, 'null');
    expect(sent).toHaveLength(0);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(req(1, 'getText'), 'https://evil.example');
    await flush();
    expect(responses().size).toBe(0);
  });
});

// ─── v0.11.0 ───

const TEXT = '<a xml:id="r">\n<b>one</b>\n</a>';

describe('EmbedController: Escape (v0.11.1)', () => {
  const press = (claim = false) => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    if (claim) e.preventDefault();
    act(() => {
      document.body.dispatchEvent(e);
    });
  };

  it('an Escape nothing used is sent to the host as `escape`; a used one is not', async () => {
    const { unmount } = render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    press();
    await flush();
    expect(events('escape')).toEqual([{}]);
    expect(sent.find((s) => s.message.event === 'escape')?.origin).toBe(HOST);
    press(true);
    await flush();
    expect(events('escape')).toHaveLength(1);
    unmount();
    press();
    await flush();
    expect(events('escape')).toHaveLength(1);
  });
});

describe('EmbedController: viewing, marking, modes and theme', () => {
  /** Connect and load `text` as document d1. */
  async function loaded(text = TEXT, extra: Partial<OpenDocument> = {}) {
    state.loadHostDocument.mockResolvedValue({ id: 'd1', schemaId: 'custom_x' });
    state.docs = [doc('d1', text, extra)];
    const ui = render(<EmbedController />);
    const rerender = () => ui.rerender(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(req(1, 'load', { text }));
    await flush();
    expect(responses().get(1)).toMatchObject({ ok: true });
    return { rerender };
  }
  let nextId = 100;
  async function call(method: string, params?: unknown) {
    const id = nextId++;
    fromHost(req(id, method, params));
    for (let i = 0; i < 100 && !responses().has(id); i++)
      await act(async () => await new Promise((r) => setTimeout(r, i ? 5 : 0)));
    const r = responses().get(id) as
      | { ok: boolean; result: Record<string, unknown>; error?: { code: string } }
      | undefined;
    return r?.ok ? r.result : (r?.error?.code ?? 'no answer');
  }

  it('getDocument: the edited text against the text that was loaded', async () => {
    const { rerender } = await loaded('<a>\r\n</a>');
    const originalRevision = contentFingerprint('<a>\r\n</a>');
    expect(await call('getDocument')).toEqual({
      text: '<a>\r\n</a>',
      revision: originalRevision,
      originalRevision,
      changed: false,
      dirty: false,
      mode: 'edit',
      name: 'd1.xml',
    });
    // Only the line ends differ (the editor writes LF): not a change.
    state.docs = [doc('d1', '<a>\n</a>', { isDirty: true })];
    rerender();
    expect(await call('getDocument')).toMatchObject({ changed: false, dirty: true });
    state.docs = [doc('d1', '<a>x\n</a>', { isDirty: true })];
    rerender();
    expect(await call('getDocument')).toMatchObject({
      text: '<a>x\n</a>',
      revision: contentFingerprint('<a>x\n</a>'),
      originalRevision,
      changed: true,
    });
  });

  it('getDocument before any load: no-document', async () => {
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    expect(await call('getDocument')).toBe('no-document');
  });

  it('requests sent right after load wait for the loaded document', async () => {
    let open: (v: unknown) => void = () => {};
    state.loadHostDocument.mockReturnValue(new Promise((r) => (open = r)));
    const { rerender } = render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(req(1, 'load', { text: '<new/>' }));
    fromHost(req(2, 'getText'));
    await flush();
    expect(responses().size).toBe(0);
    open({ id: 'd2', schemaId: null });
    await flush();
    expect(responses().has(1)).toBe(true);
    expect(responses().has(2)).toBe(false); // d1 is still the one on screen
    state.docs = [doc('d2', '<new/>')];
    state.active = 'd2';
    rerender(<EmbedController />);
    await act(async () => await new Promise((r) => setTimeout(r, 40)));
    expect(responses().get(2)).toMatchObject({ result: { text: '<new/>' } });
  });

  it('two loads run in the order they were sent', async () => {
    const order: string[] = [];
    state.loadHostDocument.mockImplementation(async ({ text }: { text: string }) => {
      order.push(`start ${text}`);
      await new Promise((r) => setTimeout(r, text === '<a/>' ? 20 : 0));
      order.push(`end ${text}`);
      return { id: 'd1', schemaId: null };
    });
    render(<EmbedController />);
    fromHost({ protocol: PROTOCOL, version: 1, type: 'hello' });
    fromHost(req(1, 'load', { text: '<a/>' }));
    fromHost(req(2, 'load', { text: '<b/>' }));
    await act(async () => await new Promise((r) => setTimeout(r, 60)));
    expect(order).toEqual(['start <a/>', 'end <a/>', 'start <b/>', 'end <b/>']);
    expect(await call('getDocument')).toMatchObject({
      originalRevision: contentFingerprint('<b/>'),
    });
  });

  it('setMode: view ↔ edit; keep leaves the edits', async () => {
    await loaded(TEXT, { isDirty: true });
    expect(await call('setMode', { mode: 'view' })).toEqual({
      mode: 'view',
      dirty: true,
      revision: contentFingerprint(TEXT),
      discarded: false,
    });
    expect(getEmbedReadOnly()).toBe(true);
    expect(state.resetTabContent).not.toHaveBeenCalled();
    expect(screen.getByTestId('embed-read-only')).toBeInTheDocument();
    expect(await call('setMode', { mode: 'edit' })).toMatchObject({ mode: 'edit' });
    expect(getEmbedReadOnly()).toBe(false);
    expect(screen.queryByTestId('embed-read-only')).toBeNull();
    expect(screen.getByTestId('embed-editing')).toHaveAttribute('data-dirty', 'true');
  });

  it('setMode discard: the loaded text comes back; after markSaved, the saved one', async () => {
    const { rerender } = await loaded(TEXT);
    state.resetTabContent.mockImplementation((id: string, content: string) => {
      const version = (state.docs[0]!.documentVersion ?? 0) + 1;
      state.docs = [doc(id, content, { documentVersion: version })];
      rerender();
    });
    // Nothing to discard.
    expect(await call('setMode', { mode: 'view', unsaved: 'discard' })).toMatchObject({
      discarded: false,
    });
    const edit = (content: string) => {
      state.docs = [doc('d1', content, { ...state.docs[0], content, isDirty: true })];
      rerender();
    };
    edit('<edited/>');
    expect(await call('setMode', { mode: 'view', unsaved: 'discard' })).toEqual({
      mode: 'view',
      dirty: false,
      revision: contentFingerprint(TEXT),
      discarded: true,
    });
    expect(state.resetTabContent).toHaveBeenLastCalledWith('d1', TEXT);

    edit('<saved/>');
    act(() => void requestHostSave());
    await call('markSaved', { revision: contentFingerprint('<saved/>') });
    edit('<more/>');
    await call('setMode', { mode: 'edit', unsaved: 'discard' });
    expect(state.resetTabContent).toHaveBeenLastCalledWith('d1', '<saved/>');
    // The host still learns what it loaded originally.
    expect(await call('getDocument')).toMatchObject({
      originalRevision: contentFingerprint(TEXT),
      changed: true,
    });
  });

  it('markSaved confirms a text the host took with getDocument', async () => {
    const { rerender } = await loaded(TEXT);
    state.docs = [doc('d1', '<took/>', { isDirty: true })];
    rerender();
    const { revision } = (await call('getDocument')) as { revision: string };
    state.docs = [doc('d1', '<took/> ', { isDirty: true })]; // typed on meanwhile
    rerender();
    expect(await call('markSaved', { revision })).toEqual({ dirty: true });
    expect(state.applySaveResult).toHaveBeenLastCalledWith(
      'd1',
      expect.objectContaining({ savedContent: '<took/>', fileHandle: null }),
    );
    // Discard now goes back to what the host has.
    state.resetTabContent.mockImplementation((id: string, content: string) => {
      state.docs = [doc(id, content, { documentVersion: 1 })];
      rerender();
    });
    await call('setMode', { mode: 'view', unsaved: 'discard' });
    expect(state.resetTabContent).toHaveBeenLastCalledWith('d1', '<took/>');
    expect(await call('markSaved', { revision: 'never-given' })).toBe('unknown-revision');
  });

  it('looking at the text often does not push out a save that is still open', async () => {
    const { rerender } = await loaded('<saved/>');
    act(() => void requestHostSave());
    for (let i = 0; i < 20; i++) {
      state.docs = [doc('d1', `<n i="${i}"/>`, { isDirty: true })];
      rerender();
      await call('getDocument');
    }
    expect(await call('markSaved', { revision: contentFingerprint('<saved/>') })).toEqual({
      dirty: true,
    });
    // Texts are not kept for ever: the last 16 can be confirmed.
    const taken = (i: number) =>
      call('markSaved', { revision: contentFingerprint(`<n i="${i}"/>`) });
    expect(await taken(3)).toBe('unknown-revision');
    expect(await taken(4)).toEqual({ dirty: true });
  });

  it('setHighlights / reveal by id and range act on the shown text', async () => {
    await loaded();
    const view = showEditor();
    expect(
      await call('setHighlights', { highlights: [{ style: 'changed', lines: [2, 50] }] }),
    ).toEqual({ applied: 1, ignored: 1 });
    expect(view.dom.querySelectorAll('.oxide-hl-changed')).toHaveLength(1);
    await call('setHighlights', { highlights: [{ style: 'info', lines: [1] }], append: true });
    expect(view.dom.querySelectorAll('.oxide-hl-line')).toHaveLength(2);

    expect(await call('reveal', { xmlId: 'r', select: true })).toEqual({
      line: 1,
      column: 1,
      offset: 0,
    });
    expect(view.state.selection.main.to).toBe('<a xml:id="r">'.length);
    expect(await call('reveal', { xmlId: 'nope' })).toBe('not-found');
    expect(await call('reveal', { range: { from: 18, to: 21 } })).toMatchObject({ line: 2 });
    expect(state.requestReveal).not.toHaveBeenCalled();
    // A plain line takes the same way as in v0.10.0, and now says where it went.
    expect(await call('reveal', { line: 2, column: 4 })).toEqual({
      line: 2,
      column: 4,
      offset: 18,
    });
    expect(state.requestReveal).toHaveBeenCalledWith({ docId: 'd1' }, 2, 4);
  });

  it('a new load forgets the marks of the old text', async () => {
    const { rerender } = await loaded();
    showEditor();
    await call('setHighlights', { highlights: [{ style: 'changed', lines: [1] }] });
    fromHost(req(2, 'load', { text: TEXT }));
    await flush();
    state.docs = [doc('d1', TEXT, { documentVersion: 7 })];
    rerender();
    const view = showEditor();
    await flush();
    expect(view.dom.querySelectorAll('.oxide-hl-line')).toHaveLength(0);
  });

  it('cursor and click events, for the shown document only', async () => {
    await loaded();
    const view = showEditor();
    await flush();
    vi.useFakeTimers();
    const move = (anchor: number) => {
      view.dispatch({ selection: { anchor } });
      act(() => vi.advanceTimersByTime(500));
    };
    move(18);
    expect(events('cursor')).toEqual([
      expect.objectContaining({
        line: 2,
        column: 4,
        offset: 18,
        element: { name: 'b', xmlId: null },
        path: [
          { name: 'a', xmlId: 'r' },
          { name: 'b', xmlId: null },
        ],
      }),
    ]);
    move(18); // nothing moved
    expect(events('cursor')).toHaveLength(1);
    vi.spyOn(view, 'posAtCoords').mockReturnValue(3 as never);
    view.contentDOM.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(events('click')).toEqual([
      expect.objectContaining({ offset: 3, highlights: [], element: { name: 'a', xmlId: 'r' } }),
    ]);
    state.active = 'other';
    state.docs = [...state.docs, doc('other', '<o/>')];
    act(() => setLocale('ko')); // re-renders the controller
    move(1);
    expect(events('cursor')).toHaveLength(1);
    for (const s of sent) expect(s.origin).toBe(HOST);
  });

  it('setChrome: presets, single parts; another origin cannot hide the strip', async () => {
    await loaded();
    // The test's parent is about:blank: another origin than this page.
    expect(await call('setChrome', { preset: 'viewer', statusBar: true })).toEqual({
      ...VIEWER_CHROME,
      statusBar: true,
      banner: true,
    });
    expect(getEmbedChrome().toolbar).toBe(false);
    expect(await call('setChrome', { banner: false, breadcrumb: true })).toEqual({
      ...VIEWER_CHROME,
      statusBar: true,
      breadcrumb: true,
      banner: true,
    });
    expect(screen.getByTestId('embed-banner')).toBeInTheDocument();
    expect(await call('setChrome', { preset: 'full', toolbar: false })).toEqual({
      ...FULL_CHROME,
      toolbar: false,
    });
  });

  it('bannerMayBeHidden: only for a parent of the same origin', () => {
    const win = (origin: string, parent?: unknown) => {
      const w = { location: { origin }, parent } as unknown as Window;
      if (!parent) (w as { parent: Window }).parent = w;
      return w;
    };
    expect(bannerMayBeHidden(win('https://a', win('https://a')))).toBe(true);
    expect(bannerMayBeHidden(win('https://a', win('https://b')))).toBe(false);
    expect(bannerMayBeHidden(win('https://a'))).toBe(false); // not framed
    const cross = {
      get location() {
        throw new DOMException('cross-origin', 'SecurityError');
      },
    };
    expect(bannerMayBeHidden(win('https://a', cross))).toBe(false);
  });

  it('setTheme answers with what was applied', async () => {
    await loaded();
    expect(
      await call('setTheme', { mode: 'dark', tokens: { text: '#eeeeee', glitter: '#fff' } }),
    ).toEqual({ mode: 'dark', applied: ['text'], ignored: ['glitter'], lowContrast: [] });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(await call('setTheme', { tokens: { text: 'url(x)' } })).toBe('bad-request');
    await call('setTheme', { mode: 'light' });
    expect(document.documentElement.style.getPropertyValue('--color-text')).toBe('');
  });

  it('validation says the schema came from the host', async () => {
    await loaded(TEXT, { schemaSource: 'host' });
    expect(await call('getValidation')).toMatchObject({ schemaSource: 'host' });
  });
});
