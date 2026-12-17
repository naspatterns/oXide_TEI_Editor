import { describe, expect, it, vi } from 'vitest';
import {
  EmbedChannel,
  isAddressableOrigin,
  type ChannelWindow,
  type MethodHandlers,
} from '../src/embed/channel';
import { PROTOCOL, ProtocolError } from '../src/embed/protocol';

/** A fake window: `parent` records every postMessage call. */
function setup(options: { framed?: boolean; handlers?: Partial<MethodHandlers> } = {}) {
  const calls: { message: Record<string, unknown>; targetOrigin: string }[] = [];
  const parent = {
    postMessage: vi.fn((message: unknown, targetOrigin: string) => {
      calls.push({ message: message as Record<string, unknown>, targetOrigin });
    }),
  };
  const listeners = new Set<(e: MessageEvent) => void>();
  const win: ChannelWindow = {
    parent: null,
    addEventListener: (_t, l) => listeners.add(l),
    removeEventListener: (_t, l) => listeners.delete(l),
  };
  win.parent = options.framed === false ? (win as never) : parent;
  const handlers: MethodHandlers = {
    load: vi.fn(() => ({ revision: 'r1', schemaId: 'tei_lite' })),
    getText: vi.fn(() => ({ text: '<a/>', revision: 'r1', dirty: false })),
    getValidation: vi.fn(() => null),
    reveal: vi.fn(() => ({})),
    setReadOnly: vi.fn(() => ({})),
    setLanguage: vi.fn(() => ({})),
    markSaved: vi.fn(() => ({ dirty: false })),
    ...options.handlers,
  };
  const onConnected = vi.fn();
  const channel = new EmbedChannel(win, { appVersion: '0.10.0', handlers, onConnected });
  const deliver = (data: unknown, origin: string, source: unknown = parent) => {
    for (const l of [...listeners]) l({ data, origin, source } as MessageEvent);
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { calls, parent, win, channel, handlers, onConnected, deliver, flush, listeners };
}

const HOST = 'https://host.example';
const hello = (version = 1) => ({ protocol: PROTOCOL, version, type: 'hello' });
const request = (id: number, method: string, params?: unknown) => ({
  protocol: PROTOCOL,
  version: 1,
  type: 'request',
  id,
  method,
  params,
});

describe('EmbedChannel', () => {
  it('handshake pins the origin and answers ready to exactly that origin', () => {
    const t = setup();
    t.deliver(hello(), HOST);
    expect(t.channel.connectedOrigin).toBe(HOST);
    expect(t.onConnected).toHaveBeenCalledWith(HOST);
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.targetOrigin).toBe(HOST);
    expect(t.calls[0]!.message).toMatchObject({ type: 'ready', appVersion: '0.10.0' });
    // A repeated hello is answered again but onConnected fires once.
    t.deliver(hello(), HOST);
    expect(t.onConnected).toHaveBeenCalledTimes(1);
  });

  it('ignores messages whose source is not the parent', () => {
    const t = setup();
    t.deliver(hello(), HOST, {});
    t.deliver(hello(), HOST, null);
    t.deliver(hello(), HOST, t.win);
    expect(t.channel.connectedOrigin).toBeNull();
    expect(t.parent.postMessage).not.toHaveBeenCalled();
  });

  it('does nothing when the page is not framed', () => {
    const t = setup({ framed: false });
    t.deliver(hello(), HOST, t.win);
    expect(t.channel.connectedOrigin).toBeNull();
    expect(t.channel.emit('dirty', { dirty: true, revision: 'x' })).toBe(false);
  });

  it('answers no request and emits no event before the handshake', async () => {
    const t = setup();
    t.deliver(request(1, 'getText'), HOST);
    await t.flush();
    expect(t.handlers.getText).not.toHaveBeenCalled();
    expect(t.channel.emit('dirty', { dirty: true, revision: 'x' })).toBe(false);
    expect(t.parent.postMessage).not.toHaveBeenCalled();
  });

  it('never pins an opaque or non-http origin', () => {
    for (const origin of ['null', '', 'file://', 'data:text/html,x', 'javascript:alert(1)', '*']) {
      const t = setup();
      t.deliver(hello(), origin);
      expect(t.channel.connectedOrigin).toBeNull();
      expect(t.parent.postMessage).not.toHaveBeenCalled();
    }
    expect(isAddressableOrigin('https://a.example:8443')).toBe(true);
    expect(isAddressableOrigin('https://a.example/path')).toBe(false);
    expect(isAddressableOrigin(null)).toBe(false);
  });

  it('after pinning, messages from another origin are ignored (also a second hello)', async () => {
    const t = setup();
    t.deliver(hello(), HOST);
    t.deliver(hello(), 'https://evil.example');
    t.deliver(request(1, 'getText'), 'https://evil.example');
    await t.flush();
    expect(t.channel.connectedOrigin).toBe(HOST);
    expect(t.handlers.getText).not.toHaveBeenCalled();
    expect(t.calls).toHaveLength(1);
  });

  it('unsupported version: tells that origin which versions it speaks, without pinning', () => {
    const t = setup();
    t.deliver(hello(2), HOST);
    expect(t.channel.connectedOrigin).toBeNull();
    expect(t.calls).toEqual([
      {
        targetOrigin: HOST,
        message: expect.objectContaining({
          type: 'error',
          code: 'unsupported-version',
          supported: [1],
        }),
      },
    ]);
  });

  it('runs requests and maps errors to codes', async () => {
    const t = setup({
      handlers: {
        reveal: () => {
          throw new Error('kaput');
        },
        markSaved: () => {
          throw new ProtocolError('unknown-revision', 'nope');
        },
      },
    });
    t.deliver(hello(), HOST);
    t.deliver(request(1, 'getText'), HOST);
    t.deliver(request(7, 'getValidation'), HOST);
    t.deliver(request(8, 'setReadOnly', { readOnly: true }), HOST);
    t.deliver(request(2, 'nonsense'), HOST);
    t.deliver(request(3, 'setLanguage', { locale: 'xx' }), HOST);
    t.deliver(request(4, 'reveal', { line: 2 }), HOST);
    t.deliver(request(5, 'markSaved', { revision: 'r' }), HOST);
    t.deliver(request(6, 'load', { text: 'x'.repeat(5_000_001) }), HOST);
    await t.flush();
    const byId = new Map(
      t.calls
        .filter((c) => c.message.type === 'response')
        .map((c) => [c.message.id, c.message] as const),
    );
    expect(byId.get(1)).toMatchObject({ ok: true, result: { text: '<a/>' } });
    expect(byId.get(7)).toMatchObject({ ok: true, result: null }); // null stays null
    expect(byId.get(8)).toMatchObject({ ok: true, result: {} });
    expect(byId.get(2)).toMatchObject({ ok: false, error: { code: 'unknown-method' } });
    expect(byId.get(3)).toMatchObject({ ok: false, error: { code: 'bad-request' } });
    expect(byId.get(4)).toMatchObject({ ok: false, error: { code: 'failed', message: 'kaput' } });
    expect(byId.get(5)).toMatchObject({ ok: false, error: { code: 'unknown-revision' } });
    expect(byId.get(6)).toMatchObject({ ok: false, error: { code: 'too-large' } });
    expect(t.handlers.load).not.toHaveBeenCalled();
  });

  it('every message it ever sends targets the pinned origin, never "*"', async () => {
    const t = setup();
    t.deliver(hello(), HOST);
    for (let i = 0; i < 20; i++) t.deliver(request(i, i % 2 ? 'getText' : 'bogus'), HOST);
    t.channel.emit('change', { revision: 'r', text: 't', length: 1, dirty: true });
    t.channel.emit('save', { revision: 'r', text: 't', name: 'n' });
    await t.flush();
    expect(t.calls.length).toBeGreaterThan(20);
    for (const c of t.calls) expect(c.targetOrigin).toBe(HOST);
  });

  it('a postMessage that throws (uncloneable) is swallowed, not retried with "*"', () => {
    const t = setup();
    t.deliver(hello(), HOST);
    t.parent.postMessage.mockImplementation(() => {
      throw new DOMException('could not be cloned', 'DataCloneError');
    });
    expect(t.channel.emit('dirty', { dirty: true, revision: 'x' })).toBe(false);
    for (const [, origin] of t.parent.postMessage.mock.calls) expect(origin).toBe(HOST);
  });

  it('hostile data never throws out of the listener; dispose stops listening', () => {
    const t = setup();
    const evil = new Proxy(
      {},
      {
        get() {
          throw new Error('trap');
        },
      },
    );
    expect(() => t.deliver(evil, HOST)).not.toThrow();
    t.channel.dispose();
    expect(t.listeners.size).toBe(0);
  });
});
