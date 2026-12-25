/**
 * v0.11.1: an Escape nothing in the embedded editor used goes to the host
 * (`escape` event); one that something used does not.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forwardUnclaimedEscape, isUnclaimedEscape } from '../src/embed/escapeKey';
import { EVENTS, isEditorMessage } from '../src/embed/protocol';

const press = (
  init: KeyboardEventInit & { keyCode?: number } = {},
  target: EventTarget = document.body,
) => {
  const e = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
    ...init,
  });
  if (init.keyCode !== undefined) Object.defineProperty(e, 'keyCode', { value: init.keyCode });
  target.dispatchEvent(e);
  return e;
};
const tick = () => new Promise((r) => setTimeout(r, 5));

let cleanup: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanup) c();
  cleanup = [];
});

function listen(dialogs = () => 0) {
  const send = vi.fn();
  const f = forwardUnclaimedEscape(window, dialogs, send);
  cleanup.push(() => f.dispose());
  return send;
}

describe('isUnclaimedEscape', () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { key: 'Escape', ...init });
  it('plain Escape only', () => {
    expect(isUnclaimedEscape(key({}), false)).toBe(true);
    expect(isUnclaimedEscape(new KeyboardEvent('keydown', { key: 'Esc' }), false)).toBe(true);
    expect(isUnclaimedEscape(new KeyboardEvent('keydown', { key: 'Enter' }), false)).toBe(false);
    for (const m of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'])
      expect(isUnclaimedEscape(key({ [m]: true }), false), m).toBe(false);
    expect(isUnclaimedEscape(key({ repeat: true }), false)).toBe(false);
    expect(isUnclaimedEscape(key({ isComposing: true }), false)).toBe(false);
    expect(isUnclaimedEscape(key({}), true)).toBe(false);
  });
});

describe('forwardUnclaimedEscape', () => {
  it('an Escape nothing used is passed on, once', async () => {
    const send = listen();
    press();
    expect(send).not.toHaveBeenCalled(); // decided after the dispatch
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('not when a handler claimed it — whenever that handler was added', async () => {
    const send = listen();
    // Added AFTER the forwarding, on the document and on the window.
    const claim = (e: Event) => e.preventDefault();
    document.addEventListener('keydown', claim);
    press();
    document.removeEventListener('keydown', claim);
    window.addEventListener('keydown', claim);
    press();
    window.removeEventListener('keydown', claim);
    await tick();
    expect(send).not.toHaveBeenCalled();
    press();
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('not when a handler stopped it on its way up', async () => {
    const send = listen();
    const el = document.createElement('div');
    document.body.append(el);
    el.addEventListener('keydown', (e) => e.stopPropagation());
    press({}, el);
    await tick();
    expect(send).not.toHaveBeenCalled();
    el.remove();
  });

  it('not while an oXide dialog was open when the key went down', async () => {
    let open = 1;
    const send = listen(() => open);
    // The dialog's own (capturing) handler closes it during the dispatch.
    const close = () => (open = 0);
    document.addEventListener('keydown', close, true);
    press();
    document.removeEventListener('keydown', close, true);
    await tick();
    expect(send).not.toHaveBeenCalled();
    press();
    await tick();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('not during IME composition, nor other keys', async () => {
    const send = listen();
    press({ isComposing: true });
    press({ keyCode: 229 });
    press({ key: 'a' });
    press({ key: 'Escape', shiftKey: true });
    await tick();
    expect(send).not.toHaveBeenCalled();
  });

  it('nothing after dispose, not even for a press already on its way', async () => {
    const send = vi.fn();
    const f = forwardUnclaimedEscape(window, () => 0, send);
    press();
    f.dispose();
    press();
    await tick();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('dispose', () => {
  it('removes both listeners', () => {
    const listeners = new Set<unknown>();
    const win = {
      addEventListener: (_: string, fn: unknown, capture?: boolean) =>
        listeners.add(`${capture ? 'c' : 'b'}:${String(fn)}`),
      removeEventListener: (_: string, fn: unknown, capture?: boolean) =>
        listeners.delete(`${capture ? 'c' : 'b'}:${String(fn)}`),
      setTimeout: window.setTimeout.bind(window),
    } as unknown as Window;
    const f = forwardUnclaimedEscape(win, () => 0, vi.fn());
    expect(listeners.size).toBe(2);
    f.dispose();
    expect(listeners.size).toBe(0);
  });
});

describe('protocol', () => {
  it('escape is an event of protocol version 1', () => {
    expect(EVENTS).toContain('escape');
    expect(
      isEditorMessage({
        protocol: 'oxide-embed',
        version: 1,
        type: 'event',
        event: 'escape',
        data: {},
      }),
    ).toBe(true);
  });
});
