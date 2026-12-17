import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { parseLaunchParams, urlWithoutLaunchState } from '../src/launch/launchParams';
import {
  DEFAULT_LINK_NAME,
  MAX_LINK_FRAGMENT_CHARS,
  MAX_LINK_TEXT_BYTES,
  decodeDocumentFragment,
  encodeDocumentFragment,
  fragmentHasDocument,
} from '../src/launch/fragmentDocument';
import {
  MAX_LAUNCH_FILES,
  browserLaunchQueue,
  installFileLaunchConsumer,
  isFileHandle,
  openLaunchedFiles,
  type LaunchParamsLike,
} from '../src/launch/fileLaunch';
import { safeDocumentName } from '../src/utils/safeName';

const b64 = (bytes: Buffer) => bytes.toString('base64url');

describe('parseLaunchParams', () => {
  it('reads the known parameters from fixed lists and ranges', () => {
    expect(parseLaunchParams('?schema=tei_all&lang=ko&view=code&line=12&col=4')).toEqual({
      schema: 'tei_all',
      lang: 'ko',
      view: 'editor',
      line: 12,
      column: 4,
    });
    expect(parseLaunchParams('?view=split')).toEqual({ view: 'split' });
    expect(parseLaunchParams('?view=preview')).toEqual({ view: 'preview' });
  });

  it('ignores anything else', () => {
    const junk = [
      '?schema=custom_x',
      '?schema=https://evil.example/x.rng',
      '?lang=fr',
      '?lang=__proto__',
      '?view=toString',
      '?view=constructor',
      '?line=0',
      '?line=-1',
      '?line=1e3',
      '?line=01',
      '?line=99999999999',
      '?line=12.5',
      '?col=3',
      '?foo=<script>',
      '?%E0%A4%A',
    ];
    for (const q of junk) expect(parseLaunchParams(q)).toEqual({});
    expect(parseLaunchParams('?line=5&col=0')).toEqual({ line: 5 });
  });

  it('urlWithoutLaunchState removes applied keys and the fragment, keeps the rest', () => {
    expect(
      urlWithoutLaunchState(
        'https://a.example/app/?schema=tei_all&lang=ko&embed=1&x=y&line=2&col=1&view=code#doc=1.abc',
      ),
    ).toBe('https://a.example/app/?embed=1&x=y');
  });
});

describe('document in the URL fragment', () => {
  it('round-trips text and name', async () => {
    const text = '<TEI xmlns="http://www.tei-c.org/ns/1.0"><p>ünïcode ✓ 漢字 𝄞</p></TEI>\n';
    const fragment = await encodeDocumentFragment(text, 'letter.xml');
    expect(fragment).toMatch(/^doc=1\.[A-Za-z0-9_-]+&name=letter\.xml$/);
    expect(fragmentHasDocument(`#${fragment}`)).toBe(true);
    expect(await decodeDocumentFragment(`#${fragment}`)).toEqual({
      ok: true,
      text,
      name: 'letter.xml',
    });
  });

  it('reads what another DEFLATE implementation made (format is plain raw DEFLATE)', async () => {
    const data = b64(deflateRawSync(Buffer.from('<a>zlib</a>')));
    expect(await decodeDocumentFragment(`doc=1.${data}`)).toEqual({
      ok: true,
      text: '<a>zlib</a>',
      name: DEFAULT_LINK_NAME,
    });
  });

  it('a document too large for a link is not encoded', async () => {
    // Random text barely compresses.
    let s = '';
    let seed = 1;
    while (s.length < MAX_LINK_FRAGMENT_CHARS) {
      seed = (seed * 16807) % 2147483647;
      s += String.fromCharCode(33 + (seed % 90));
    }
    expect(await encodeDocumentFragment(s, 'big.xml')).toBeNull();
    expect(await encodeDocumentFragment('x'.repeat(MAX_LINK_TEXT_BYTES + 1), 'a.xml')).toBeNull();
  });

  it('a decompression bomb stops at the limit', async () => {
    const bomb = b64(deflateRawSync(Buffer.alloc(MAX_LINK_TEXT_BYTES * 4, 0x20)));
    expect(bomb.length).toBeLessThan(MAX_LINK_FRAGMENT_CHARS);
    const r = await decodeDocumentFragment(`doc=1.${bomb}`);
    // Compare the outcome only: a diff of 8 MB of decoded text takes minutes.
    expect(r.ok ? `decoded ${r.text.length} characters` : r.reason).toBe('too-large');
  });

  it('damaged, unknown-version and oversized fragments are refused', async () => {
    const good = b64(deflateRawSync(Buffer.from('<a/>')));
    const cases: [string, string][] = [
      ['', 'unreadable'],
      ['name=x', 'unreadable'],
      ['doc=', 'unreadable'],
      [`doc=2.${good}`, 'unreadable'],
      [`doc=${good}`, 'unreadable'],
      ['doc=1.!!!', 'unreadable'],
      ['doc=1.a', 'unreadable'],
      ['doc=1.AAAA', 'unreadable'], // not DEFLATE
      [`doc=1.${b64(deflateRawSync(Buffer.from([0xff, 0xfe, 0x00])))}`, 'unreadable'], // not UTF-8
      [`doc=1.${'A'.repeat(MAX_LINK_FRAGMENT_CHARS)}`, 'too-large'],
    ];
    for (const [hash, reason] of cases)
      expect(await decodeDocumentFragment(hash), hash.slice(0, 20)).toEqual({ ok: false, reason });
    expect(fragmentHasDocument('#name=x')).toBe(false);
    expect(fragmentHasDocument('#undoc=1')).toBe(false);
  });

  it('the name is sanitised; markup in text is kept as text (never interpreted here)', async () => {
    const data = b64(deflateRawSync(Buffer.from('<script>alert(1)</script>')));
    const r = await decodeDocumentFragment(
      `doc=1.${data}&name=${encodeURIComponent('../../etc/‮gnp.xml')}`,
    );
    expect(r).toEqual({ ok: true, text: '<script>alert(1)</script>', name: 'gnp.xml' });
  });

  it('without CompressionStream: unsupported, never a throw', async () => {
    const saved = globalThis.CompressionStream;
    vi.stubGlobal('CompressionStream', undefined);
    try {
      expect(await encodeDocumentFragment('<a/>', 'a.xml')).toBeNull();
      expect(await decodeDocumentFragment('doc=1.AAAA')).toEqual({
        ok: false,
        reason: 'unsupported',
      });
    } finally {
      vi.stubGlobal('CompressionStream', saved);
      vi.unstubAllGlobals();
    }
  });
});

describe('safeDocumentName', () => {
  it('strips paths, controls, bidi and zero-width characters; limits length', () => {
    expect(safeDocumentName('a/b\\c.xml', 'f')).toBe('c.xml');
    expect(safeDocumentName('x\u0000y​z‮.xml', 'f')).toBe('xyz.xml');
    expect(safeDocumentName('..', 'f')).toBe('f');
    expect(safeDocumentName('   ', 'f')).toBe('f');
    expect(safeDocumentName(42, 'f')).toBe('f');
    expect(safeDocumentName('n'.repeat(300), 'f')).toHaveLength(100);
  });
});

/** A fake file handle. */
function handle(name: string, kind: 'file' | 'directory' = 'file') {
  return kind === 'file'
    ? ({
        kind,
        name,
        getFile: async () => new File(['x'], name),
      } as unknown as FileSystemFileHandle)
    : ({ kind, name } as unknown as FileSystemHandle);
}

describe('files from the OS (launchQueue)', () => {
  it('isFileHandle accepts only readable file handles', () => {
    expect(isFileHandle(handle('a.xml'))).toBe(true);
    expect(isFileHandle(handle('d', 'directory'))).toBe(false);
    expect(isFileHandle({ kind: 'file', name: 'x' })).toBe(false);
    expect(isFileHandle(null)).toBe(false);
    expect(isFileHandle('a.xml')).toBe(false);
  });

  it('opens every file in order, skips directories, reports failures and keeps going', async () => {
    const opened: string[] = [];
    const failed = vi.fn();
    const n = await openLaunchedFiles(
      { files: [handle('a.xml'), handle('dir', 'directory'), handle('bad.xml'), handle('c.rng')] },
      {
        open: async (h) => {
          if (h.name === 'bad.xml') throw new Error('unreadable');
          opened.push(h.name);
        },
        failed,
      },
    );
    expect(n).toBe(2);
    expect(opened).toEqual(['a.xml', 'c.rng']);
    expect(failed).toHaveBeenCalledWith('bad.xml', expect.any(Error));
  });

  it(`opens at most ${MAX_LAUNCH_FILES} files and says how many were skipped`, async () => {
    const files = Array.from({ length: MAX_LAUNCH_FILES + 7 }, (_, i) => handle(`f${i}.xml`));
    const open = vi.fn(async () => undefined);
    const skipped = vi.fn();
    await openLaunchedFiles({ files }, { open, failed: vi.fn(), skipped });
    expect(open).toHaveBeenCalledTimes(MAX_LAUNCH_FILES);
    expect(skipped).toHaveBeenCalledWith(7);
  });

  it('malformed launch params open nothing', async () => {
    const open = vi.fn();
    for (const p of [null, undefined, {}, { files: 'a.xml' }, { files: [1, null, {}] }])
      expect(await openLaunchedFiles(p as LaunchParamsLike, { open, failed: vi.fn() })).toBe(0);
    expect(open).not.toHaveBeenCalled();
  });

  it('no launch queue: silent no-op', () => {
    expect(browserLaunchQueue()).toBeNull();
    expect(installFileLaunchConsumer(null, { open: vi.fn(), failed: vi.fn() })).toBe(false);
    expect(
      installFileLaunchConsumer(
        {
          setConsumer() {
            throw new Error('not allowed');
          },
        },
        { open: vi.fn(), failed: vi.fn() },
      ),
    ).toBe(false);
  });

  it('launches are handled one at a time, in order', async () => {
    let consumer: ((p: LaunchParamsLike) => void) | undefined;
    vi.stubGlobal('launchQueue', { setConsumer: (c: typeof consumer) => (consumer = c) });
    try {
      const queue = browserLaunchQueue();
      expect(queue).not.toBeNull();
      const log: string[] = [];
      installFileLaunchConsumer(queue, {
        open: async (h) => {
          log.push(`start ${h.name}`);
          await new Promise((r) => setTimeout(r, h.name === 'slow.xml' ? 20 : 0));
          log.push(`end ${h.name}`);
        },
        failed: vi.fn(),
      });
      consumer!({ files: [handle('slow.xml')] });
      consumer!({ files: [handle('fast.xml')] });
      await new Promise((r) => setTimeout(r, 60));
      expect(log).toEqual(['start slow.xml', 'end slow.xml', 'start fast.xml', 'end fast.xml']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
