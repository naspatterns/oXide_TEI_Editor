/**
 * Multi-file RELAX NG schemas (v0.6.0): <include> / <externalRef>.
 *
 * Fixtures: tests/fixtures/rng-multi/ — a 6-file schema with an include
 * override, a nested include (`../` path), xml:base, externalRef with ns
 * inheritance and embedded Schematron in an included module. Every verdict
 * asserted below was checked with `xmllint --relaxng poem.rng <doc>`
 * (libxml2 2.9.13); see the per-document comments.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  compileGrammar,
  fileSetResolver,
  flattenRng,
  GrammarUnsupportedError,
  IncludeError,
  listRngReferences,
  resolveRngHref,
  RngGrammar,
  type RngFile,
} from '../src/schema/relaxng';
import { parseRng } from '../src/schema/rngParser';
import { extractEmbeddedSchematron } from '../src/schema/schematron';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import { SchemaLoadError } from '../src/schema/schemaFile';
import { splitSchemaFileSet } from '../src/schema/schemaFileSet';
import { collectWorkspaceSchemaFiles } from '../src/file/workspaceSchema';
import type { FileTreeNode } from '../src/types/workspace';
import { setLocale } from '../src/i18n/i18n';

// These tests assert the KOREAN messages: select that locale explicitly
// (v0.8.0 — English is the default UI language).
beforeEach(() => setLocale('ko'));

const DIR = path.resolve(__dirname, 'fixtures/rng-multi');
const read = (rel: string) => fs.readFileSync(path.join(DIR, rel), 'utf8');

/** All fixture schema files, keyed by their path relative to DIR. */
const SCHEMA_FILES = [
  'poem.rng',
  'modules/core.rng',
  'modules/header.rng',
  'common/datatypes.rng',
  'common/author.rng',
  'parts/note.rng',
];
const files = (paths = SCHEMA_FILES): RngFile[] => paths.map((p) => ({ path: p, text: read(p) }));
const diskResolver = (rel: string) => {
  try {
    return read(rel);
  } catch {
    return null;
  }
};

const poemGrammar = () =>
  new RngGrammar(read('poem.rng'), { resolve: diskResolver, path: 'poem.rng' });
const messages = (g: RngGrammar, doc: string) =>
  g.validate(read(`docs/${doc}`)).map((e) => e.message);

describe('includes: href resolution', () => {
  it.each([
    ['poem.rng', 'modules/core.rng', 'modules/core.rng'],
    ['modules/core.rng', '../common/datatypes.rng', 'common/datatypes.rng'],
    ['modules/header.rng', '../common/', 'common/'],
    ['common/', 'author.rng', 'common/author.rng'],
    ['main.rng', '../up.rng', '../up.rng'],
    ['a/b.rng', './c%20d.rng', 'a/c d.rng'],
    ['a/b.rng', 'x.rng#frag', 'a/x.rng'],
    ['main.rng', 'https://tei-c.org/x/core.rng', 'https://tei-c.org/x/core.rng'],
  ])('%s + %s → %s', (base, href, expected) => {
    expect(resolveRngHref(base, href)).toBe(expected);
  });
});

describe('includes: the fixture schema (verdicts = xmllint)', () => {
  it('valid.xml validates (xmllint: validates)', () => {
    expect(messages(poemGrammar(), 'valid.xml')).toEqual([]);
  });

  it.each([
    // override in poem.rng makes @n required (xmllint: fails)
    ['missing-n.xml', /missing required attribute.*n/],
    // nested include ../common/datatypes.rng: positiveInteger (xmllint: fails)
    ['bad-count.xml', /Invalid value "0"/],
    // non-overridden part of core.rng still applies (xmllint: fails)
    ['bad-type.xml', /Invalid value "chorus"/],
    // externalRef inherits ns="urn:x-poem" (xmllint: fails)
    ['note-no-ns.xml', /note/],
    // xml:base="../common/" → common/author.rng, after title (xmllint: fails)
    ['author-order.xml', /author/],
    // start in poem.rng: oneOrMore stanza (xmllint: fails)
    ['no-stanza.xml', /incomplete/],
  ])('%s is rejected (xmllint: fails)', (doc, pattern) => {
    const found = messages(poemGrammar(), doc);
    expect(found.length).toBeGreaterThan(0);
    expect(found.join('\n')).toMatch(pattern);
  });

  it('the override REPLACES the included define (an @n-less line would be valid in core.rng)', () => {
    const merged = flattenRng(read('poem.rng'), 'poem.rng', diskResolver);
    const doc = new DOMParser().parseFromString(merged, 'application/xml');
    const lineDefines = Array.from(
      doc.getElementsByTagNameNS('http://relaxng.org/ns/structure/1.0', 'define'),
    ).filter((d) => d.getAttribute('name') === 'line');
    expect(lineDefines).toHaveLength(1);
    expect(lineDefines[0].getElementsByTagNameNS('*', 'attribute')).toHaveLength(1);
  });

  it('datatypeLibrary does not leak into an included file (pinned to "")', () => {
    const merged = flattenRng(read('poem.rng'), 'poem.rng', diskResolver);
    // parts/note.rng's root has no datatypeLibrary of its own.
    expect(merged).toMatch(
      /<element[^>]*name="note"[^>]*datatypeLibrary=""|<element[^>]*datatypeLibrary=""[^>]*name="note"/,
    );
  });

  it('completion tables and embedded Schematron see the merged grammar', () => {
    const merged = flattenRng(read('poem.rng'), 'poem.rng', diskResolver);
    const names = parseRng(merged)
      .map((e) => e.name)
      .sort();
    expect(names).toEqual(['author', 'header', 'line', 'note', 'poem', 'stanza', 'title']);
    const line = parseRng(merged).find((e) => e.name === 'line');
    expect(line?.attributes?.map((a) => a.name)).toEqual(['n']);
    const rules = extractEmbeddedSchematron(merged, 'poem');
    expect(rules?.testCount).toBe(1);
  });

  it('without a resolver a multi-file schema is still refused by the compiler', () => {
    expect(() => compileGrammar(read('poem.rng'))).toThrow(GrammarUnsupportedError);
  });

  it('single-file schemas pass through unchanged', () => {
    const single =
      '<element name="a" xmlns="http://relaxng.org/ns/structure/1.0"><empty/></element>';
    expect(flattenRng(single, 'a.rng', () => null)).toBe(single);
  });
});

describe('includes: errors (never a partial schema)', () => {
  it('names EVERY missing file, transitively', () => {
    const { missing } = listRngReferences(
      'broken/missing.rng',
      read('broken/missing.rng'),
      () => null,
    );
    expect(missing).toEqual(['broken/gone-one.rng', 'broken/sub/gone-two.rng']);
    try {
      flattenRng(read('broken/missing.rng'), 'broken/missing.rng', () => null);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(IncludeError);
      expect((err as IncludeError).code).toBe('missing');
      expect((err as IncludeError).files).toEqual([
        'broken/gone-one.rng',
        'broken/sub/gone-two.rng',
      ]);
    }
  });

  it('missing file deep in the set is found too', () => {
    const resolver = (p: string) => (p === 'common/author.rng' ? null : diskResolver(p));
    expect(() => flattenRng(read('poem.rng'), 'poem.rng', resolver)).toThrow(/author\.rng/);
  });

  it.each([
    ['broken/override-nothing.rng', 'override', /nosuch/],
    ['broken/start-override.rng', 'start-override', /start/],
    ['broken/cycle-a.rng', 'cycle', /cycle-a\.rng → cycle-b\.rng → cycle-a\.rng/],
  ])('%s → %s', (file, code, pattern) => {
    try {
      flattenRng(read(file), file, diskResolver);
      expect.unreachable();
    } catch (err) {
      expect((err as IncludeError).code).toBe(code);
      expect((err as Error).message).toMatch(pattern);
    }
  });

  it('a file included by <include> must be a grammar', () => {
    const main =
      '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><include href="author.rng"/><start><empty/></start></grammar>';
    expect(() => flattenRng(main, 'common/main.rng', diskResolver)).toThrow(
      expect.objectContaining({ code: 'not-grammar' }),
    );
  });
});

describe('includes: file sets (upload / drop)', () => {
  it('flat upload: hrefs with folders still find the selected files by name', () => {
    const flat = files().map((f) => ({ path: path.basename(f.path), text: f.text }));
    const g = new RngGrammar(read('poem.rng'), {
      resolve: fileSetResolver(flat),
      path: 'poem.rng',
    });
    expect(g.validate(read('docs/valid.xml'))).toEqual([]);
  });

  it('an ambiguous file name resolves to nothing', () => {
    const resolve = fileSetResolver([
      { path: 'a/x.rng', text: 'A' },
      { path: 'b/x.rng', text: 'B' },
    ]);
    expect(resolve('a/x.rng')).toBe('A');
    expect(resolve('c/x.rng')).toBeNull();
  });

  it('splitSchemaFileSet: the file nobody includes is the main schema', () => {
    const set = splitSchemaFileSet(files().reverse());
    expect(set?.main.path).toBe('poem.rng');
    expect(set?.companions).toHaveLength(5);
  });

  it('splitSchemaFileSet: independent schemas → null; two roots without one start → error', () => {
    const a = {
      path: 'a.rng',
      text: '<element name="a" xmlns="http://relaxng.org/ns/structure/1.0"><empty/></element>',
    };
    const b = { path: 'b.rng', text: a.text };
    expect(splitSchemaFileSet([a, b])).toBeNull();
    const inc = (name: string) => ({
      path: name,
      text: '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><include href="x.rng"/></grammar>',
    });
    expect(() =>
      splitSchemaFileSet([
        inc('m1.rng'),
        inc('m2.rng'),
        { path: 'x.rng', text: '<grammar xmlns="http://relaxng.org/ns/structure/1.0"/>' },
      ]),
    ).toThrow(SchemaLoadError);
  });
});

describe('includes: SchemaEngine.loadCustomRng', () => {
  it('loads the whole set as one schema', async () => {
    const companions = files().slice(1);
    const info = await new SchemaEngine().loadCustomRng(read('poem.rng'), 'poem', 'poem.rng', {
      companions,
    });
    expect(info.elements.map((e) => e.name).sort()).toEqual([
      'author',
      'header',
      'line',
      'note',
      'poem',
      'stanza',
      'title',
    ]);
    expect(info.sourceFileCount).toBe(6);
    expect(info.embeddedRules?.testCount).toBe(1);
    expect(info.grammar?.validate(read('docs/valid.xml'))).toEqual([]);
    expect(info.grammar?.validate(read('docs/missing-n.xml')).length).toBeGreaterThan(0);
    expect(info.loadWarnings).toBeUndefined();
  });

  it('refuses a set with missing files, naming each of them', async () => {
    const companions = files(['modules/core.rng', 'common/datatypes.rng']);
    const err = await new SchemaEngine()
      .loadCustomRng(read('poem.rng'), 'poem', 'poem.rng', { companions })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SchemaLoadError);
    expect((err as SchemaLoadError).code).toBe('needs-includes');
    const msg = (err as Error).message;
    for (const name of ['header.rng', 'note.rng']) expect(msg).toContain(name);
    expect(msg).toMatch(/함께 고르세요/);
    // author.rng is only reachable through the missing header.rng — the
    // message lists what is known to be missing now.
  });

  it('a broken set (override naming nothing) is refused with the reason', async () => {
    const err = await new SchemaEngine()
      .loadCustomRng(read('broken/override-nothing.rng'), 'x', 'override-nothing.rng', {
        companions: files(['modules/header.rng', 'common/author.rng']),
        mainPath: 'broken/override-nothing.rng',
      })
      .catch((e: unknown) => e);
    expect((err as SchemaLoadError).code).toBe('include-error');
    expect((err as Error).message).toContain('nosuch');
  });
});

describe('includes: workspace lookup', () => {
  const tree: FileTreeNode[] = [
    {
      name: 'schema',
      path: 'schema',
      type: 'directory',
      children: SCHEMA_FILES.map((p) => ({
        name: path.basename(p),
        path: `schema/${p}`,
        type: 'file' as const,
        handle: p as unknown as FileSystemFileHandle,
      })),
    } as FileTreeNode,
  ];

  it('reads every file the schema reaches, relative to it', async () => {
    const readCalls: string[] = [];
    const companions = await collectWorkspaceSchemaFiles(
      tree,
      'schema/poem.rng',
      read('poem.rng'),
      async (n) => {
        readCalls.push(n.path);
        return read(n.handle as unknown as string);
      },
    );
    expect(companions.map((c) => c.path).sort()).toEqual(
      SCHEMA_FILES.slice(1)
        .map((p) => `schema/${p}`)
        .sort(),
    );
    const g = new RngGrammar(read('poem.rng'), {
      resolve: fileSetResolver(companions),
      path: 'schema/poem.rng',
    });
    expect(g.validate(read('docs/valid.xml'))).toEqual([]);
    expect(readCalls).toHaveLength(5);
  });

  it('files missing from the folder are left out (loading then names them)', async () => {
    const partial = [
      { ...tree[0], children: tree[0].children?.filter((c) => !c.path.endsWith('note.rng')) },
    ];
    const companions = await collectWorkspaceSchemaFiles(
      partial as FileTreeNode[],
      'schema/poem.rng',
      read('poem.rng'),
      async (n) => read(n.handle as unknown as string),
    );
    expect(companions.some((c) => c.path.endsWith('note.rng'))).toBe(false);
    const err = await new SchemaEngine()
      .loadCustomRng(read('poem.rng'), 'poem', 'poem.rng', {
        companions,
        mainPath: 'schema/poem.rng',
      })
      .catch((e: unknown) => e);
    expect((err as Error).message).toContain('note.rng');
  });
});

describe('includes: no false alarms', () => {
  it('"<include" inside a comment or documentation is not a reference', () => {
    const src =
      '<grammar xmlns="http://relaxng.org/ns/structure/1.0"><!-- <include href="x.rng"/> --><start><element name="a"><empty/></element></start></grammar>';
    expect(flattenRng(src, 'a.rng', () => null)).toBe(src);
  });

  it('an include inside a foreign (annotation) element is ignored', () => {
    const src =
      '<grammar xmlns="http://relaxng.org/ns/structure/1.0" xmlns:a="urn:a"><a:doc><include href="x.rng"/></a:doc><start><element name="a"><empty/></element></start></grammar>';
    expect(listRngReferences('a.rng', src, () => null)).toEqual({ found: [], missing: [] });
  });
});

describe('includes: v0.6.1 — file identity, no self-resolution, exact workspace paths', () => {
  const NS = 'http://relaxng.org/ns/structure/1.0';
  const MAIN = `<grammar xmlns="${NS}"><include href="common.rng"/><start><ref name="doc"/></start></grammar>`;
  const layer = (href: string) =>
    `<grammar xmlns="${NS}"><include href="${href}"/><define name="doc" combine="choice"><element name="doc"><empty/></element></define></grammar>`;

  for (const href of ['base/common.rng', '../common.rng']) {
    it(`a flat set whose common.rng includes ${href}: "missing", not a hang`, async () => {
      const companions = [{ path: 'common.rng', text: layer(href) }];
      const t0 = performance.now();
      expect(() => listRngReferences('main.rng', MAIN, fileSetResolver(companions))).not.toThrow();
      expect(listRngReferences('main.rng', MAIN, fileSetResolver(companions)).missing).toEqual([
        href === '../common.rng' ? '../common.rng' : 'base/common.rng',
      ]);
      const err = await new SchemaEngine()
        .loadCustomRng(MAIN, 'main', 'main.rng', { companions })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SchemaLoadError);
      expect((err as SchemaLoadError).code).toBe('needs-includes');
      expect((err as SchemaLoadError).message).toContain('common.rng');
      expect(performance.now() - t0).toBeLessThan(2000);
    });
  }

  it('the name fallback still finds ANOTHER file of that name', () => {
    const resolve = fileSetResolver([
      { path: 'common.rng', text: layer('base/common.rng') },
      {
        path: 'base/common.rng',
        text: `<grammar xmlns="${NS}"><define name="x"><empty/></define></grammar>`,
      },
    ]);
    expect(listRngReferences('main.rng', MAIN, resolve)).toEqual({
      found: ['common.rng', 'base/common.rng'],
      missing: [],
    });
  });

  // Explicit timeout (v0.8.1): the work is fixed by what the test proves —
  // MAX_INCLUSIONS (2000) DOMParser passes before the cap fires, ~0.5 s alone
  // but past vitest's 5 s default on a loaded machine. Without the cap the
  // graph is infinite and the (synchronous) walk never ends — no timeout,
  // default or not, can stop it, so the timeout does not weaken the test.
  it('listRngReferences stops on a runaway include graph', { timeout: 30_000 }, () => {
    // every file includes a deeper path; a plain resolver answers all of them
    const resolve = (p: string) =>
      `<grammar xmlns="${NS}"><include href="d/${p.split('/').pop()}"/></grammar>`;
    expect(() => listRngReferences('a.rng', resolve('a.rng'), resolve)).toThrow(IncludeError);
  });

  it('a folder set resolves by exact path only (no name guessing)', async () => {
    const main = `<grammar xmlns="${NS}"><include href="b/common.rng"/><start><element name="doc"><empty/></element></start></grammar>`;
    const companions = [{ path: 'a/common.rng', text: `<grammar xmlns="${NS}"/>` }];
    // an upload set (flat) may use the one common.rng …
    await expect(
      new SchemaEngine().loadCustomRng(main, 'm', 'm.rng', { companions }),
    ).resolves.toBeTruthy();
    // … a folder has a layout: b/common.rng is missing
    const err = await new SchemaEngine()
      .loadCustomRng(main, 'm', 'm.rng', { companions, exactPaths: true })
      .catch((e: unknown) => e);
    expect((err as SchemaLoadError).code).toBe('needs-includes');
    expect((err as SchemaLoadError).message).toContain('b/common.rng');
  });

  it('workspace lookup falls back to a case-insensitive path when unambiguous', async () => {
    const node = (p: string) =>
      ({
        name: path.basename(p),
        path: p,
        type: 'file',
        handle: p as unknown as FileSystemFileHandle,
      }) as FileTreeNode;
    const main = `<grammar xmlns="${NS}"><include href="modules/core.rng"/><start><element name="doc"><empty/></element></start></grammar>`;
    const read = async (n: FileTreeNode) => `<grammar xmlns="${NS}"><!-- ${n.path} --></grammar>`;
    const one = await collectWorkspaceSchemaFiles(
      [node('s/Modules/Core.rng')],
      's/main.rng',
      main,
      read,
    );
    expect(one).toEqual([
      { path: 's/modules/core.rng', text: expect.stringContaining('s/Modules/Core.rng') },
    ]);
    const two = await collectWorkspaceSchemaFiles(
      [node('s/Modules/Core.rng'), node('s/MODULES/core.rng')],
      's/main.rng',
      main,
      read,
    );
    expect(two).toEqual([]);
  });
});
