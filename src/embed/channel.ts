/**
 * The editor's end of the embedding protocol (v0.10.0): who may talk to us,
 * and how answers are addressed. No React, no editor — tested on its own with
 * a fake window (tests/embedChannel.test.ts).
 *
 * Rules (docs/embedding-protocol.md, "Threat model"):
 *  - only messages whose `source` is `window.parent` are looked at, and only
 *    when there IS a parent (the page is framed);
 *  - the first well-formed `hello` from the parent pins its origin; every
 *    later message must come from that origin, and every message we send
 *    goes to exactly that origin — never `'*'`;
 *  - an opaque origin (`"null"`: sandboxed frames, file: pages) cannot be
 *    addressed and is never pinned;
 *  - nothing is sent before the handshake, and nothing that is not ours is
 *    answered; malformed input is dropped without throwing.
 */
import {
  LIMITS,
  METHODS,
  EVENTS,
  PROTOCOL,
  PROTOCOL_VERSION,
  SUPPORTED_VERSIONS,
  ProtocolError,
  parseHostMessage,
  parseParams,
  type EventData,
  type EventName,
  type MethodName,
  type MethodParams,
  type MethodResults,
} from './protocol';

/** The part of `window` the channel uses (a fake in tests). */
export interface ChannelWindow {
  parent: ChannelTarget | null;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}
export interface ChannelTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export type MethodHandlers = {
  [M in MethodName]: (params: MethodParams[M]) => MethodResults[M] | Promise<MethodResults[M]>;
};

export interface EmbedChannelOptions {
  appVersion: string;
  handlers: MethodHandlers;
  /** The parent's origin was pinned (once). */
  onConnected?: (origin: string) => void;
}

/** An origin we can address with postMessage: scheme://host[:port]. */
export function isAddressableOrigin(origin: unknown): origin is string {
  if (typeof origin !== 'string' || origin === 'null' || origin === '') return false;
  try {
    const url = new URL(origin);
    return url.origin === origin && (url.protocol === 'https:' || url.protocol === 'http:');
  } catch {
    return false;
  }
}

export class EmbedChannel {
  private origin: string | null = null;
  private readonly parent: ChannelTarget | null;
  private readonly listener = (event: MessageEvent) => {
    try {
      this.receive(event);
    } catch {
      // never let a hostile message break the page
    }
  };

  constructor(
    private readonly win: ChannelWindow,
    private readonly options: EmbedChannelOptions,
  ) {
    // Not framed (parent is the window itself) → nobody to talk to.
    this.parent = win.parent && win.parent !== (win as unknown) ? win.parent : null;
    win.addEventListener('message', this.listener);
  }

  /** The pinned parent origin, or null before the handshake. */
  get connectedOrigin(): string | null {
    return this.origin;
  }

  dispose(): void {
    this.win.removeEventListener('message', this.listener);
  }

  /** Send an event to the host (dropped before the handshake). */
  emit<E extends EventName>(event: E, data: EventData[E]): boolean {
    return this.send({ protocol: PROTOCOL, version: PROTOCOL_VERSION, type: 'event', event, data });
  }

  private send(message: unknown): boolean {
    if (!this.parent || !this.origin) return false;
    try {
      this.parent.postMessage(message, this.origin);
      return true;
    } catch {
      return false; // e.g. a value that cannot be cloned — never `'*'` as a retry
    }
  }

  private receive(event: MessageEvent): void {
    if (!this.parent || event.source !== this.parent) return;
    if (this.origin !== null && event.origin !== this.origin) return;
    const incoming = parseHostMessage(event.data);
    if (!incoming) return;

    if (incoming.kind === 'hello') {
      if (!isAddressableOrigin(event.origin)) return;
      if (!SUPPORTED_VERSIONS.includes(incoming.version)) {
        // Say which versions we speak — to that origin only, without pinning.
        try {
          this.parent.postMessage(
            {
              protocol: PROTOCOL,
              version: PROTOCOL_VERSION,
              type: 'error',
              code: 'unsupported-version',
              supported: SUPPORTED_VERSIONS,
            },
            event.origin,
          );
        } catch {
          /* ignore */
        }
        return;
      }
      const first = this.origin === null;
      this.origin = event.origin;
      this.send({
        protocol: PROTOCOL,
        version: PROTOCOL_VERSION,
        type: 'ready',
        appVersion: this.options.appVersion,
        methods: METHODS,
        events: EVENTS,
        limits: LIMITS,
      });
      if (first) this.options.onConnected?.(event.origin);
      return;
    }

    // Requests only after the handshake.
    if (this.origin === null) return;
    const { id } = incoming;
    if (incoming.kind === 'unknown-method') {
      this.reply(id, false, undefined, new ProtocolError('unknown-method', 'Unknown method'));
      return;
    }
    void this.run(id, incoming.method, incoming.params);
  }

  private async run(id: number, method: MethodName, rawParams: unknown): Promise<void> {
    try {
      const params = parseParams(method, rawParams);
      const handler = this.options.handlers[method] as (p: unknown) => unknown;
      const result = await handler(params);
      // `null` is a real answer (getValidation while checking); only a
      // handler that returned nothing becomes `{}`.
      this.reply(id, true, result === undefined ? {} : result);
    } catch (err) {
      this.reply(
        id,
        false,
        undefined,
        err instanceof ProtocolError
          ? err
          : new ProtocolError('failed', err instanceof Error ? err.message : 'failed'),
      );
    }
  }

  private reply(id: number, ok: boolean, result?: unknown, error?: ProtocolError): void {
    this.send({
      protocol: PROTOCOL,
      version: PROTOCOL_VERSION,
      type: 'response',
      id,
      ok,
      ...(ok ? { result } : { error: { code: error!.code, message: error!.message } }),
    });
  }
}
