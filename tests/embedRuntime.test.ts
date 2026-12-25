/**
 * The embed / launch runtime pieces that sit between the protocol and the
 * app (v0.10.0): validation data, host-supplied documents, the session
 * switches in embedMode.ts, and the launch runtime (links, copy link, files
 * from the OS).
 */
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnosticSources, isWellFormed, validationData } from '../src/embed/diagnostics';
import { loadHostDocumentWith, type HostDocumentDeps } from '../src/embed/hostDocument';
import { HostLoadError } from '../src/components/SchemaIntake/useSchemaIntake';
import {
  getEmbedReadOnly,
  notifyLintResult,
  requestHostSave,
  setEmbedReadOnly,
  setHostSaveHandler,
  setLintListener,
} from '../src/embed/embedMode';
import {
  copyDocumentLink,
  openFragmentDocument,
  startFileLaunch,
  type LaunchDeps,
} from '../src/launch/launchRuntime';
import type { ValidationError, SchemaInfo } from '../src/types/schema';
import type { OpenDocument } from '../src/types/workspace';

const err = (message: string, extra: Partial<ValidationError> = {}): ValidationError =>
  ({ message, line: 2, column: 3, severity: 'error', ...extra }) as ValidationError;

describe('validation data for the host', () => {
  it('labels each diagnostic with its source', () => {
    const list = [
      err('[Schematron] rule'),
      err('Unknown element <x>'),
      err('dangling', { severity: 'warning', advisory: 'reference' } as Partial<ValidationError>),
    ];
    expect(diagnosticSources(list, true)).toEqual(['schematron', 'relaxng', 'reference']);
    expect(diagnosticSources([err('Unclosed tag')], false)).toEqual(['well-formedness']);
  });

  it('well-formedness', () => {
    expect(isWellFormed('<a/>')).toBe(true);
    expect(isWellFormed('<a>')).toBe(false);
  });

  it('builds the v0.9.0 report shape with revision and schema id', () => {
    const data = validationData('<a/>', 'rev1', [err('Unknown element <x>')], {
      id: 'tei_lite',
    } as SchemaInfo);
    expect(data).toMatchObject({
      revision: 'rev1',
      valid: false,
      wellFormed: true,
      errorCount: 1,
      warningCount: 0,
      schemaId: 'tei_lite',
      diagnostics: [{ severity: 'error', source: 'relaxng', line: 2, column: 3 }],
    });
    // "valid" means checked at the full level (as in the v0.9.0 report).
    expect(validationData('<a/>', 'r', [], null)).toMatchObject({
      valid: false,
      errorCount: 0,
      checkingLevel: 'none',
      schemaId: null,
    });
  });
});

function deps(): HostDocumentDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    loadSchematron: vi.fn(() => calls.push('schematron')) as never,
    clearSchematron: vi.fn(() => calls.push('clearSchematron')),
    registerCustomSchema: vi.fn(() => calls.push('register')) as never,
    ensureSchema: vi.fn(async () => {
      calls.push('ensure');
      return null;
    }) as never,
    openFileAsTab: vi.fn(() => {
      calls.push('open');
      return 'doc1';
    }) as never,
    setDocumentSchemaId: vi.fn(() => calls.push('setSchema')) as never,
  };
}

const RNG =
  '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><start><element name="a"><empty/></element></start></grammar>';

describe('loadHostDocumentWith', () => {
  it('no schema: opens the document; its declaration decides; old rules cleared', async () => {
    const d = deps();
    expect(await loadHostDocumentWith({ text: '<a/>', name: 'a.xml' }, d)).toEqual({
      id: 'doc1',
      schemaId: null,
    });
    // v0.11.1: TEI Lite (nothing declared) is fetched before the document opens.
    expect(d.calls).toEqual(['clearSchematron', 'ensure', 'open']);
    expect(d.ensureSchema).toHaveBeenCalledWith('tei_lite');
    expect(d.openFileAsTab).toHaveBeenCalledWith('<a/>', 'a.xml', null, null);
  });

  it('no schema: the declared built-in is loaded first, and awaited (v0.11.1)', async () => {
    const d = deps();
    let release!: () => void;
    (d.ensureSchema as ReturnType<typeof vi.fn>).mockImplementation(
      () =>
        new Promise((resolve) => {
          d.calls.push('ensure');
          release = () => resolve(null);
        }),
    );
    const text =
      '<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_all.rng"?><TEI/>';
    const done = loadHostDocumentWith({ text, name: 'a.xml' }, d);
    await new Promise((r) => setTimeout(r, 5));
    expect(d.calls).toEqual(['clearSchematron', 'ensure']);
    release();
    expect(await done).toEqual({ id: 'doc1', schemaId: null });
    expect(d.calls).toEqual(['clearSchematron', 'ensure', 'open']);
    expect(d.ensureSchema).toHaveBeenCalledWith('tei_all');
    // Nothing is pinned: the document's declaration keeps deciding.
    expect(d.setDocumentSchemaId).not.toHaveBeenCalled();
  });

  it('built-in schema', async () => {
    const d = deps();
    await loadHostDocumentWith({ text: '<a/>', name: 'a.xml', schema: { builtin: 'tei_all' } }, d);
    expect(d.calls).toEqual(['clearSchematron', 'ensure', 'open', 'setSchema']);
    expect(d.setDocumentSchemaId).toHaveBeenCalledWith('doc1', 'tei_all', 'host');
  });

  it('RELAX NG text: compiled in memory, registered without a source (never stored)', async () => {
    const d = deps();
    const r = await loadHostDocumentWith(
      { text: '<a/>', name: 'a.xml', schema: { relaxng: { text: RNG, fileName: 'mine.rng' } } },
      d,
    );
    expect(r.schemaId).toBe('custom_mine');
    expect(d.registerCustomSchema).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'custom_mine' }),
    );
    expect((d.registerCustomSchema as ReturnType<typeof vi.fn>).mock.calls[0]).toHaveLength(1);
    // Its own schema: no built-in is fetched for it (v0.11.1).
    expect(d.ensureSchema).not.toHaveBeenCalled();
    expect(d.calls).toEqual(['clearSchematron', 'register', 'open', 'setSchema']);
  });

  it('a broken schema or rule set changes nothing', async () => {
    const d = deps();
    await expect(
      loadHostDocumentWith(
        { text: '<a/>', name: 'a.xml', schema: { relaxng: { text: '<x/>' } } },
        d,
      ),
    ).rejects.toMatchObject({ kind: 'schema' });
    const e = deps();
    (e.loadSchematron as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('bad rules');
    });
    const p = loadHostDocumentWith(
      { text: '<a/>', name: 'a.xml', schematron: { text: '<schema/>' } },
      e,
    );
    await expect(p).rejects.toBeInstanceOf(HostLoadError);
    await expect(p).rejects.toMatchObject({ kind: 'schematron', message: 'bad rules' });
    expect(d.calls).toEqual([]);
    expect(e.calls).toEqual([]);
  });

  it('included Schematron files go in a null-prototype map', async () => {
    const d = deps();
    await loadHostDocumentWith(
      {
        text: '<a/>',
        name: 'a.xml',
        schematron: { text: '<schema/>', name: 'r', files: [{ path: 'inc.sch', text: '<x/>' }] },
      },
      d,
    );
    const options = (d.loadSchematron as ReturnType<typeof vi.fn>).mock.calls[0]![2] as {
      files: Record<string, string>;
    };
    expect(Object.getPrototypeOf(options.files)).toBeNull();
    expect(options.files['inc.sch']).toBe('<x/>');
  });
});

describe('embedMode session switches', () => {
  afterEach(() => {
    setEmbedReadOnly(false);
    setHostSaveHandler(null);
    setLintListener(null);
  });

  it('read-only, host save hand-over and lint listener', () => {
    setEmbedReadOnly(true);
    expect(getEmbedReadOnly()).toBe(true);
    expect(requestHostSave()).toBe(false);
    setHostSaveHandler(() => true);
    expect(requestHostSave()).toBe(true);
    const text = vi.fn(() => '<a/>');
    notifyLintResult('d', [], text);
    expect(text).not.toHaveBeenCalled(); // no listener: the text is never built
    const listener = vi.fn();
    setLintListener(listener);
    notifyLintResult('d', [], text);
    expect(listener).toHaveBeenCalledWith('d', [], '<a/>');
  });
});

function launchDeps(doc: Partial<OpenDocument> | null = null) {
  const toast = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const d: LaunchDeps = {
    openLinkedDocument: vi.fn(() => 'opened' as const),
    openFileHandle: vi.fn(async () => 'opened' as const),
    toast: toast as never,
    activeDocument: () => doc as OpenDocument | null,
  };
  return { d, toast };
}

describe('launch runtime', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens a linked document with the link schema and place', async () => {
    const { d, toast } = launchDeps();
    const data = deflateRawSync(Buffer.from('<a/>')).toString('base64url');
    await openFragmentDocument(
      `#doc=1.${data}&name=x.xml`,
      { schema: 'tei_all', line: 4, column: 2 },
      d,
    );
    expect(d.openLinkedDocument).toHaveBeenCalledWith('<a/>', 'x.xml', {
      schemaId: 'tei_all',
      reveal: { line: 4, column: 2 },
    });
    expect(toast.info).toHaveBeenCalled();
  });

  it('a bad link opens nothing and says so', async () => {
    const { d, toast } = launchDeps();
    await openFragmentDocument('#doc=1.!!', {}, d);
    const bomb = deflateRawSync(Buffer.alloc(3 * 1024 * 1024, 32)).toString('base64url');
    await openFragmentDocument(`#doc=1.${bomb}`, {}, d);
    expect(d.openLinkedDocument).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(toast.error.mock.calls[1]![0]).toMatch(/2048 KB/);
  });

  it('copy link: puts the document in the fragment; adds a chosen built-in schema', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { d, toast } = launchDeps({
      content: '<a/>',
      fileName: 'a.xml',
      schemaId: 'tei_all',
      schemaSource: 'user',
    });
    await copyDocumentLink(d);
    const url = new URL(writeText.mock.calls[0]![0] as string);
    expect(url.searchParams.get('schema')).toBe('tei_all');
    expect(url.hash).toMatch(/^#doc=1\.[\w-]+&name=a\.xml$/);
    expect(toast.info).toHaveBeenCalled();
  });

  it('copy link: refused when too large; clipboard failure reported; no doc → nothing', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('denied');
    });
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const big = launchDeps({ content: 'x'.repeat(3 * 1024 * 1024), fileName: 'b.xml' });
    await copyDocumentLink(big.d);
    expect(big.toast.warning).toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    const small = launchDeps({ content: '<a/>', fileName: 'a.xml', schemaSource: 'declared' });
    await copyDocumentLink(small.d);
    expect(new URL(writeText.mock.calls[0]![0] as string).search).toBe('');
    expect(small.toast.error).toHaveBeenCalled();
    const none = launchDeps(null);
    await copyDocumentLink(none.d);
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('files from the OS go to openFileHandle; failures are toasted', async () => {
    expect(startFileLaunch(() => launchDeps().d)).toBe(false);
    let consumer: ((p: { files: unknown[] }) => void) | undefined;
    vi.stubGlobal('launchQueue', { setConsumer: (c: typeof consumer) => (consumer = c) });
    const { d, toast } = launchDeps();
    (d.openFileHandle as ReturnType<typeof vi.fn>).mockImplementation(
      async (h: { name: string }) => {
        if (h.name === 'bad.xml') throw new Error('gone');
        return 'opened';
      },
    );
    expect(startFileLaunch(() => d)).toBe(true);
    const file = (name: string) => ({
      kind: 'file',
      name,
      getFile: async () => new File([''], name),
    });
    consumer!({ files: [file('a.xml'), file('bad.xml')] });
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(d.openFileHandle).toHaveBeenCalledTimes(2);
    expect(toast.error.mock.calls[0]![0]).toContain('bad.xml');
  });
});
