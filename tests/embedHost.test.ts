import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OxideEmbed,
  OxideEmbedError,
  linkFontStylesheet,
  oxideEmbedUrl,
  PROTOCOL,
} from '../src/embed/host';

const APP = 'https://editor.example';

/** An iframe whose contentWindow.postMessage calls are recorded. */
function frame() {
  const iframe = document.createElement('iframe');
  document.body.appendChild(iframe);
  const win = iframe.contentWindow!;
  const sent: { message: Record<string, unknown>; origin: string }[] = [];
  vi.spyOn(win, 'postMessage').mockImplementation(((message: unknown, origin: string) => {
    sent.push({ message: message as Record<string, unknown>, origin });
  }) as typeof win.postMessage);
  /** A message "from the editor". */
  const reply = (data: unknown, opts: { origin?: string; source?: Window | null } = {}) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data,
        origin: opts.origin ?? APP,
        source: opts.source === undefined ? win : opts.source,
      }),
    );
  return { iframe, win, sent, reply };
}

const ready = {
  protocol: PROTOCOL,
  version: 1,
  type: 'ready',
  appVersion: '0.10.0',
  methods: [],
  events: [],
  limits: {},
};

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('oxideEmbedUrl', () => {
  it('adds embed=1 and the options; drops any fragment', () => {
    const url = new URL(oxideEmbedUrl(`${APP}/app/?x=1#doc=1.abc`, { lang: 'ko', view: 'code' }));
    expect(url.searchParams.get('embed')).toBe('1');
    expect(url.searchParams.get('lang')).toBe('ko');
    expect(url.searchParams.get('view')).toBe('code');
    expect(url.searchParams.get('x')).toBe('1');
    expect(url.hash).toBe('');
  });
});

describe('v0.11.0 helpers', () => {
  it('start options go in the URL', () => {
    const url = new URL(oxideEmbedUrl(`${APP}/x/index.html`, { mode: 'view', chrome: 'viewer' }));
    expect(url.searchParams.get('mode')).toBe('view');
    expect(url.searchParams.get('chrome')).toBe('viewer');
  });

  it('one typed method per call', async () => {
    const f = frame();
    const p = OxideEmbed.connect(f.iframe, { appOrigin: APP, retryMs: 1000 });
    f.reply(ready);
    const editor = await p;
    f.sent.length = 0;
    const calls = [
      editor.getDocument(),
      editor.reveal({ xmlId: 'p1', select: true }),
      editor.reveal(4),
      editor.setHighlights([{ style: 'changed', lines: [1] }], { append: true }),
      editor.clearHighlights(),
      editor.setMode('view', { unsaved: 'discard' }),
      editor.setMode('edit'),
      editor.setChrome({ preset: 'viewer' }),
      editor.setTheme({ mode: 'dark' }),
    ];
    calls.forEach((c) => c.catch(() => {}));
    expect(f.sent.map((s) => [s.message.method, s.message.params])).toEqual([
      ['getDocument', {}],
      ['reveal', { xmlId: 'p1', select: true }],
      ['reveal', { line: 4 }],
      ['setHighlights', { highlights: [{ style: 'changed', lines: [1] }], append: true }],
      ['setHighlights', { highlights: [] }],
      ['setMode', { mode: 'view', unsaved: 'discard' }],
      ['setMode', { mode: 'edit' }],
      ['setChrome', { preset: 'viewer' }],
      ['setTheme', { mode: 'dark' }],
    ]);
    editor.dispose();
  });

  it('linkFontStylesheet: once, only into a frame the page may touch', () => {
    const f = frame();
    expect(linkFontStylesheet(f.iframe, '/fonts/fonts.css')).toBe(true);
    expect(linkFontStylesheet(f.iframe, '/fonts/fonts.css')).toBe(true);
    const links = f.iframe.contentDocument!.querySelectorAll('link');
    expect([...links].map((l) => l.href)).toEqual([`${location.origin}/fonts/fonts.css`]);
    Object.defineProperty(f.iframe, 'contentDocument', { get: () => null });
    expect(linkFontStylesheet(f.iframe, '/fonts/fonts.css')).toBe(false);
  });
});

describe('OxideEmbed', () => {
  it('connects only on a ready from the iframe at the app origin; never posts to "*"', async () => {
    const f = frame();
    const connecting = OxideEmbed.connect(f.iframe, { appOrigin: APP, retryMs: 10 });
    await new Promise((r) => setTimeout(r, 25));
    expect(f.sent.length).toBeGreaterThanOrEqual(2); // hello is repeated
    expect(f.sent[0]!.message).toMatchObject({ type: 'hello', version: 1 });
    // Wrong origin / wrong source: ignored.
    f.reply(ready, { origin: 'https://evil.example' });
    f.reply(ready, { source: window });
    f.reply(ready, { source: null });
    const editor = await Promise.race([
      connecting,
      new Promise((r) => setTimeout(() => r('pending'), 30)),
    ]);
    expect(editor).toBe('pending');
    f.reply(ready);
    const connected = await connecting;
    expect(connected.ready.appVersion).toBe('0.10.0');
    for (const s of f.sent) expect(s.origin).toBe(APP);
    connected.dispose();
  });

  it('refuses an opaque app origin', async () => {
    const f = frame();
    await expect(OxideEmbed.connect(f.iframe, { appOrigin: 'null' })).rejects.toBeInstanceOf(
      OxideEmbedError,
    );
  });

  it('times out, and reports an unsupported protocol version', async () => {
    const f = frame();
    await expect(
      OxideEmbed.connect(f.iframe, { appOrigin: APP, timeoutMs: 20, retryMs: 5 }),
    ).rejects.toMatchObject({ code: 'timeout' });
    const g = frame();
    const p = OxideEmbed.connect(g.iframe, { appOrigin: APP, retryMs: 5 });
    g.reply({
      protocol: PROTOCOL,
      version: 2,
      type: 'error',
      code: 'unsupported-version',
      supported: [2],
    });
    await expect(p).rejects.toMatchObject({ code: 'unsupported-version' });
  });

  it('calls methods, matches responses by id, delivers events, rejects on dispose', async () => {
    const f = frame();
    const p = OxideEmbed.connect(f.iframe, { appOrigin: APP, retryMs: 1000 });
    f.reply(ready);
    const editor = await p;
    f.sent.length = 0;

    const text = editor.getText();
    const reveal = editor.reveal(3, 2);
    const [first, second] = f.sent.map((s) => s.message);
    expect(first).toMatchObject({ type: 'request', method: 'getText', params: {} });
    expect(second).toMatchObject({
      type: 'request',
      method: 'reveal',
      params: { line: 3, column: 2 },
    });
    // Answers out of order; a forged answer from elsewhere is ignored.
    f.reply(
      {
        protocol: PROTOCOL,
        version: 1,
        type: 'response',
        id: second!.id,
        ok: false,
        error: { code: 'bad-request', message: 'no' },
      },
      { origin: 'https://evil.example' },
    );
    f.reply({
      protocol: PROTOCOL,
      version: 1,
      type: 'response',
      id: second!.id,
      ok: false,
      error: { code: 'no-document', message: 'none' },
    });
    f.reply({
      protocol: PROTOCOL,
      version: 1,
      type: 'response',
      id: first!.id,
      ok: true,
      result: { text: '<a/>', revision: 'r', dirty: false },
    });
    await expect(text).resolves.toEqual({ text: '<a/>', revision: 'r', dirty: false });
    await expect(reveal).rejects.toMatchObject({ code: 'no-document' });

    const changes: unknown[] = [];
    const off = editor.on('change', (d) => changes.push(d));
    editor.on('change', () => {
      throw new Error('a host handler bug must not stop the others');
    });
    vi.useFakeTimers();
    const event = {
      protocol: PROTOCOL,
      version: 1,
      type: 'event',
      event: 'change',
      data: { n: 1 },
    };
    f.reply(event);
    off();
    f.reply(event);
    expect(changes).toEqual([{ n: 1 }]);

    const pending = editor.markSaved('r');
    editor.dispose();
    await expect(pending).rejects.toMatchObject({ code: 'disposed' });
    await expect(editor.getText()).rejects.toMatchObject({ code: 'disposed' });
    for (const s of f.sent) expect(s.origin).toBe(APP);
    vi.clearAllTimers();
  });

  it('a request that is never answered times out', async () => {
    const f = frame();
    const p = OxideEmbed.connect(f.iframe, { appOrigin: APP, requestTimeoutMs: 20 });
    f.reply(ready);
    const editor = await p;
    await expect(editor.getValidation()).rejects.toMatchObject({ code: 'timeout' });
    editor.dispose();
  });
});
