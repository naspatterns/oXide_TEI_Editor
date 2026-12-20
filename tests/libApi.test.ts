// @vitest-environment node
/**
 * v0.9.0: the library API (src/core/api.ts through the Node entry
 * src/lib/index.ts) — no browser globals in this environment.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  decodeXml,
  diskFileResolver,
  getXmlPlatform,
  loadBuiltinSchema,
  loadRelaxNgSchema,
  loadSchematron,
  SchemaLoadError,
  validateDocument,
  validateFiles,
  validatePaths,
  type FileInput,
  type Schema,
} from '../src/lib/index';
import { MUTATIONS, RICH_ALL_DOC, RICH_LITE_DOC } from './accuracy/fixtures';

const FIX = path.resolve(__dirname, 'fixtures');
const read = (p: string) => fs.readFileSync(path.join(FIX, p), 'utf8');
const TEI_NS = 'http://www.tei-c.org/ns/1.0';
const RNG_NS = 'http://relaxng.org/ns/structure/1.0';

let lite: Schema;
let all: Schema;
let poem: Schema;

beforeAll(async () => {
  lite = await loadBuiltinSchema('tei_lite');
  all = await loadBuiltinSchema('tei_all');
  poem = await loadRelaxNgSchema(read('rng-multi/poem.rng'), {
    path: 'poem.rng',
    resolve: diskFileResolver(path.join(FIX, 'rng-multi/poem.rng')),
  });
}, 60_000);

const teiDoc = (body: string, prolog = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>${prolog}
<TEI xmlns="${TEI_NS}"><teiHeader><fileDesc><titleStmt><title>t</title></titleStmt>
<publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader>
<text><body>${body}</body></text></TEI>`;

describe('environment', () => {
  it('runs on the Node platform with no browser globals', () => {
    expect(typeof (globalThis as { DOMParser?: unknown }).DOMParser).toBe('undefined');
    expect(getXmlPlatform().name).toBe('node');
  });
});

describe('schemas', () => {
  it('built-ins load at the full level with their embedded rules', () => {
    for (const s of [lite, all]) {
      expect(s.kind).toBe('builtin');
      expect(s.checkingLevel).toBe('full');
      expect(s.embeddedRuleCount).toBeGreaterThan(0);
      expect(Object.isFrozen(s)).toBe(true);
    }
    expect(lite.id).toBe('tei_lite');
    expect(all.name).toBe('TEI All');
  });

  it('rejects an unknown built-in and an object it did not make', async () => {
    await expect(loadBuiltinSchema('tei_bogus' as 'tei_all')).rejects.toThrow(TypeError);
    await expect(validateDocument('<a/>', { schema: { ...lite } as Schema })).rejects.toThrow(
      /Not a schema/,
    );
  });

  it('a multi-file RELAX NG schema resolves its includes through the resolver', () => {
    expect(poem.kind).toBe('relaxng');
    expect(poem.id).toBe('custom_poem');
    expect(poem.checkingLevel).toBe('full');
  });

  it('missing includes: SchemaLoadError naming every missing file', async () => {
    const err = await loadRelaxNgSchema(read('rng-multi/poem.rng'), { path: 'poem.rng' }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(SchemaLoadError);
    expect((err as Error).message).toMatch(/core\.rng/);
    expect((err as Error).message).toMatch(/header\.rng/);
  });

  it('not a RELAX NG schema: SchemaLoadError', async () => {
    await expect(loadRelaxNgSchema(teiDoc('<p>x</p>'))).rejects.toBeInstanceOf(SchemaLoadError);
    await expect(loadRelaxNgSchema('<grammar')).rejects.toBeInstanceOf(SchemaLoadError);
  });

  it('the resolver is never asked for an absolute URL by the disk resolver', async () => {
    const r = diskFileResolver(path.join(FIX, 'rng-multi/poem.rng'));
    expect(await r('http://example.org/x.rng')).toBeNull();
    expect(await r('modules/core.rng')).toContain(RNG_NS);
    expect(await r('modules/does-not-exist.rng')).toBeNull();
  });
});

describe('validateDocument', () => {
  it('valid document → valid, full, no diagnostics', async () => {
    // (references off: the rich fixtures hold a few genuinely dangling "#x" pointers)
    for (const [doc, schema] of [
      [RICH_LITE_DOC, lite],
      [RICH_ALL_DOC, all],
    ] as const) {
      const r = await validateDocument(doc, { schema, references: false });
      expect(r.diagnostics).toEqual([]);
      expect(r).toMatchObject({
        valid: true,
        wellFormed: true,
        checkingLevel: 'full',
        errorCount: 0,
      });
    }
  });

  it('every accuracy mutation is reported with a RELAX NG source and a position', async () => {
    for (const m of MUTATIONS.filter((x) => x.detected && x.base !== 'all')) {
      const r = await validateDocument(m.apply(RICH_LITE_DOC), { schema: lite });
      expect(r.valid, m.label).toBe(false);
      const d = r.diagnostics.find((x) => x.severity === 'error' || x.severity === 'warning')!;
      expect(['relaxng', 'schematron']).toContain(d.source);
      expect(d.line).toBeGreaterThanOrEqual(1);
      expect(d.column).toBeGreaterThanOrEqual(1);
    }
  });

  it('not well-formed → wellFormed false, source well-formedness', async () => {
    const r = await validateDocument('<TEI><p>x</TEI>', { schema: lite });
    expect(r.wellFormed).toBe(false);
    expect(r.valid).toBe(false);
    expect(r.diagnostics[0].source).toBe('well-formedness');
    expect(r.diagnostics[0].severity).toBe('error');
  });

  it('no schema → level none, well-formedness only, no note about a schema', async () => {
    const r = await validateDocument('<a><b/></a>');
    expect(r).toMatchObject({
      checkingLevel: 'none',
      valid: false,
      wellFormed: true,
      errorCount: 0,
    });
    expect(r.diagnostics).toEqual([]);
  });

  it('reference warnings are advisory: counted apart, never make a document invalid', async () => {
    const doc = teiDoc('<p><ref target="#nowhere">x</ref></p>');
    const on = await validateDocument(doc, { schema: lite });
    expect(on.referenceWarningCount).toBe(1);
    expect(on.warningCount).toBe(0);
    expect(on.valid).toBe(true);
    expect(on.diagnostics.map((d) => d.source)).toEqual(['reference']);
    const off = await validateDocument(doc, { schema: lite, references: false });
    expect(off.diagnostics).toEqual([]);
  });

  it('entities with markup → level limited with a limited notice', async () => {
    const doc = teiDoc('<p>&mk;</p>', '\n<!DOCTYPE TEI [<!ENTITY mk "<hi>m</hi>">]>');
    const r = await validateDocument(doc, { schema: lite });
    expect(r.checkingLevel).toBe('limited');
    expect(r.valid).toBe(false);
    expect(r.errorCount).toBe(0);
    expect(r.diagnostics.some((d) => d.notice === 'limited')).toBe(true);
  });

  it('embeddedRules: false turns the schema’s own Schematron off', async () => {
    // TEI: @subtype without @type is a Schematron (not grammar) error in TEI All.
    const doc = teiDoc('<p><name subtype="x">a</name></p>');
    const on = await validateDocument(doc, { schema: all });
    const off = await validateDocument(doc, { schema: all, embeddedRules: false });
    const sch = (r: typeof on) => r.diagnostics.filter((d) => d.source === 'schematron');
    expect(sch(on).length).toBeGreaterThan(0);
    expect(sch(off)).toEqual([]);
  });
});

describe('Schematron', () => {
  it('a rule set with includes: files read relative to it, assertions fire', async () => {
    const dir = path.join(FIX, 'schematron/include');
    const rules = await loadSchematron(fs.readFileSync(path.join(dir, 'rules.sch'), 'utf8'), {
      path: 'rules.sch',
      resolve: diskFileResolver(path.join(dir, 'rules.sch')),
    });
    expect(rules.active).toBeGreaterThan(0);
    const valid = await validateDocument(fs.readFileSync(path.join(dir, 'valid.xml'), 'utf8'), {
      schematron: rules,
    });
    const invalid = await validateDocument(fs.readFileSync(path.join(dir, 'invalid.xml'), 'utf8'), {
      schematron: [rules],
    });
    expect(valid.diagnostics.filter((d) => !d.notice)).toEqual([]);
    const fired = invalid.diagnostics.filter((d) => !d.notice);
    expect(fired.length).toBeGreaterThan(0);
    expect(fired.every((d) => d.source === 'schematron')).toBe(true);
  });

  it('without the included file the include is listed as skipped, never guessed', async () => {
    const dir = path.join(FIX, 'schematron/include');
    const rules = await loadSchematron(fs.readFileSync(path.join(dir, 'rules.sch'), 'utf8'), {
      path: 'rules.sch',
    });
    expect(rules.skips.some((s) => /include/.test(s.where))).toBe(true);
  });

  it('a non-Schematron file is refused', async () => {
    await expect(loadSchematron('<a/>')).rejects.toThrow(/Schematron/);
  });
});

describe('validateFiles: per-file schema selection', () => {
  const ALL_URL = 'https://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_all.rng';
  const model = (href: string) =>
    `\n<?xml-model href="${href}" type="application/xml" schematypens="${RNG_NS}"?>`;
  const poemDoc = read('rng-multi/docs/valid.xml');
  const withModel = (doc: string, href: string) =>
    doc.replace(/^(<\?xml[^>]*\?>)?/, `$1${model(href)}`);

  const inputs: FileInput[] = [
    { path: 'a/declared-all.xml', read: async () => teiDoc('<p>x</p>', model(ALL_URL)) },
    { path: 'a/assumed.xml', read: async () => teiDoc('<p>x</p>') },
    { path: 'b/poem.xml', read: async () => withModel(poemDoc, '../schemas/poem.rng') },
    {
      path: 'b/remote.xml',
      read: async () => teiDoc('<p>x</p>', model('http://example.org/x.rng')),
    },
    { path: 'b/missing.xml', read: async () => teiDoc('<p>x</p>', model('nope.rng')) },
    {
      path: 'c/unreadable.xml',
      read: async () => {
        throw new Error('EACCES: permission denied');
      },
    },
    { path: 'c/schema.rng', read: async () => read('rng-multi/poem.rng') },
  ];

  it('declared / assumed / project / remote / missing / unreadable / schema file', async () => {
    const asked: string[] = [];
    const progress: number[] = [];
    const { files, skippedSchemaFiles } = await validateFiles(inputs, {
      onProgress: (done) => progress.push(done),
      resolveSchemaFile: async (href, docPath) => {
        asked.push(`${docPath} → ${href}`);
        if (href !== '../schemas/poem.rng') return null;
        return {
          path: 'poem.rng',
          text: read('rng-multi/poem.rng'),
          resolve: diskFileResolver(path.join(FIX, 'rng-multi/poem.rng')),
        };
      },
    });
    const by = Object.fromEntries(files.map((f) => [f.path, f]));

    expect(by['a/declared-all.xml'].schema).toMatchObject({ id: 'tei_all', source: 'declared' });
    expect(by['a/declared-all.xml'].valid).toBe(true);

    expect(by['a/assumed.xml'].schema).toMatchObject({ id: 'tei_lite', source: 'assumed' });
    expect(by['a/assumed.xml'].valid).toBe(true);

    expect(by['b/poem.xml'].schema).toMatchObject({
      id: 'custom_poem',
      name: 'poem',
      source: 'declared',
      href: '../schemas/poem.rng',
    });
    expect(by['b/poem.xml'].valid).toBe(true);
    expect(by['b/poem.xml'].checkingLevel).toBe('full');

    expect(by['b/remote.xml'].schema.error).toMatch(/not fetched/);
    expect(by['b/remote.xml'].checkingLevel).toBe('none');
    expect(by['b/remote.xml'].valid).toBe(false);
    // "Schema not loaded" is a note about the check, not a warning about the document.
    expect(by['b/remote.xml'].warningCount).toBe(0);
    expect(by['b/remote.xml'].diagnostics).toMatchObject([
      { source: 'checker', notice: 'not-checked' },
    ]);

    expect(by['b/missing.xml'].schema.error).toMatch(/not found/);
    expect(by['b/missing.xml'].checkingLevel).toBe('none');

    expect(by['c/unreadable.xml'].readError).toMatch(/EACCES/);
    expect(by['c/unreadable.xml'].valid).toBe(false);

    expect(skippedSchemaFiles).toEqual(['c/schema.rng']);
    // The remote href never reached the resolver.
    expect(asked).toEqual(['b/poem.xml → ../schemas/poem.rng', 'b/missing.xml → nope.rng']);
    expect(progress.length).toBeGreaterThan(0);
  });

  it('a forced schema is used for every file (source "option")', async () => {
    const { files } = await validateFiles(inputs.slice(0, 2), { schema: all });
    expect(files.map((f) => f.schema)).toEqual([
      { id: 'tei_all', name: 'TEI All', source: 'option' },
      { id: 'tei_all', name: 'TEI All', source: 'option' },
    ]);
  });
});

describe('validatePaths (disk)', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxide-lib-'));
    fs.cpSync(path.join(FIX, 'rng-multi'), path.join(dir, 'schemas'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'docs'));
    // LF first: a Windows checkout (core.autocrlf) hands the fixture over
    // with CRLF, and the CRLF copy below would then get "\r\r\n".
    const doc = read('rng-multi/docs/bad-type.xml')
      .replace(/\r\n/g, '\n')
      .replace(
        /^(<\?xml[^>]*\?>)?/,
        `$1\n<?xml-model href="../schemas/poem.rng" schematypens="${RNG_NS}"?>`,
      );
    fs.writeFileSync(path.join(dir, 'docs/lf.xml'), doc);
    // Same document, CRLF + UTF-8 BOM, and UTF-16LE with BOM: same positions.
    fs.writeFileSync(
      path.join(dir, 'docs/crlf.xml'),
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(doc.replace(/\n/g, '\r\n'))]),
    );
    fs.writeFileSync(
      path.join(dir, 'docs/utf16.xml'),
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(doc.replace(/UTF-8/i, 'UTF-16'), 'utf16le'),
      ]),
    );
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('reads the declared schema next to the document; line ends and encodings do not move positions', async () => {
    const paths = ['lf', 'crlf', 'utf16'].map((n) => path.join(dir, 'docs', `${n}.xml`));
    const { files } = await validatePaths(paths);
    const [lf, crlf, utf16] = files;
    expect(lf.schema).toMatchObject({ id: 'custom_poem', source: 'declared' });
    expect(lf.errorCount).toBeGreaterThan(0);
    const pos = (f: typeof lf) => f.diagnostics.map((d) => [d.line, d.column, d.message]);
    expect(pos(crlf)).toEqual(pos(lf));
    expect(pos(utf16)).toEqual(pos(lf));
  });
});

describe('decodeXml', () => {
  it('BOMs, declared encodings, line ends', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(decodeXml(Uint8Array.from([0xef, 0xbb, 0xbf, ...enc('<a/>')]))).toBe('<a/>');
    expect(decodeXml(enc('<a>\r\nb\rc</a>'))).toBe('<a>\nb\nc</a>');
    const latin1 = Uint8Array.from([
      ...enc('<?xml version="1.0" encoding="ISO-8859-1"?><a>'),
      0xe9,
      ...enc('</a>'),
    ]);
    expect(decodeXml(latin1)).toContain('<a>é</a>');
    const be = Uint8Array.from([0xfe, 0xff, 0x00, 0x3c, 0x00, 0x61, 0x00, 0x2f, 0x00, 0x3e]);
    expect(decodeXml(be)).toBe('<a/>');
    // An encoding the runtime does not know: read as UTF-8.
    expect(decodeXml(enc('<?xml version="1.0" encoding="x-unknown"?><a/>'))).toContain('<a/>');
  });
});
