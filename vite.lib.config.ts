/**
 * Library + CLI build (v0.9.0): `npm run build:lib` → dist-lib/.
 *
 * A Node (SSR) build of src/lib/index.ts (the API) and src/lib/cli.ts (the
 * `oxide-validate` bin), ES modules, dependencies left as imports. The
 * official TEI grammars stay what they are in the web app: lazily imported
 * `?raw` chunks (dist-lib/chunks/tei_all.rng-*.js, tei_lite.rng-*.js), loaded
 * only when that built-in is asked for — one source of truth
 * (src/schema/official/), no file-system lookups next to the module (works
 * wherever the package is installed or bundled), and a tei_lite run never
 * reads the 1.1 MB tei_all grammar. Type declarations come from
 * `tsc -p tsconfig.lib.json` (see package.json).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { builtinModules } from 'node:module';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
  version: string;
  dependencies: Record<string, string>;
};

const external = [
  ...Object.keys(pkg.dependencies),
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
];

export default defineConfig({
  // No index.html, no public/ copy, no app plugins (CSP, service worker).
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    'import.meta.env.DEV': 'false',
    __EMBED_SLIM__: 'false',
  },
  esbuild: {
    // As in the web build: the results carry what the console messages said.
    drop: ['console', 'debugger'],
  },
  build: {
    ssr: true,
    outDir: 'dist-lib',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'src/lib/index.ts'),
        cli: resolve(__dirname, 'src/lib/cli.ts'),
        // v0.10.0: the host-page helper of the embedding protocol — a
        // dependency-free browser module (no Node import in it).
        'embed-host': resolve(__dirname, 'src/embed/host.ts'),
      },
      external: (id) => external.some((e) => id === e || id.startsWith(`${e}/`)),
      output: {
        format: 'es',
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        banner: (chunk) => (chunk.name === 'cli' && chunk.isEntry ? '#!/usr/bin/env node' : ''),
      },
    },
  },
});
