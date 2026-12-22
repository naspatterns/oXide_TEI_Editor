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
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { manualChunks } from './vite-chunks';
import { embedBuild } from './vite-embed';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
};

export default defineConfig({
  plugins: [react(), embedBuild(__dirname)],
  base: './',
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // No time in it: the same source gives the same files to vendor.
    __BUILD_STAMP__: JSON.stringify(`${pkg.version}-embed`),
    __EMBED_BUILD__: 'true',
  },
  esbuild: { drop: ['console', 'debugger'] },
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    rollupOptions: { output: { manualChunks } },
  },
});
