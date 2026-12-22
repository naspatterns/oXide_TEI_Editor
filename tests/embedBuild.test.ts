// @vitest-environment node
/**
 * The vendorable embed build (v0.11.0): scans what `npm run build:embed`
 * writes for the rules a host app relies on — no request to another origin,
 * no service worker, no file its deploy check refuses. Builds into
 * node_modules/.cache/ unless OXIDE_EMBED_DIST names a finished build.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { embedHtml } from '../vite-embed';
import { CSP_DIRECTIVES, EMBED_CSP_DIRECTIVES } from '../vite-csp';

const ROOT = path.resolve(__dirname, '..');
let out = path.join(ROOT, 'node_modules/.cache/oxide-embed-test');
let files: { name: string; size: number }[];
const read = (name: string) => fs.readFileSync(path.join(out, name), 'utf8');

beforeAll(async () => {
  if (process.env.OXIDE_EMBED_DIST) out = path.resolve(ROOT, process.env.OXIDE_EMBED_DIST);
  else
    await promisify(execFile)(
      process.execPath,
      [
        path.join(ROOT, 'node_modules/vite/bin/vite.js'),
        'build',
        '-c',
        'vite.embed.config.ts',
        '--outDir',
        out,
        '--emptyOutDir',
        '--logLevel',
        'error',
      ],
      { cwd: ROOT },
    );
  files = (fs.readdirSync(out, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((f) => f.isFile())
    .map((f) => {
      const full = path.join(f.parentPath, f.name);
      return {
        name: path.relative(out, full).split(path.sep).join('/'),
        size: fs.statSync(full).size,
      };
    });
}, 180_000);

describe('dist-embed: files', () => {
  it('only pages, scripts, styles and licence texts', () => {
    expect(files.map((f) => f.name)).toEqual(
      expect.arrayContaining(['index.html', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt']),
    );
    for (const { name } of files) expect(name).toMatch(/\.(html|js|css|txt)$/);
    expect(files.filter((f) => f.name.endsWith('.html'))).toHaveLength(1);
  });

  it('nothing the workbench deploy check refuses', () => {
    for (const { name } of files) {
      expect(name).not.toMatch(/\.(xml|tsv)$/i);
      expect(name).not.toMatch(/restricted/i);
      expect(name).not.toMatch(/p\d{4}\.(png|jpe?g|webp)$/i);
      for (const folder of name.split('/').slice(0, -1))
        expect(['canon', 'scans']).not.toContain(folder.toLowerCase());
      expect(read(name), name).not.toMatch(
        /#(?:cite|span|name|speaker|parallel|reading)-[0-9a-f]{8}/,
      );
    }
  });

  it('no service worker, no manifest', () => {
    for (const { name } of files.filter((f) => f.name.endsWith('.js'))) {
      expect(name).not.toMatch(/(^|\/)sw\.js$/);
      expect(read(name), name).not.toMatch(/serviceWorker\s*\.\s*register|sw\.js/);
    }
    expect(read('index.html')).not.toMatch(/manifest/);
  });

  it('stays under 5 MB', () => {
    const total = files.reduce((n, f) => n + f.size, 0);
    expect(total).toBeGreaterThan(1_000_000);
    expect(total).toBeLessThan(5_000_000);
  });
});

/** Hosts that only name things (namespaces, ids, text and links to click). */
const NAMES_ONLY = new Set([
  'www.tei-c.org',
  'tei-c.org',
  'relaxng.org',
  'www.w3.org',
  'purl.oclc.org',
  'www.ascc.net',
  'www.isocat.org',
]);

/**
 * Other hosts in the code: ids of fontoxpath's own namespaces, a link in a
 * schema error message, addresses in React's error texts. Nothing fetches
 * them (and the CSP would refuse).
 */
const ALLOWED_LINKS = ['fontoxml.com', 'fontoxpath', 'github.com', 'reactjs.org', 'roma.tei-c.org'];

describe('dist-embed: addresses', () => {
  it('the page and the styles refer to nothing outside the folder', () => {
    const html = read('index.html');
    const refs = [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(1);
    for (const ref of refs) {
      expect(ref).toMatch(/^\.\/assets\//);
      expect(
        files.some((f) => `./${f.name}` === ref),
        ref,
      ).toBe(true);
    }
    expect(html).not.toMatch(/https?:|["'(]\/\//);
    for (const { name } of files.filter((f) => f.name.endsWith('.css'))) {
      const css = read(name);
      expect(css, name).not.toMatch(/@import|https?:/i);
      for (const [, url] of css.matchAll(/url\(\s*["']?([^"')]+)/g))
        expect(url, name).toMatch(/^(data:|\.\/|#)/);
    }
  });

  it('scripts load only relative files; absolute addresses are names, not requests', () => {
    const others = new Map<string, string>();
    for (const { name } of files.filter((f) => f.name.endsWith('.js'))) {
      const js = read(name);
      for (const [, target] of js.matchAll(/\bimport\(\s*["'`]([^"'`]+)/g))
        expect(target, name).toMatch(/^\.\//);
      expect(js, name).not.toMatch(/fonts\.(googleapis|gstatic)/);
      expect(js, name).not.toMatch(
        /\b(?:new XMLHttpRequest|new WebSocket|new EventSource|sendBeacon|importScripts)\b/,
      );
      // The grammars and the TEI documentation quote many addresses in prose.
      if (/tei_all|tei_lite|tei-p5|teiAllOfficial/.test(name)) continue;
      for (const [url, host] of js.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)[^"'`\s)<]*/g))
        if (!NAMES_ONLY.has(host!)) others.set(host!, `${name}: ${url}`);
    }
    expect([...others.keys()].sort(), JSON.stringify([...others.values()])).toEqual(ALLOWED_LINKS);
  });

  it('the policy lets the page talk to its own origin only', () => {
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(read('index.html'))![1]!;
    for (const d of ["script-src 'self'", "connect-src 'self'", "font-src 'self'"])
      expect(csp.split('; ').map((x) => x.replace(/;$/, ''))).toContain(d);
    expect(csp).not.toMatch(/https?:|\*/);
    expect(EMBED_CSP_DIRECTIVES).toHaveLength(CSP_DIRECTIVES.length - 1);
  });
});

describe('embedHtml', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
  it('removes every outside reference (also with CRLF line ends)', () => {
    for (const input of [html, html.replace(/\n/g, '\r\n')]) {
      const result = embedHtml(input);
      expect(result).not.toMatch(/fonts\.g|manifest\.json|favicon|preconnect/);
      expect(result).toContain('Content-Security-Policy');
      expect(result).toContain('/src/main.tsx');
    }
  });
  it('fails when a line it must remove is not there, or a new outside one is', () => {
    expect(() => embedHtml(html.replace('rel="manifest"', 'rel="webmanifest"'))).toThrow(
      /manifest/,
    );
    expect(() =>
      embedHtml(html.replace('</head>', '<script src="//cdn.example/x.js"></script></head>')),
    ).toThrow(/another server/);
  });
});
