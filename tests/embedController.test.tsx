/**
 * EmbedController (v0.10.0) with the app contexts mocked: the protocol
 * handlers, the events it sends, and that every message targets the pinned
 * host origin. The real app + real cross-origin host are in
 * e2e/embedding.spec.ts.
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenDocument } from '../src/types/workspace';

const state = vi.hoisted(() => ({
  docs: [] as Partial<OpenDocument>[],
  active: null as string | null,
  closeTab: vi.fn(),
  requestReveal: vi.fn(),
  applySaveResult: vi.fn(),
  loadHostDocument: vi.fn(),
  toast: { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

vi.mock('../src/store/useEditor', () => ({
  useEditor: () => ({
    multiTabState: { openDocuments: state.docs, activeDocumentId: state.active },
    closeTab: state.closeTab,
    requestReveal: state.requestReveal,
    applySaveResult: state.applySaveResult,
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
  getEmbedReadOnly,
  notifyLintResult,
  requestHostSave,
  setEmbedReadOnly,
} from '../src/embed/embedMode';
import { PROTOCOL } from '../src/embed/protocol';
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
    ...extra,
  };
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
    expect(localStorage.getItem('oxide-locale')).not.toBe('ko');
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
