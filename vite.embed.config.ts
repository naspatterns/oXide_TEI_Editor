/**
 * The vendorable embed build (v0.11.0): `npm run build:embed` → dist-embed/.
 *
 * The same app as `npm run build`, for a host app that serves the editor from
 * its OWN origin: copy dist-embed/ into any sub-folder of the static site and
 * point an iframe at it. Differences from the web app:
 *   - always in embed mode (`__EMBED_BUILD__`), with or without `?embed=1`;
 *   - no service worker, no manifest, no icons (nothing from public/);
 *   - no request to any other origin: no Google Fonts, a stricter CSP;
 *   - only .html, .js, .css and .txt files, relative URLs throughout.
 * tests/embedBuild.test.ts scans the output for these rules. Guide:
 * docs/embedding-workbench.md.
 *
 * `npm run build:embed:slim` (`--mode slim`, v0.11.1) → dist-embed-slim/: the
 * same, for a host that ALWAYS supplies its schema. `__EMBED_SLIM__` removes
 * what such a host can never reach — the built-in TEI schemas (grammars and
 * tables), the AI demo and the corpus Problems panel (src/schema/buildFlags.ts).
 * A separate folder, so that the two cannot be mixed up when copying.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { manualChunks } from './vite-chunks';
import { embedBuild } from './vite-embed';
import { thirdPartyNotices } from './vite-notices';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
};

export default defineConfig(({ mode }) => {
  const slim = mode === 'slim';
  const outDir = slim ? 'dist-embed-slim' : 'dist-embed';
  return {
    plugins: [react(), embedBuild(__dirname), thirdPartyNotices(__dirname, outDir)],
    base: './',
    publicDir: false,
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      // No time in it: the same source gives the same files to vendor.
      __BUILD_STAMP__: JSON.stringify(`${pkg.version}-embed${slim ? '-slim' : ''}`),
      __EMBED_BUILD__: 'true',
      __EMBED_SLIM__: JSON.stringify(slim),
    },
    esbuild: { drop: ['console', 'debugger'] },
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        output: {
          // Slim: the TEI P5 tables are never imported; without this their
          // manual chunk would still be written, empty.
          manualChunks: slim
            ? (id: string) =>
                id.includes('src/schema/teiP5Generated') ? undefined : manualChunks(id)
            : manualChunks,
        },
      },
    },
  };
});
