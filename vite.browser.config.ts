/**
 * The browser validation entry (v0.11.0), second step of `npm run build:lib`:
 * src/lib/browser.ts → dist-lib/browser.js + dist-lib/browser-chunks/.
 *
 * Unlike the Node build (vite.lib.config.ts) it has no external imports —
 * fontoxpath is bundled, as its own lazy chunk; so are the two built-in
 * grammars — so the files work copied into any web app, with or without a
 * bundler. Uses the browser's own DOMParser / XPath.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { thirdPartyNotices } from './vite-notices';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
};

export default defineConfig({
  plugins: [thirdPartyNotices(__dirname, 'dist-lib/browser.js')],
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __EMBED_SLIM__: 'false',
    'import.meta.env.DEV': 'false',
    'process.env.NODE_ENV': '"production"',
  },
  esbuild: { drop: ['console', 'debugger'] },
  build: {
    outDir: 'dist-lib',
    emptyOutDir: false, // vite.lib.config.ts has just written there
    target: 'es2022',
    sourcemap: false,
    lib: { entry: resolve(__dirname, 'src/lib/browser.ts'), formats: ['es'] },
    rollupOptions: {
      output: {
        entryFileNames: 'browser.js',
        chunkFileNames: 'browser-chunks/[name]-[hash].js',
      },
    },
  },
});
