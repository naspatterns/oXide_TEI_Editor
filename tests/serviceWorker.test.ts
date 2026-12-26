/**
 * Service-worker update hand-over (audit H-3): a new version waits instead
 * of taking over a running page, the previous cache generation survives the
 * switch, and the page reloads only when the user asked for the update.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  watchServiceWorkerUpdates,
  type UpdateHandle,
  type UpdateReason,
} from '../src/pwa/serviceWorkerUpdates';

// ─── public/sw.js, run in a sandbox ─────────────────────────────────────────

const CURRENT = 'oxide-tei-v0.4.1-zzzzzzzz';
const META = 'oxide-tei-meta';

/** A Cache Storage fake: named caches holding url → body. */
class FakeCaches {
  stores = new Map<string, Map<string, string>>();
  deleted: string[] = [];
  failAddAll = false;

  constructor(existing: Record<string, Record<string, string>> = {}) {
    for (const [name, entries] of Object.entries(existing)) {
      this.stores.set(name, new Map(Object.entries(entries)));
    }
  }

  private key(request: string | { url: string }): string {
    const url = typeof request === 'string' ? request : request.url;
    return new URL(url, 'https://example.test/app/').href;
  }

  open = async (name: string) => {
    if (!this.stores.has(name)) this.stores.set(name, new Map());
    const store = this.stores.get(name)!;
    return {
      addAll: async (urls: string[]) => {
        if (this.failAddAll) throw new TypeError('network error');
        for (const u of urls) store.set(this.key(u), `${name}:${u}`);
      },
      put: async (request: string | { url: string }, response: { text: () => Promise<string> }) => {
        store.set(this.key(request), await response.text());
      },
      match: async (request: string | { url: string }) => {
        const body = store.get(this.key(request));
        return body === undefined ? undefined : new Response(body);
      },
    };
  };

  /** Like the real one: searches caches in creation order, or only `cacheName`. */
  match = async (request: string | { url: string }, options?: { cacheName?: string }) => {
    for (const [name, store] of this.stores) {
      if (options?.cacheName !== undefined && options.cacheName !== name) continue;
      const body = store.get(this.key(request));
      if (body !== undefined) return new Response(body);
    }
    return undefined;
  };

  keys = async () => [...this.stores.keys()];

  delete = async (name: string) => {
    this.deleted.push(name);
    return this.stores.delete(name);
  };
}

function loadWorker(caches: FakeCaches, openClientIds: string[] = []) {
  const source = fs
    .readFileSync(path.resolve(__dirname, '../public/sw.js'), 'utf8')
    .replace('__BUILD_HASH__', '0.4.1-zzzzzzzz');
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin: 'https://example.test' },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: vi.fn(),
    clients: {
      claim: vi.fn(),
      matchAll: vi.fn(async () => openClientIds.map((id) => ({ id }))),
    },
  };
  const fetch = vi.fn(async () => {
    throw new TypeError('offline');
  });
  vm.runInNewContext(source, { self, caches, URL, fetch, Response });
  const dispatch = async (type: string, extra: object = {}) => {
    const pending: Promise<unknown>[] = [];
    let responded: Promise<Response | undefined> | undefined;
    listeners[type]({
      waitUntil: (p: Promise<unknown>) => pending.push(p),
      respondWith: (p: Promise<Response | undefined>) => {
        responded = p;
      },
      ...extra,
    });
    const response = responded ? await responded : undefined;
    await Promise.all(pending);
    return response;
  };
  return { self, dispatch, fetch };
}

const navigate = (url: string) => ({ request: { url, mode: 'navigate', method: 'GET' } });
const get = (url: string) => ({ request: { url, mode: 'no-cors', method: 'GET' } });
const shell = (name: string) => ({ 'https://example.test/app/index.html': `${name} shell` });
const meta = async (caches: FakeCaches, key: string) => {
  const res = await (await caches.open(META)).match(`./__oxide-meta/${key}`);
  return res ? res.json() : undefined;
};

describe('sw.js', () => {
  it('does not take over on install; only when the page asks', async () => {
    const { self, dispatch } = loadWorker(new FakeCaches());
    await dispatch('install');
    expect(self.skipWaiting).not.toHaveBeenCalled();
    await dispatch('message', { data: { type: 'SOMETHING_ELSE' } });
    expect(self.skipWaiting).not.toHaveBeenCalled();
    await dispatch('message', { data: { type: 'SKIP_WAITING' } });
    expect(self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('without bookkeeping (first update from an older worker): keeps the newest other generation', async () => {
    const caches = new FakeCaches({
      'oxide-tei-v0.3.2-mxods9ek': {},
      'oxide-tei-v0.4.0-mxofk4g0': {}, // the generation still-open tabs run on
      'oxide-tei-v0.3.1-mxobk7mu': {},
      [CURRENT]: {},
    });
    const { dispatch } = loadWorker(caches);
    await dispatch('activate');
    expect(caches.deleted.sort()).toEqual([
      'oxide-tei-v0.3.1-mxobk7mu',
      'oxide-tei-v0.3.2-mxods9ek',
    ]);
    expect(await meta(caches, 'active')).toBe(CURRENT);
  });

  // Cache Storage belongs to the ORIGIN, not to a path: naspatterns.github.io
  // serves other apps next to this one (v0.12.0).
  it.each([
    ['first update, no bookkeeping', null],
    ['later update', 'oxide-tei-v0.4.0-mxofk4g0'],
  ])('leaves the caches of other apps on this origin alone (%s)', async (_label, active) => {
    const foreign = {
      'oxide-students-v3': { 'https://example.test/students/index.html': 'students' },
      'oxide-tei': {},
      'my-oxide-tei-v1': {},
      'oxide-tei-viewer-1': {}, // starts like ours (v0.12.1)
      'workbox-precache-v2-https://example.test/': {},
    };
    const caches = new FakeCaches({
      ...foreign,
      'oxide-tei-v0.3.1-mxobk7mu': {},
      'oxide-tei-v0.4.0-mxofk4g0': {},
      [CURRENT]: {},
    });
    if (active)
      await (
        await caches.open(META)
      ).put('./__oxide-meta/active', new Response(JSON.stringify(active)));
    const { dispatch } = loadWorker(caches);
    await dispatch('activate');
    expect(caches.deleted).toEqual(['oxide-tei-v0.3.1-mxobk7mu']);
    for (const name of Object.keys(foreign)) expect(caches.stores.has(name), name).toBe(true);
    expect(caches.stores.get('oxide-students-v3')!.size).toBe(1);
  });

  it('cleans up every cache name oXide has ever used', async () => {
    // git history of public/sw.js: 'oxide-tei-v1' (beta), `oxide-tei-v1.0.0`
    // (v0.1/v0.2.0), then `oxide-tei-v<version>-<build time>`.
    const caches = new FakeCaches({
      'oxide-tei-v1': {},
      'oxide-tei-v1.0.0': {},
      'oxide-tei-v0.2.1-mo000000': {},
      [CURRENT]: {},
    });
    await (
      await caches.open(META)
    ).put('./__oxide-meta/active', new Response(JSON.stringify(CURRENT)));
    const { dispatch } = loadWorker(caches);
    await dispatch('activate');
    // (the newest stamped generation is kept for tabs still running it)
    expect(caches.deleted.sort()).toEqual(['oxide-tei-v1', 'oxide-tei-v1.0.0']);
  });

  it('never answers a request from another app’s cache (v0.12.0)', async () => {
    const caches = new FakeCaches({
      'oxide-students-v3': {
        'https://example.test/app/data.json': 'foreign',
        'https://fonts.gstatic.com/s/x.woff2': 'foreign font',
      },
      [CURRENT]: {},
    });
    const { dispatch, fetch } = loadWorker(caches);
    fetch.mockImplementation(async () => new Response('network') as never);
    for (const url of [
      'https://example.test/app/data.json',
      'https://fonts.gstatic.com/s/x.woff2',
    ]) {
      expect(await (await dispatch('fetch', get(url)))!.text(), url).toBe('network');
      // Kept in our own cache, and answered from there the next time.
      expect(await (await dispatch('fetch', get(url)))!.text(), url).toBe('network');
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(caches.stores.get('oxide-students-v3')!.get('https://example.test/app/data.json')).toBe(
      'foreign',
    );
  });

  it('deletes nothing when only the current cache exists', async () => {
    const caches = new FakeCaches({ [CURRENT]: {} });
    const { dispatch } = loadWorker(caches);
    await dispatch('activate');
    expect(caches.deleted).toEqual([]);
  });

  it('keeps the generation that was ACTIVE, not a newer one that never activated (v0.6.2 #9)', async () => {
    // Tab T1 runs v1. v2 installed and waited, v3 replaced it; another tab
    // accepted, so v3 (current) activates now.
    const caches = new FakeCaches({
      'oxide-tei-v0.4.1-aaaaaaaa': shell('v1'), // v1, active until now
      'oxide-tei-v0.4.1-bbbbbbbb': shell('v2'), // never activated
      [CURRENT]: shell('v3'),
    });
    await (
      await caches.open(META)
    ).put('./__oxide-meta/active', new Response(JSON.stringify('oxide-tei-v0.4.1-aaaaaaaa')));
    const { dispatch } = loadWorker(caches);
    await dispatch('activate');
    expect(caches.deleted).toEqual(['oxide-tei-v0.4.1-bbbbbbbb']);
    expect(caches.stores.has('oxide-tei-v0.4.1-aaaaaaaa')).toBe(true);
    expect(caches.stores.has(META)).toBe(true);
  });

  it('keeps every generation an open tab reports running, and forgets closed tabs (v0.6.2 #9)', async () => {
    const caches = new FakeCaches({
      'oxide-tei-v0.4.1-aaaaaaaa': {}, // tab T1 (still open) runs this
      'oxide-tei-v0.4.1-bbbbbbbb': {}, // was active until now
      'oxide-tei-v0.4.1-cccccccc': {}, // a closed tab ran this
      [CURRENT]: {},
    });
    const { dispatch } = loadWorker(caches, ['t1']);
    // Pages report their build (the messages arrive at the previous worker in
    // reality; the bookkeeping is shared).
    await dispatch('message', {
      data: { type: 'CLIENT_GENERATION', cache: 'oxide-tei-v0.4.1-aaaaaaaa' },
      source: { id: 't1' },
    });
    await dispatch('message', {
      data: { type: 'CLIENT_GENERATION', cache: 'oxide-tei-v0.4.1-cccccccc' },
      source: { id: 'gone' },
    });
    await (
      await caches.open(META)
    ).put('./__oxide-meta/active', new Response(JSON.stringify('oxide-tei-v0.4.1-bbbbbbbb')));
    await dispatch('activate');
    expect(caches.deleted).toEqual(['oxide-tei-v0.4.1-cccccccc']);
    expect(await meta(caches, 'clients')).toEqual({ t1: 'oxide-tei-v0.4.1-aaaaaaaa' });
  });

  it('a failed precache leaves no cache behind that could pass for a generation (v0.6.2 #9)', async () => {
    const caches = new FakeCaches();
    caches.failAddAll = true;
    const { dispatch } = loadWorker(caches);
    await expect(dispatch('install')).rejects.toThrow('network error');
    expect(caches.stores.has(CURRENT)).toBe(false);
  });

  it('offline navigation serves THIS build’s shell, not the older one (v0.6.2 #10)', async () => {
    const caches = new FakeCaches({
      'oxide-tei-v0.4.1-aaaaaaaa': shell('old'), // created first
      [CURRENT]: shell('new'),
    });
    const { dispatch } = loadWorker(caches);
    const response = await dispatch('fetch', navigate('https://example.test/app/'));
    expect(await response!.text()).toBe('new shell');
  });

  it('unhashed same-origin files come from the current generation first; others still from any (v0.6.2 #10)', async () => {
    const caches = new FakeCaches({
      'oxide-tei-v0.4.1-aaaaaaaa': {
        'https://example.test/app/manifest.json': 'old manifest',
        'https://example.test/app/assets/lazy-OLD.js': 'old chunk',
      },
      [CURRENT]: { 'https://example.test/app/manifest.json': 'new manifest' },
    });
    const { dispatch } = loadWorker(caches);
    expect(
      await (await dispatch('fetch', get('https://example.test/app/manifest.json')))!.text(),
    ).toBe('new manifest');
    // An old tab's lazy chunk is only in its own generation's cache.
    expect(
      await (await dispatch('fetch', get('https://example.test/app/assets/lazy-OLD.js')))!.text(),
    ).toBe('old chunk');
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

const watch = (
  container: FakeContainer,
  extra: { generation?: string; applyTimeoutMs?: number } = {},
) => {
  const updates: UpdateHandle[] = [];
  const reasons: UpdateReason[] = [];
  const reload = vi.fn();
  const stop = watchServiceWorkerUpdates(
    (u, reason) => {
      updates.push(u);
      reasons.push(reason);
    },
    {
      container: container as unknown as ServiceWorkerContainer,
      reload,
      ...extra,
    },
  );
  return { updates, reasons, reload, stop };
};

/** A new worker finishes installing and waits. */
function install(container: FakeContainer): FakeWorker {
  const worker = new FakeWorker();
  container.registration.installing = worker;
  container.registration.emit('updatefound');
  worker.state = 'installed';
  container.registration.installing = null;
  container.registration.waiting = worker;
  worker.emit('statechange');
  return worker;
}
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

    updates[0].apply();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();
    container.emit('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('another tab activating the update never reloads this tab, but tells it (v0.6.2 #11)', async () => {
    const container = new FakeContainer();
    const { updates, reasons, reload } = watch(container);
    await settle();
    install(container);
    expect(reasons).toEqual(['waiting']);

    // The other tab accepted: our controller changes, nothing is waiting.
    container.registration.waiting = null;
    container.emit('controllerchange');
    expect(reload).not.toHaveBeenCalled();
    expect(reasons).toEqual(['waiting', 'activated-elsewhere']);

    // The notice that is still on screen now just reloads.
    updates[0].apply();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('"Reload" after two deploys activates the NEWEST waiting worker (v0.6.2 #11)', async () => {
    const container = new FakeContainer();
    const { updates, reload } = watch(container);
    await settle();
    const first = install(container);
    const second = install(container); // replaces `first`, which is now redundant
    updates[0].apply(); // the handle announced for `first`
    expect(first.postMessage).not.toHaveBeenCalled();
    expect(second.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    container.emit('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a newer worker that installs after "Reload" was clicked is activated too (v0.6.2 #11)', async () => {
    const container = new FakeContainer();
    const { updates, reasons, reload } = watch(container);
    await settle();
    install(container);
    updates[0].apply();
    const newer = install(container); // the told worker became redundant
    expect(newer.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reasons).toEqual(['waiting']); // no second notice
    container.emit('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('"Reload" is never a no-op: without a controller change it reloads after a while (v0.6.2 #11)', async () => {
    vi.useFakeTimers();
    try {
      const container = new FakeContainer();
      const { updates, reload } = watch(container, { applyTimeoutMs: 5000 });
      await vi.advanceTimersByTimeAsync(0);
      install(container);
      updates[0].apply();
      vi.advanceTimersByTime(4999);
      expect(reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(reload).toHaveBeenCalledTimes(1);
      container.emit('controllerchange'); // late — must not reload twice
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('an update check that finds the same waiting worker does not announce it again (v0.6.2 #12)', async () => {
    const container = new FakeContainer();
    container.registration.waiting = new FakeWorker();
    const { updates } = watch(container);
    await settle();
    expect(updates).toHaveLength(1);
    // registration.update() with nothing new: no updatefound, no statechange.
    await container.registration.update();
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(updates).toHaveLength(1);
  });

  it('reports the build it runs to the worker, again after a controller change (v0.6.2 #9)', async () => {
    const container = new FakeContainer();
    const controller = { postMessage: vi.fn() };
    container.controller = controller;
    watch(container, { generation: 'oxide-tei-v1-abc' });
    await settle();
    expect(controller.postMessage).toHaveBeenCalledWith({
      type: 'CLIENT_GENERATION',
      cache: 'oxide-tei-v1-abc',
    });
    const next = { postMessage: vi.fn() };
    container.controller = next;
    container.emit('controllerchange');
    expect(next.postMessage).toHaveBeenCalledWith({
      type: 'CLIENT_GENERATION',
      cache: 'oxide-tei-v1-abc',
    });
  });

  it('the first install taking control is not an update', async () => {
    const container = new FakeContainer();
    container.controller = null;
    const { reasons, reload } = watch(container);
    await settle();
    container.controller = {};
    container.emit('controllerchange');
    expect(reasons).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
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
