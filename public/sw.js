// Service Worker for offline support.
// `CACHE_VERSION` is rewritten at build time by the
// `inject-pwa-cache-version` plugin in vite.config.ts so each production
// build produces a fresh cache name and old caches are evicted on the next
// `activate` event. In dev (where `public/` is served verbatim) the literal
// placeholder string is used, which is fine — it stays stable across dev
// reloads.
const CACHE_VERSION = '__BUILD_HASH__';
const CACHE_NAME = `oxide-tei-v${CACHE_VERSION}`;

// Assets to cache on install. The hashed JS/CSS chunks are appended at build
// time by the `inject-sw-build-data` plugin (vite.config.ts) in place of the
// marker below — the SW can't name them literally because the hashes change
// every build. Without them the first offline start white-screened, since the
// chunks the page fetched before the SW took control were never cached
// (audit #9). In dev the marker stays a no-op comment (the SW isn't
// registered in dev anyway).
const PRECACHE_URLS = [
  './',
  './index.html',
  /*__PRECACHE_ASSETS__*/
];

// Cache Storage is shared by the whole ORIGIN, not just this app's path
// (naspatterns.github.io also serves other apps), so only names that start
// with this prefix are ours to delete or to answer from (v0.12.0). Every
// cache name this worker has ever used starts with it: 'oxide-tei-v1' (beta),
// 'oxide-tei-v1.0.0' (until v0.2.0), 'oxide-tei-v<version>-<build time>'.
const CACHE_PREFIX = 'oxide-tei-v';
// A digit must follow (v0.12.1): 'oxide-tei-viewer' would be another app's.
const isOwnCache = (name) =>
  name === CACHE_NAME || (name.startsWith(CACHE_PREFIX) && /^\d/.test(name.slice(CACHE_PREFIX.length)));

// Small bookkeeping cache shared by every version of this worker (v0.6.2):
//   ACTIVE_KEY  → the cache name of the generation that was last ACTIVATED;
//   CLIENTS_KEY → { clientId: cache name } — which build each open tab runs
//                 (pages report it, see src/pwa/serviceWorkerUpdates.ts).
const META_CACHE = 'oxide-tei-meta';
const ACTIVE_KEY = './__oxide-meta/active';
const CLIENTS_KEY = './__oxide-meta/clients';

async function readMeta(key, fallback) {
  try {
    const cache = await caches.open(META_CACHE);
    const response = await cache.match(key);
    return response ? await response.json() : fallback;
  } catch (e) {
    return fallback;
  }
}

async function writeMeta(key, value) {
  const cache = await caches.open(META_CACHE);
  await cache.put(key, new Response(JSON.stringify(value), {
    headers: { 'Content-Type': 'application/json' },
  }));
}

/**
 * Which caches to drop when this version takes over (pure — unit-tested).
 *
 * Kept:
 *  - the current generation;
 *  - every generation an open tab is still running (`clientGenerations`): a
 *    tab of an older build asks for its own hashed lazy chunks (TEI All, the
 *    Preview panel, …) only when first needed, and `caches.match()` finds
 *    them in its generation's cache (audit H-3);
 *  - the generation that was active until now (`previousActive`) — the one
 *    tabs that never reported their build run on.
 * Dropped: every other cache OF OURS, in particular generations that
 * installed but were never activated (superseded while waiting) and leftovers of failed
 * installs — previously "the newest other cache" was kept, which could be a
 * never-used waiting generation while the build open tabs ran was deleted.
 *
 * Without bookkeeping (the first update from a version that kept none), the
 * old rule applies: keep the newest other generation by build stamp
 * (`<version>-<base36 time>`). Caches of other apps on this origin are never
 * touched (v0.12.0; they used to be deleted); the bookkeeping cache is kept.
 */
function cachesToDelete(keys, current, previousActive, clientGenerations) {
  const keep = new Set([current, META_CACHE]);
  for (const name of clientGenerations || []) keep.add(name);
  if (previousActive) {
    keep.add(previousActive);
  } else {
    const stampTime = (key) => {
      if (!isOwnCache(key)) return NaN;
      return parseInt(key.slice(key.lastIndexOf('-') + 1), 36);
    };
    let newest = null;
    let newestTime = -Infinity;
    for (const key of keys) {
      if (key === current) continue;
      const time = stampTime(key);
      if (!Number.isNaN(time) && time > newestTime) {
        newest = key;
        newestTime = time;
      }
    }
    if (newest) keep.add(newest);
  }
  return keys.filter((key) => isOwnCache(key) && !keep.has(key));
}

self.addEventListener('install', (event) => {
  // No skipWaiting() here: a new version WAITS until the page asks for it
  // (the "update available — Reload" notice posts SKIP_WAITING) or until
  // every tab of the old version is closed. Taking over a running page
  // mid-session swapped the code under it. The very first install has no
  // predecessor and activates immediately on its own.
  //
  // A failed precache deletes its partial cache, so no half-filled cache is
  // left looking like a valid generation (v0.6.2); the install then fails.
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch((error) => caches.delete(CACHE_NAME).then(() => { throw error; }))
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'CLIENT_GENERATION' && typeof data.cache === 'string' && event.source) {
    // A tab tells us which build it runs, so activation keeps that cache.
    const clientId = event.source.id;
    event.waitUntil(
      readMeta(CLIENTS_KEY, {}).then((map) => {
        map[clientId] = data.cache;
        return writeMeta(CLIENTS_KEY, map);
      })
    );
  }
});

async function activate() {
  const previousActive = await readMeta(ACTIVE_KEY, null);
  const reported = await readMeta(CLIENTS_KEY, {});
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const openIds = new Set(open.map((c) => c.id));
  const live = {};
  for (const [id, name] of Object.entries(reported)) {
    if (openIds.has(id)) live[id] = name;
  }
  const keys = await caches.keys();
  await Promise.all(
    cachesToDelete(keys, CACHE_NAME, previousActive === CACHE_NAME ? null : previousActive, Object.values(live))
      .map((k) => caches.delete(k))
  );
  await writeMeta(CLIENTS_KEY, live);
  await writeMeta(ACTIVE_KEY, CACHE_NAME);
}

self.addEventListener('activate', (event) => {
  event.waitUntil(activate());
  self.clients.claim();
});

/**
 * Look in THIS generation's cache first, then in our older ones. A plain
 * `caches.match()` searches every cache of the origin in creation order, so
 * after an update it served the OLDER build's copy of unhashed files
 * (index.html, manifest, icons) — an offline start then ran the previous
 * build (v0.6.2) — and it could answer from another app's cache (v0.12.0).
 */
async function matchCurrentFirst(request, options) {
  const older = (await caches.keys()).filter(
    (name) => isOwnCache(name) && name !== CACHE_NAME
  );
  for (const cacheName of [CACHE_NAME, ...older]) {
    const hit = await caches.match(request, { ...options, cacheName });
    if (hit) return hit;
  }
  return undefined;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Network-first strategy for HTML navigation requests
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => matchCurrentFirst('./index.html'))
    );
    return;
  }

  // Only GET requests are cacheable.
  if (event.request.method !== 'GET') return;

  // Cache-first for Google Fonts (long-lived, well-known immutable URLs).
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      matchCurrentFirst(event.request).then((cached) =>
        cached || fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            // waitUntil keeps the SW alive until the write lands; otherwise the
            // put is a detached promise the browser may abort when it
            // terminates the worker after respondWith settles (audit #27).
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
          }
          return response;
        })
      )
    );
    return;
  }

  // Cache-first for OUR OWN assets (same origin only). We deliberately do
  // not cache arbitrary cross-origin responses: a malicious TEI document
  // that referenced `<graphic url="https://attacker.com/...">` used to be
  // able to permanently poison this cache with attacker-controlled
  // responses. Now those requests fall through to the browser's default
  // network handling and are not retained by the service worker.
  if (url.origin === self.location.origin) {
    // ignoreVary: our assets are content-hashed and immutable, so the URL
    // alone identifies them. Some hosts answer with `Vary: Origin`; a chunk
    // precached by the worker (no Origin header) then never matched the
    // page's module request (which has one), and lazily loaded parts of the
    // app — e.g. the TEI All schema — failed offline.
    event.respondWith(
      matchCurrentFirst(event.request, { ignoreVary: true }).then((cached) =>
        cached || fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            // waitUntil so the write isn't aborted if the SW is terminated
            // right after the response is returned (audit #27).
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
          }
          return response;
        })
      )
    );
    return;
  }

  // Other cross-origin requests: don't intercept.
});
