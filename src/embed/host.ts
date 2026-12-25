/**
 * Host helper for embedding the oXide TEI Editor (protocol version 1).
 * Dependency-free ES module: copy `dist-lib/embed-host.js` (and, for
 * TypeScript, `dist-lib/embed-host.d.ts`) next to your page, or
 * `import { OxideEmbed } from 'oxide-tei-editor/embed-host'`.
 *
 *   const iframe = document.querySelector('iframe');
 *   iframe.src = oxideEmbedUrl('https://naspatterns.github.io/oXide_TEI_Editor/');
 *   const editor = await OxideEmbed.connect(iframe);
 *   await editor.load({ text: xml, name: 'letter.xml', schema: { builtin: 'tei_all' } });
 *   editor.on('validation', (v) => console.log(v.checkingLevel, v.errorCount));
 *   editor.on('save', async ({ text, revision }) => {
 *     await store(text);
 *     await editor.markSaved(revision);
 *   });
 *   // Escape inside the editor that the editor did not use (0.11.1):
 *   editor.on('escape', () => closeMyDialog());
 *
 * Security: messages are accepted only from the iframe's window and the
 * editor's origin (taken from the iframe's URL unless given), and are sent
 * only to that origin — never `'*'`. See docs/embedding-protocol.md.
 */
import {
  PROTOCOL,
  PROTOCOL_VERSION,
  isEditorMessage,
  type EventData,
  type EventName,
  type MethodName,
  type MethodParams,
  type MethodResults,
  type ReadyMessage,
  type ResponseMessage,
  type EventMessage,
  type ErrorCode,
  type RevealParams,
} from './protocol';

export * from './protocol';

/**
 * The iframe URL for embed mode. The options only decide what is on screen
 * before the host's first call (v0.11.0: `mode`, `chrome`).
 */
export function oxideEmbedUrl(
  appUrl: string,
  options: {
    lang?: 'en' | 'ko';
    view?: 'code' | 'split' | 'preview';
    /** Start read-only (`setMode` switches later). */
    mode?: 'view' | 'edit';
    /** Start with the editor alone (`setChrome` changes it later). */
    chrome?: 'full' | 'viewer';
  } = {},
): string {
  const url = new URL(appUrl, typeof location !== 'undefined' ? location.href : undefined);
  url.searchParams.set('embed', '1');
  if (options.lang) url.searchParams.set('lang', options.lang);
  if (options.view) url.searchParams.set('view', options.view);
  if (options.mode) url.searchParams.set('mode', options.mode);
  if (options.chrome) url.searchParams.set('chrome', options.chrome);
  url.hash = '';
  return url.toString();
}

/**
 * Use the host's own web fonts in a SAME-ORIGIN editor: a frame does not
 * inherit the fonts of the page around it, so the style sheet with the
 * `@font-face` rules is linked in the frame too. Then name the families with
 * `setTheme({ fonts })`. Returns false where the browser does not let the
 * host into the frame (another origin): only installed fonts work there.
 */
export function linkFontStylesheet(iframe: HTMLIFrameElement, href: string): boolean {
  try {
    const doc = iframe.contentDocument;
    if (!doc?.head) return false;
    const url = new URL(href, location.href).href;
    for (const l of Array.from(doc.querySelectorAll('link[rel="stylesheet"]')))
      if ((l as HTMLLinkElement).href === url) return true;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    doc.head.appendChild(link);
    return true;
  } catch {
    return false;
  }
}

/** A request the editor refused (`code` says why). */
export class OxideEmbedError extends Error {
  constructor(
    readonly code: ErrorCode | 'timeout' | 'disposed',
    message: string,
  ) {
    super(message);
    this.name = 'OxideEmbedError';
  }
}

export interface ConnectOptions {
  /** The editor's origin; default: the origin of `iframe.src`. */
  appOrigin?: string;
  /** Give up after this long (default 20 s). */
  timeoutMs?: number;
  /** How often `hello` is repeated until the editor answers (default 150 ms). */
  retryMs?: number;
  /** Requests time out after this long (default 60 s; 0 = never). */
  requestTimeoutMs?: number;
}

type Handler<E extends EventName> = (data: EventData[E]) => void;

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export class OxideEmbed {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly handlers = new Map<EventName, Set<(data: unknown) => void>>();
  private disposed = false;
  private readonly listener = (event: MessageEvent) => this.receive(event);

  private constructor(
    private readonly target: Window,
    /** The editor's origin every message goes to. */
    readonly appOrigin: string,
    /** What the editor said at the handshake (version, limits, methods). */
    readonly ready: ReadyMessage,
    private readonly requestTimeoutMs: number,
  ) {
    window.addEventListener('message', this.listener);
  }

  /** Wait for the editor in `iframe` and complete the handshake. */
  static connect(iframe: HTMLIFrameElement, options: ConnectOptions = {}): Promise<OxideEmbed> {
    const appOrigin = options.appOrigin ?? new URL(iframe.src, location.href).origin;
    if (!appOrigin || appOrigin === 'null')
      return Promise.reject(new OxideEmbedError('bad-request', 'The editor needs a real origin'));
    const timeoutMs = options.timeoutMs ?? 20_000;
    const retryMs = options.retryMs ?? 150;
    return new Promise((resolve, reject) => {
      const hello = { protocol: PROTOCOL, version: PROTOCOL_VERSION, type: 'hello' };
      const send = () => {
        try {
          iframe.contentWindow?.postMessage(hello, appOrigin);
        } catch {
          /* not loaded yet */
        }
      };
      const finish = () => {
        clearInterval(interval);
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
      };
      const onMessage = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow || event.origin !== appOrigin) return;
        const data: unknown = event.data;
        if (!isEditorMessage(data)) return;
        if (data.type === 'error') {
          finish();
          reject(
            new OxideEmbedError(
              'unsupported-version',
              `The editor speaks protocol version(s) ${data.supported.join(', ')}`,
            ),
          );
        } else if (data.type === 'ready') {
          finish();
          resolve(
            new OxideEmbed(
              iframe.contentWindow as Window,
              appOrigin,
              data,
              options.requestTimeoutMs ?? 60_000,
            ),
          );
        }
      };
      window.addEventListener('message', onMessage);
      const interval = setInterval(send, retryMs);
      const timer = setTimeout(() => {
        finish();
        reject(new OxideEmbedError('timeout', 'The editor did not answer'));
      }, timeoutMs);
      send();
    });
  }

  /** Call a protocol method. */
  call<M extends MethodName>(method: M, params: MethodParams[M]): Promise<MethodResults[M]> {
    if (this.disposed)
      return Promise.reject(new OxideEmbedError('disposed', 'This connection was closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry: Pending = { resolve: resolve as (v: unknown) => void, reject };
      if (this.requestTimeoutMs > 0)
        entry.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new OxideEmbedError('timeout', `${method} did not answer`));
        }, this.requestTimeoutMs);
      this.pending.set(id, entry);
      try {
        this.target.postMessage(
          { protocol: PROTOCOL, version: PROTOCOL_VERSION, type: 'request', id, method, params },
          this.appOrigin,
        );
      } catch (err) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  load(params: MethodParams['load']) {
    return this.call('load', params);
  }
  getText() {
    return this.call('getText', {});
  }
  getValidation() {
    return this.call('getValidation', {});
  }
  /** The text, whether it was edited, and which text was loaded (v0.11.0). */
  getDocument() {
    return this.call('getDocument', {});
  }
  /**
   * Go to a line (and column), or — v0.11.0 — to `{ line, column }`,
   * `{ xmlId }` or `{ range: { from, to } }`, with `select` / `focus`.
   * Rejects with code `not-found` when no element has that xml:id.
   */
  reveal(target: number | RevealParams, column?: number) {
    if (typeof target !== 'number') return this.call('reveal', target);
    return this.call('reveal', column === undefined ? { line: target } : { line: target, column });
  }
  /** Mark lines / character ranges; replaces the marks unless `append` (v0.11.0). */
  setHighlights(
    highlights: MethodParams['setHighlights']['highlights'],
    options: { append?: boolean } = {},
  ) {
    return this.call('setHighlights', { highlights, ...options });
  }
  clearHighlights() {
    return this.call('setHighlights', { highlights: [] });
  }
  /**
   * Switch between viewing and editing at any time (v0.11.0). `unsaved` says
   * what happens to edits the host has not saved: `keep` (default) or
   * `discard` (back to the loaded text).
   */
  setMode(mode: MethodParams['setMode']['mode'], options: { unsaved?: 'keep' | 'discard' } = {}) {
    return this.call('setMode', { mode, ...options });
  }
  /** Show or hide parts of the editor's frame (v0.11.0). */
  setChrome(params: MethodParams['setChrome']) {
    return this.call('setChrome', params);
  }
  /** Light/dark, colour tokens and fonts; replaces the previous theme (v0.11.0). */
  setTheme(params: MethodParams['setTheme']) {
    return this.call('setTheme', params);
  }
  setReadOnly(readOnly: boolean) {
    return this.call('setReadOnly', { readOnly });
  }
  setLanguage(locale: 'en' | 'ko') {
    return this.call('setLanguage', { locale });
  }
  markSaved(revision: string) {
    return this.call('markSaved', { revision });
  }

  /** Listen to an editor event; returns the function that stops listening. */
  on<E extends EventName>(event: E, handler: Handler<E>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    const h = handler as (data: unknown) => void;
    set.add(h);
    return () => set.delete(h);
  }

  /** Stop listening; pending calls are rejected. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('message', this.listener);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new OxideEmbedError('disposed', 'This connection was closed'));
    }
    this.pending.clear();
    this.handlers.clear();
  }

  private receive(event: MessageEvent): void {
    if (event.source !== this.target || event.origin !== this.appOrigin) return;
    const data: unknown = event.data;
    if (!isEditorMessage(data)) return;
    if (data.type === 'response') {
      const msg = data as ResponseMessage;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.ok) entry.resolve(msg.result);
      else
        entry.reject(
          new OxideEmbedError(msg.error?.code ?? 'failed', msg.error?.message ?? 'failed'),
        );
    } else if (data.type === 'event') {
      const msg = data as EventMessage;
      for (const h of this.handlers.get(msg.event) ?? []) {
        try {
          h(msg.data);
        } catch (err) {
          setTimeout(() => {
            throw err;
          });
        }
      }
    }
  }
}
