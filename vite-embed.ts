import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { applyCsp, EMBED_CSP_DIRECTIVES } from './vite-csp';

/**
 * index.html of the vendorable embed build (v0.11.0): the app's page without
 * everything that asks another server or another file for something — Google
 * Fonts, the web-app manifest, the icon — and with the stricter CSP.
 *
 * Every removal must find its target: if index.html changes, the build fails
 * instead of shipping a page that calls out.
 */
export function embedHtml(html: string): string {
  let out = html.replace(/\s*<!-- Google Fonts:[\s\S]*?-->/, '');
  for (const [what, pattern, count] of [
    ['preconnect links', /\s*<link\s+rel="preconnect"[^>]*>/g, 2],
    ['the Google Fonts style sheet', /\s*<link\s+href="https:\/\/fonts[^>]*>/g, 1],
    ['the manifest link', /\s*<link\s+rel="manifest"[^>]*>/g, 1],
    ['the icon link', /\s*<link\s+rel="icon"[^>]*>/g, 1],
  ] as const) {
    const found = out.match(pattern)?.length ?? 0;
    if (found !== count)
      throw new Error(`[embed-build] index.html: expected ${count} × ${what}, found ${found}`);
    out = out.replace(pattern, '');
  }
  if (/(?:href|src)\s*=\s*["']?(?:https?:)?\/\//i.test(out))
    throw new Error('[embed-build] index.html still refers to another server');
  return applyCsp(out, EMBED_CSP_DIRECTIVES);
}

/** Applies `embedHtml` and puts the licence texts next to the page. */
export function embedBuild(root: string): Plugin {
  let outDir = '';
  return {
    name: 'embed-build',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: { order: 'pre', handler: embedHtml },
    writeBundle() {
      copyFileSync(resolve(root, 'LICENSE'), resolve(outDir, 'LICENSE.txt'));
      copyFileSync(
        resolve(root, 'public/THIRD-PARTY-NOTICES.txt'),
        resolve(outDir, 'THIRD-PARTY-NOTICES.txt'),
      );
    },
  };
}
