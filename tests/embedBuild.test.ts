// @vitest-environment node
/**
 * The vendorable embed builds: scans what `npm run build:embed` (v0.11.0) and
 * `npm run build:embed:slim` (v0.11.1) write for the rules a host app relies
 * on — no request to another origin, no service worker, no file its deploy
 * check refuses, every bundled package in the notices. Builds into
 * node_modules/.cache/ unless OXIDE_EMBED_DIST / OXIDE_EMBED_SLIM_DIST name
 * finished builds.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { embedHtml } from '../vite-embed';
import { missingNotices, type BundledPackage } from '../vite-notices';
import { CSP_DIRECTIVES, EMBED_CSP_DIRECTIVES } from '../vite-csp';

const ROOT = path.resolve(__dirname, '..');

interface Build {
  label: string;
  mode: string | null;
  env: string;
  out: string;
  files: { name: string; size: number }[];
  /** What it bundled, from its third-party-notices plugin (null: not built here). */
  bundled: BundledPackage[] | null;
}
const BUILDS: Build[] = [
  { label: 'dist-embed', mode: null, env: 'OXIDE_EMBED_DIST' },
  { label: 'dist-embed-slim', mode: 'slim', env: 'OXIDE_EMBED_SLIM_DIST' },
].map((b) => ({
  ...b,
  out: path.join(ROOT, `node_modules/.cache/oxide-embed-test${b.mode ? `-${b.mode}` : ''}`),
  files: [],
  bundled: null,
}));
const [DEFAULT, SLIM] = BUILDS as [Build, Build];
const reader = (b: Build) => (name: string) => fs.readFileSync(path.join(b.out, name), 'utf8');

async function make(b: Build): Promise<void> {
  const report = `${b.out}.packages.jsonl`;
  fs.rmSync(report, { force: true });
  const given = process.env[b.env];
  if (given) b.out = path.resolve(ROOT, given);
  else {
    await promisify(execFile)(
      process.execPath,
      [
        path.join(ROOT, 'node_modules/vite/bin/vite.js'),
        'build',
        '-c',
        'vite.embed.config.ts',
        ...(b.mode ? ['--mode', b.mode] : []),
        '--outDir',
        b.out,
        '--emptyOutDir',
        '--logLevel',
        'error',
      ],
      { cwd: ROOT, env: { ...process.env, OXIDE_BUNDLE_REPORT: report } },
    );
    b.bundled = (
      JSON.parse(fs.readFileSync(report, 'utf8')) as { packages: BundledPackage[] }
    ).packages;
  }
  b.files = (fs.readdirSync(b.out, { recursive: true, withFileTypes: true }) as fs.Dirent[])
    .filter((f) => f.isFile())
    .map((f) => {
      const full = path.join(f.parentPath, f.name);
      return {
        name: path.relative(b.out, full).split(path.sep).join('/'),
        size: fs.statSync(full).size,
      };
    });
}

beforeAll(() => Promise.all(BUILDS.map(make)), 240_000);

describe.each(BUILDS)('$label: files', (b) => {
  const read = reader(b);
  const files = () => b.files;
  it('only pages, scripts, styles and licence texts', () => {
    expect(files().map((f) => f.name)).toEqual(
      expect.arrayContaining(['index.html', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt']),
    );
    for (const { name } of files()) expect(name).toMatch(/\.(html|js|css|txt)$/);
    expect(files().filter((f) => f.name.endsWith('.html'))).toHaveLength(1);
  });

  it('nothing the workbench deploy check refuses', () => {
    for (const { name } of files()) {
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
    for (const { name } of files().filter((f) => f.name.endsWith('.js'))) {
      expect(name).not.toMatch(/(^|\/)sw\.js$/);
      expect(read(name), name).not.toMatch(/serviceWorker\s*\.\s*register|sw\.js/);
    }
    expect(read('index.html')).not.toMatch(/manifest/);
  });

  it('every bundled package is in THIRD-PARTY-NOTICES.txt (v0.11.1)', (ctx) => {
    if (!b.bundled) return ctx.skip();
    const names = b.bundled.map((p) => p.name);
    for (const name of ['react', 'react-dom', '@codemirror/view', 'fontoxpath', 'idb-keyval'])
      expect(names).toContain(name);
    expect(missingNotices(b.bundled, read('THIRD-PARTY-NOTICES.txt'))).toEqual([]);
  });

  it('stays under 5 MB', () => {
    const total = files().reduce((n, f) => n + f.size, 0);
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

describe.each(BUILDS)('$label: addresses', (b) => {
  const read = reader(b);
  const files = () => b.files;
  it('the page and the styles refer to nothing outside the folder', () => {
    const html = read('index.html');
    const refs = [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(1);
    for (const ref of refs) {
      expect(ref).toMatch(/^\.\/assets\//);
      expect(
        files().some((f) => `./${f.name}` === ref),
        ref,
      ).toBe(true);
    }
    expect(html).not.toMatch(/https?:|["'(]\/\//);
    for (const { name } of files().filter((f) => f.name.endsWith('.css'))) {
      const css = read(name);
      expect(css, name).not.toMatch(/@import|https?:/i);
      for (const [, url] of css.matchAll(/url\(\s*["']?([^"')]+)/g))
        expect(url, name).toMatch(/^(data:|\.\/|#)/);
    }
  });

  it('scripts load only relative files; absolute addresses are names, not requests', () => {
    const others = new Map<string, string>();
    for (const { name } of files().filter((f) => f.name.endsWith('.js'))) {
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

/** What a host that always supplies its schema never needs (v0.11.1). */
const LEFT_OUT =
  /^assets\/(tei_all|tei_lite|tei-p5|teiAllOfficial|AIPanel|mockResponses|ProblemsPanel)-/;

describe('dist-embed-slim (v0.11.1)', () => {
  it('npm run build:embed:slim writes its own folder, never over dist-embed/', async () => {
    const { default: config } = await import('../vite.embed.config');
    const outDir = (mode: string) =>
      (typeof config === 'function' ? config({ mode, command: 'build' }) : config) as {
        build?: { outDir?: string };
      };
    expect(outDir('slim').build?.outDir).toBe('dist-embed-slim');
    expect(outDir('production').build?.outDir).toBe('dist-embed');
  });

  it('leaves out the built-in schemas, the AI demo and the Problems panel', () => {
    const names = (b: Build) => b.files.map((f) => f.name);
    expect(names(SLIM).filter((n) => LEFT_OUT.test(n))).toEqual([]);
    // … which the default build has.
    for (const part of [
      'tei_all',
      'tei_lite',
      'tei-p5',
      'teiAllOfficial',
      'AIPanel',
      'mockResponses',
      'ProblemsPanel',
    ])
      expect(
        names(DEFAULT).some((n) => n.startsWith(`assets/${part}-`)),
        part,
      ).toBe(true);
    // Nothing in it refers to a file it does not have.
    const read = reader(SLIM);
    for (const { name } of SLIM.files.filter((f) => f.name.endsWith('.js')))
      for (const [, file] of read(name).matchAll(/["'`]\.\/([\w.-]+\.(?:js|css))["'`]/g))
        expect(
          SLIM.files.some((f) => f.name === `assets/${file}`),
          `${name} → ${file}`,
        ).toBe(true);
  });

  it('is less than half the default build; the guards are folded at build time', () => {
    const total = (b: Build) => b.files.reduce((n, f) => n + f.size, 0);
    expect(total(SLIM)).toBeLessThan(total(DEFAULT) / 2);
    const allJs = (b: Build) =>
      b.files
        .filter((f) => f.name.endsWith('.js'))
        .map((f) => reader(b)(f.name))
        .join('\n');
    // The "not part of this build" branch exists only in the slim build.
    expect(allJs(SLIM)).toContain('is not part of this build (slim embed build)');
    expect(allJs(DEFAULT)).not.toContain('(slim embed build)');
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
