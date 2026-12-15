/**
 * Service-worker update hand-over (audit H-3): a new version waits instead
 * of taking over a running page, the previous cache generation survives the
 * switch, and the page reloads only when the user asked for the update.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { watchServiceWorkerUpdates, type UpdateHandle } from '../src/pwa/serviceWorkerUpdates';

// ─── public/sw.js, run in a sandbox ─────────────────────────────────────────

function loadWorker(existingCaches: string[]) {
  const source = fs
    .readFileSync(path.resolve(__dirname, '../public/sw.js'), 'utf8')
    .replace('__BUILD_HASH__', '0.4.1-zzzzzzzz');
  const listeners: Record<string, (event: unknown) => void> = {};
  const deleted: string[] = [];
  const self = {
    location: { origin: 'https://example.test' },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  const caches = {
    open: async () => ({ addAll: async () => {} }),
    keys: async () => existingCaches,
    delete: async (key: string) => {
      deleted.push(key);
      return true;
    },
  };
  vm.runInNewContext(source, { self, caches, URL, fetch: vi.fn() });
  const dispatch = async (type: string, extra: object = {}) => {
    const pending: Promise<unknown>[] = [];
    listeners[type]({ waitUntil: (p: Promise<unknown>) => pending.push(p), ...extra });
    await Promise.all(pending);
  };
  return { self, deleted, dispatch };
}

describe('sw.js', () => {
  it('does not take over on install; only when the page asks', async () => {
    const { self, dispatch } = loadWorker([]);
    await dispatch('install');
    expect(self.skipWaiting).not.toHaveBeenCalled();
    await dispatch('message', { data: { type: 'SOMETHING_ELSE' } });
    expect(self.skipWaiting).not.toHaveBeenCalled();
    await dispatch('message', { data: { type: 'SKIP_WAITING' } });
    expect(self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('keeps the previous cache generation on activate and drops older ones', async () => {
    const { deleted, dispatch } = loadWorker([
      'oxide-tei-v0.3.2-mxods9ek',
      'oxide-tei-v0.4.0-mxofk4g0', // the generation still-open tabs run on
      'oxide-tei-v0.3.1-mxobk7mu',
      'oxide-tei-v0.4.1-zzzzzzzz', // current
      'some-other-cache',
    ]);
    await dispatch('activate');
    expect(deleted.sort()).toEqual([
      'oxide-tei-v0.3.1-mxobk7mu',
      'oxide-tei-v0.3.2-mxods9ek',
      'some-other-cache',
    ]);
  });

  it('deletes nothing when only the current cache exists', async () => {
    const { deleted, dispatch } = loadWorker(['oxide-tei-v0.4.1-zzzzzzzz']);
    await dispatch('activate');
    expect(deleted).toEqual([]);
  });
});

// ─── page side ──────────────────────────────────────────────────────────────

class FakeTarget {
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
}

class FakeWorker extends FakeTarget {
  state = 'installing';
  postMessage = vi.fn();
}

class FakeRegistration extends FakeTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(async () => {});
}

class FakeContainer extends FakeTarget {
  controller: object | null = {};
  registration = new FakeRegistration();
  register = vi.fn(async () => this.registration);
}

const watch = (container: FakeContainer) => {
  const updates: UpdateHandle[] = [];
  const reload = vi.fn();
  const stop = watchServiceWorkerUpdates((u) => updates.push(u), {
    container: container as unknown as ServiceWorkerContainer,
    reload,
  });
  return { updates, reload, stop };
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('watchServiceWorkerUpdates', () => {
  it('announces a version that finishes installing, and reloads only after the user applies it', async () => {
    const container = new FakeContainer();
    const { updates, reload } = watch(container);
    await settle();
    expect(container.register).toHaveBeenCalledWith('./sw.js');
    expect(updates).toHaveLength(0);

    const worker = new FakeWorker();
    container.registration.installing = worker;
    container.registration.emit('updatefound');
    worker.state = 'installed';
    container.registration.waiting = worker;
    worker.emit('statechange');
    expect(updates).toHaveLength(1);

    // The controller changing by itself (another tab accepted) must not reload.
    container.emit('controllerchange');
    expect(reload).not.toHaveBeenCalled();

    updates[0].apply();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    container.emit('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('announces a version already waiting from an earlier visit', async () => {
    const container = new FakeContainer();
    container.registration.waiting = new FakeWorker();
    const { updates } = watch(container);
    await settle();
    expect(updates).toHaveLength(1);
  });

  it('stays silent on the very first install (no controller yet)', async () => {
    const container = new FakeContainer();
    container.controller = null;
    const worker = new FakeWorker();
    const { updates } = watch(container);
    await settle();
    container.registration.installing = worker;
    container.registration.emit('updatefound');
    worker.state = 'installed';
    container.registration.waiting = worker;
    worker.emit('statechange');
    expect(updates).toHaveLength(0);
  });

  it('stops listening after cleanup', async () => {
    const container = new FakeContainer();
    const { updates, reload, stop } = watch(container);
    await settle();
    stop();
    container.registration.waiting = new FakeWorker();
    container.registration.emit('updatefound');
    container.emit('controllerchange');
    expect(updates).toHaveLength(0);
    expect(reload).not.toHaveBeenCalled();
  });
});
