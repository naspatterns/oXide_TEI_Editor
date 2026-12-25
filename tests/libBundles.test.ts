// @vitest-environment node
/**
 * The files of dist-lib/ a host copies (v0.11.0): browser.js pulls in none of
 * the editor and touches neither storage nor the network, embed-host.js has
 * no import, and each comes with ONE .d.ts that a TypeScript project can use
 * without anything else. Builds into node_modules/.cache/ unless
 * OXIDE_LIB_DIST names a finished `npm run build:lib`.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { missingNotices, type BundledPackage } from '../vite-notices';

const ROOT = path.resolve(__dirname, '..');
let out = path.join(ROOT, 'node_modules/.cache/oxide-lib-test');
/** What browser.js bundled, from its third-party-notices plugin (v0.11.1). */
const REPORT = path.join(ROOT, 'node_modules/.cache/oxide-lib-test.packages.jsonl');
let bundled: BundledPackage[] | null = null;
const run = (script: string, ...args: string[]) =>
  promisify(execFile)(process.execPath, [path.join(ROOT, script), ...args], {
    cwd: ROOT,
    env: { ...process.env, OXIDE_BUNDLE_REPORT: REPORT },
  });
const read = (name: string) => fs.readFileSync(path.join(out, name), 'utf8');

beforeAll(async () => {
  if (process.env.OXIDE_LIB_DIST) {
    out = path.resolve(ROOT, process.env.OXIDE_LIB_DIST);
    return;
  }
  fs.rmSync(REPORT, { force: true });
  const vite = (config: string, ...rest: string[]) =>
    run(
      'node_modules/vite/bin/vite.js',
      'build',
      '-c',
      config,
      '--outDir',
      out,
      '--logLevel',
      'error',
      ...rest,
    );
  const types = path.join(out, 'types');
  await Promise.all([
    vite('vite.lib.config.ts').then(() => vite('vite.browser.config.ts')),
    run(
      'node_modules/typescript/bin/tsc',
      '-p',
      'tsconfig.lib.json',
      '--noEmit',
      'false',
      '--declaration',
      '--emitDeclarationOnly',
      '--outDir',
      path.join(ROOT, 'node_modules/.cache/oxide-lib-types'),
    ),
  ]);
  fs.rmSync(types, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'node_modules/.cache/oxide-lib-types'), types, { recursive: true });
  await run('scripts/bundleTypes.mjs', types, out);
  bundled = fs
    .readFileSync(REPORT, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { build: string; packages: BundledPackage[] })
    .find((l) => l.build === 'dist-lib/browser.js')!.packages;
}, 240_000);

const imports = (js: string) => [
  ...[...js.matchAll(/(?:^|[;}\n])\s*import\s*(?:[\w*${},\s]+?from\s*)?["']([^"']+)["']/g)].map(
    (m) => m[1]!,
  ),
  ...[...js.matchAll(/(?:^|[;}\n])\s*export\s*[\w*${},\s]*?from\s*["']([^"']+)["']/g)].map(
    (m) => m[1]!,
  ),
];
const lazy = (js: string) => [...js.matchAll(/\bimport\(\s*["'`]([^"'`]+)/g)].map((m) => m[1]!);

describe('browser.js', () => {
  it('every package it bundles is in THIRD-PARTY-NOTICES.txt (v0.11.1)', (ctx) => {
    if (!bundled) return ctx.skip();
    expect(bundled.map((p) => p.name)).toEqual(['fontoxpath', 'prsc', 'whynot', 'xspattern']);
    const notices = fs.readFileSync(path.join(ROOT, 'public/THIRD-PARTY-NOTICES.txt'), 'utf8');
    expect(missingNotices(bundled, notices)).toEqual([]);
  });

  it('imports nothing up front; its lazy chunks are its own files', () => {
    const js = read('browser.js');
    expect(imports(js)).toEqual([]);
    const chunks = lazy(js);
    expect(chunks.some((c) => c.includes('fontoxpath'))).toBe(true);
    expect(chunks.some((c) => c.includes('tei_all'))).toBe(true);
    for (const c of chunks) {
      expect(c).toMatch(/^\.\/browser-chunks\//);
      const chunk = read(c);
      for (const i of [...imports(chunk), ...lazy(chunk)]) expect(i).toMatch(/^\.\.?\//);
    }
  });

  it('holds no editor, no storage, no network, no Node', () => {
    const names = [
      'browser.js',
      ...fs.readdirSync(path.join(out, 'browser-chunks')).map((f) => `browser-chunks/${f}`),
    ];
    for (const name of names) {
      const js = read(name);
      for (const word of [
        /react/i,
        /@codemirror|cm-editor|EditorView|HighlightStyle/,
        /jsdom/i,
        /idb-keyval/,
        /\b(?:local|session)Storage\b/,
        /\bindexedDB\b/,
        /\bfetch\(/,
        /XMLHttpRequest|WebSocket|EventSource|sendBeacon/,
        /serviceWorker/,
        /\brequire\(|["'`]node:/,
        /\bprocess\.(?!instruction)/,
      ])
        if (
          !(/teiP5|tei_all|tei_lite|teiAllOfficial/.test(name) && String(word).startsWith('/react'))
        )
          expect(js, `${name} ${word}`).not.toMatch(word);
      expect(js, name).not.toMatch(/\bnew Function\(|\beval\(/);
    }
  });
});

describe('Korean in browser.js (v0.12.0)', () => {
  it('the diagnostic messages and nothing else of the interface', async () => {
    const { diagnosticsKo } = await import('../src/i18n/ko/diagnostics');
    const own = JSON.stringify(Object.values(diagnosticsKo as Record<string, unknown>).map(String));
    const js = read('browser.js');
    const words = new Set(js.match(/[가-힣]{2,}/g));
    expect(words.size).toBeGreaterThan(50);
    expect([...words].filter((w) => !own.includes(w))).toEqual([]);
    for (const chunk of fs.readdirSync(path.join(out, 'browser-chunks')))
      if (!/^tei/i.test(chunk)) expect(read(`browser-chunks/${chunk}`)).not.toMatch(/[가-힣]/);
  });
});

describe('embed-host.js', () => {
  it('is one file without imports', () => {
    const js = read('embed-host.js');
    expect([...imports(js), ...lazy(js)]).toEqual([]);
    expect(js).toMatch(/export\s*\{[^}]*\bOxideEmbed\b/);
  });
});

describe('the .d.ts next to each file', () => {
  function errorsOf(source: string, lib: string[]) {
    // TypeScript names files with forward slashes on every system.
    const file = path.join(out, 'consumer.ts').split(path.sep).join('/');
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      skipLibCheck: false,
      types: [],
      lib,
    };
    const host = ts.createCompilerHost(options);
    const { getSourceFile, fileExists, readFile } = host;
    host.fileExists = (f) => f === file || fileExists(f);
    host.readFile = (f) => (f === file ? source : readFile(f));
    host.getSourceFile = (f, ...rest) =>
      f === file
        ? ts.createSourceFile(f, source, ts.ScriptTarget.ES2022)
        : getSourceFile(f, ...rest);
    const program = ts.createProgram([file], options, host);
    // Nothing but the two .d.ts files and TypeScript's own libraries is read.
    const own = program.getSourceFiles().filter((f) => !program.isSourceFileDefaultLibrary(f));
    return {
      files: own.map((f) => path.basename(f.fileName)).sort(),
      errors: ts
        .getPreEmitDiagnostics(program)
        .map(
          (d) =>
            `${d.file ? path.basename(d.file.fileName) : ''} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
        ),
    };
  }
  const LIB = ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'];

  it('a strict TypeScript host compiles against them alone', { timeout: 60_000 }, () => {
    const { files, errors } = errorsOf(
      `import { OxideEmbed, oxideEmbedUrl, linkFontStylesheet, type ClickData, type ThemeParams } from './embed-host.js';
       import { validate, diagnosticText, SchemaLoadError, type DocumentResult, type Diagnostic, type DiagnosticCode } from './browser.js';
       export async function host(iframe: HTMLIFrameElement, xml: string, rng: string) {
         iframe.src = oxideEmbedUrl('/oxide/index.html', { mode: 'view', chrome: 'viewer' });
         const editor = await OxideEmbed.connect(iframe);
         linkFontStylesheet(iframe, '/fonts/fonts.css');
         const theme: ThemeParams = { mode: 'dark', tokens: { text: '#fff' }, fonts: { ui: ['Pretendard'] } };
         const { ignored, lowContrast } = await editor.setTheme(theme);
         await editor.load({ text: xml, schema: { relaxng: { text: rng } } });
         await editor.setHighlights([{ style: 'changed', lines: [1] }]);
         editor.on('click', (c: ClickData) => c.path.map((e) => e.xmlId ?? e.name));
         editor.on('cursor', ({ line, selection }) => line + selection.from);
         const { text, changed }: { text: string; changed: boolean } = await editor.getDocument();
         await editor.reveal({ xmlId: 'p1', select: true });
         const { dirty } = await editor.setMode('view', { unsaved: 'discard' });
         const r: DocumentResult = await validate(xml, { schema: rng, references: false });
         const d: Diagnostic | undefined = r.diagnostics[0];
         const code: DiagnosticCode | undefined = d?.code;
         const names: readonly string[] = d?.expectedElements ?? d?.missingElements?.[0] ?? [];
         const shown: string = d ? diagnosticText(d, 'ko') : '';
         editor.on('validation', (v) => v.diagnostics[0]?.expectedElements?.join(', '));
         return [code, names, shown, ignored, lowContrast[0]?.ratio, text, changed, dirty, d?.line, SchemaLoadError.name];
       }`,
      LIB,
    );
    expect(errors).toEqual([]);
    expect(files).toEqual(['browser.d.ts', 'consumer.ts', 'embed-host.d.ts']);
  });

  it('wrong calls do not compile (the types are not just "any")', { timeout: 60_000 }, () => {
    const { errors } = errorsOf(
      `import { OxideEmbed } from './embed-host.js';
       import { diagnosticText, validate } from './browser.js';
       export function host(e: OxideEmbed) {
         e.setMode('read');
         e.setHighlights([{ style: 'purple' }]);
         e.reveal({ line: 1, xmlId: 'a' });
         validate('<a/>', { schema: 3 });
         diagnosticText({ message: '' }, 'de');
       }`,
      LIB,
    );
    expect(errors).toHaveLength(5);
  });
});
