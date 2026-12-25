import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { manualChunks } from './vite-chunks';
import { injectCsp } from './vite-csp';
import { thirdPartyNotices } from './vite-notices';
import { buildPrecacheList, applySwBuildData } from './vite-sw';

// Read package.json synchronously so the version is available at config-load
// time. Avoids JSON-import attribute incompatibilities across Node versions.
const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
};

// Per-build stamp `<version>-<base36 time>`: the service worker's cache name
// (`oxide-tei-v<stamp>`) AND, via `__BUILD_STAMP__`, what the page reports to
// the worker as the build it runs (v0.6.2 — the worker keeps that cache).
const BUILD_STAMP = `${pkg.version}-${Date.now().toString(36)}`;

/**
 * Post-processes the emitted `dist/sw.js`:
 *   - `__BUILD_HASH__` → a per-build stamp (`<version>-<base36 timestamp>`),
 *     so the service worker's `CACHE_NAME` changes every release and the
 *     `activate` handler evicts the previous cache.
 *   - the precache marker → the list of hashed JS/CSS chunks emitted this
 *     build, so the full app shell is precached at install and the first
 *     offline start works (audit #9). The marker-missing case throws.
 * Pure logic lives in ./vite-sw.ts (unit-tested); this hook does the IO.
 */
function injectServiceWorkerBuildData(): Plugin {
  const stamp = BUILD_STAMP;
  return {
    name: 'inject-sw-build-data',
    apply: 'build',
    closeBundle() {
      const swPath = resolve(__dirname, 'dist/sw.js');
      if (!existsSync(swPath)) return;
      const assetsDir = resolve(__dirname, 'dist/assets');
      const assetFiles = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
      const precache = buildPrecacheList(assetFiles);
      const out = applySwBuildData(readFileSync(swPath, 'utf8'), { stamp, precache });
      writeFileSync(swPath, out);
    },
  };
}

// The CSP plugin (`injectCsp`) lives in ./vite-csp.ts so its injection logic
// can be unit-tested (tests/injectCsp.test.ts) — it now fails the build if the
// index.html anchor is missing instead of silently shipping no CSP (audit #2).

export default defineConfig({
  plugins: [
    react(),
    injectServiceWorkerBuildData(),
    injectCsp(),
    thirdPartyNotices(__dirname, 'dist'),
  ],
  base: './',
  // Inject the package version as a build-time constant so user-visible
  // surfaces (About dialog, etc.) stay in lockstep with package.json.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_STAMP__: JSON.stringify(BUILD_STAMP),
    // The app; the vendorable embed build is vite.embed.config.ts (v0.11.0).
    __EMBED_BUILD__: 'false',
    __EMBED_SLIM__: 'false',
  },
  esbuild: {
    drop: ['console', 'debugger'], // Remove console.* and debugger in production
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
});
