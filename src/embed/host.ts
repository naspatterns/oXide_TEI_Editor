/**
 * Host helper for embedding the oXide TEI Editor (protocol version 1).
 * Dependency-free ES module: copy `dist-lib/embed-host.js` next to your page,
 * or `import { OxideEmbed } from 'oxide-tei-editor/embed-host'`.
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
} from './protocol';

export * from './protocol';

/** The iframe URL for embed mode (optionally with UI language / view). */
export function oxideEmbedUrl(
  appUrl: string,
  options: { lang?: 'en' | 'ko'; view?: 'code' | 'split' | 'preview' } = {},
): string {
  const url = new URL(appUrl, typeof location !== 'undefined' ? location.href : undefined);
  url.searchParams.set('embed', '1');
  if (options.lang) url.searchParams.set('lang', options.lang);
  if (options.view) url.searchParams.set('view', options.view);
  url.hash = '';
  return url.toString();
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
  reveal(line: number, column?: number) {
    return this.call('reveal', column === undefined ? { line } : { line, column });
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
