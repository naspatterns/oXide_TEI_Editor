/**
 * v0.9.0 gate: the Node platform (src/lib/nodePlatform.ts — its own jsdom
 * window + the `xpath` package) gives the SAME diagnostics as the path the
 * rest of the suite and the editor use (the default platform over the
 * environment's DOMParser) on every repo fixture and accuracy case:
 * message, severity, line, column, end, notice — and order.
 *
 * Each side compiles its own grammar with its own parser, so schema loading
 * is compared too. Schematron is compared against the BROWSER's verdicts in
 * tests/nodeSchematronFixtures.test.ts (jsdom's own XPath cannot evaluate
 * prefixed rules, so it is no reference for them); here the Node side must
 * additionally give 0 Schematron diagnostics with the TEI built-ins' embedded
 * rules on the valid accuracy documents (as Chromium does, e2e).
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBrowserPlatform, setXmlPlatform, type XmlPlatform } from '../src/schema/platform';
import { createNodePlatform } from '../src/lib/nodePlatform';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import { RngGrammar } from '../src/schema/relaxng';
import { parseRng } from '../src/schema/rngParser';
import { validateXml } from '../src/schema/xmlValidator';
import { checkDocumentText } from '../src/core/corpus';
import type { SchemaInfo, ValidationError } from '../src/types/schema';
import {
  ID_MUTATIONS,
  MINIMAL_DOC,
  MULTI_FILE_MUTATIONS,
  MUTATIONS,
  RICH_ALL_DOC,
  RICH_LITE_DOC,
} from './accuracy/fixtures';
import { ENGINE_CASES } from './fixtures/engineFixCases';

const FIX = path.resolve(__dirname, 'fixtures');
const OFFICIAL = path.resolve(__dirname, '../src/schema/official');
const read = (p: string) => fs.readFileSync(p, 'utf8');

const MULTI_COMPANIONS = [
  'modules/core.rng',
  'modules/header.rng',
  'common/datatypes.rng',
  'common/author.rng',
  'parts/note.rng',
].map((p) => ({ path: p, text: read(path.join(FIX, 'rng-multi', p)) }));

interface Side {
  name: string;
  platform: XmlPlatform;
  schemas: Record<string, SchemaInfo>;
  grammars: RngGrammar[];
}

const sides: Side[] = [
  {
    name: 'default (environment DOMParser)',
    platform: createBrowserPlatform(),
    schemas: {},
    grammars: [],
  },
  { name: 'node (nodePlatform)', platform: createNodePlatform(), schemas: {}, grammars: [] },
];

let previous: XmlPlatform | null = null;

function rngSchema(id: string, text: string): SchemaInfo {
  const elements = parseRng(text);
  return {
    id,
    name: id,
    elements,
    elementMap: new Map(elements.map((e) => [e.name, e])),
    hasSalveGrammar: false,
    grammar: new RngGrammar(text),
  };
}

beforeAll(async () => {
  previous = setXmlPlatform(null);
  for (const side of sides) {
    setXmlPlatform(side.platform);
    const engine = new SchemaEngine();
    side.schemas.builtinLite = await engine.loadBuiltin('tei_lite');
    side.schemas.builtinAll = await engine.loadBuiltin('tei_all');
    side.schemas.rngLite = rngSchema('tei_lite.rng', read(path.join(OFFICIAL, 'tei_lite.rng')));
    side.schemas.rngAll = rngSchema('tei_all.rng', read(path.join(OFFICIAL, 'tei_all.rng')));
    side.schemas.multi = await engine.loadCustomRng(
      read(path.join(FIX, 'rng-multi/poem.rng')),
      'poem',
      'poem.rng',
      { companions: MULTI_COMPANIONS },
    );
    side.schemas.ids = await engine.loadCustomRng(
      read(path.join(FIX, 'rng-idref/ids.rng')),
      'ids',
      'ids.rng',
    );
    side.grammars = ENGINE_CASES.map((c) => new RngGrammar(c.rng));
  }
  setXmlPlatform(null);
}, 120_000);

afterAll(() => {
  setXmlPlatform(previous);
});

const shape = (errors: ValidationError[]) =>
  errors.map(({ message, severity, line, column, endLine, endColumn, notice, checks }) => ({
    message,
    severity,
    line,
    column,
    endLine,
    endColumn,
    notice,
    checks,
  }));

/** Run `fn` on both sides and return [default, node]. */
function both<T>(fn: (side: Side) => T): [T, T] {
  const out = sides.map((side) => {
    setXmlPlatform(side.platform);
    try {
      return fn(side);
    } finally {
      setXmlPlatform(null);
    }
  });
  return [out[0], out[1]];
}

interface Case {
  label: string;
  doc: string;
  schema: string;
}

const multiDoc = read(path.join(FIX, 'rng-multi/docs/valid.xml'));
const idDoc = read(path.join(FIX, 'rng-idref/valid.xml'));

const CASES: Case[] = [];
for (const [docName, doc] of [
  ['minimal', MINIMAL_DOC],
  ['rich lite', RICH_LITE_DOC],
  ['rich all', RICH_ALL_DOC],
] as const)
  for (const schema of ['builtinLite', 'builtinAll', 'rngLite', 'rngAll'])
    CASES.push({ label: `${docName} × ${schema}`, doc, schema });
for (const m of MUTATIONS) {
  const base = m.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC;
  const schemas =
    m.base === 'all'
      ? ['builtinAll', 'rngAll']
      : ['builtinLite', 'builtinAll', 'rngLite', 'rngAll'];
  for (const schema of schemas)
    CASES.push({ label: `${m.label} × ${schema}`, doc: m.apply(base), schema });
}
for (const f of fs.readdirSync(path.join(FIX, 'rng-multi/docs')).sort())
  CASES.push({
    label: `rng-multi/docs/${f}`,
    doc: read(path.join(FIX, 'rng-multi/docs', f)),
    schema: 'multi',
  });
for (const m of MULTI_FILE_MUTATIONS)
  CASES.push({ label: `multi: ${m.label}`, doc: m.apply(multiDoc), schema: 'multi' });
CASES.push({ label: 'rng-idref/valid.xml', doc: idDoc, schema: 'ids' });
for (const m of ID_MUTATIONS)
  CASES.push({ label: `ids: ${m.label}`, doc: m.apply(idDoc), schema: 'ids' });
// Not well-formed input: the parser's own messages must agree too.
CASES.push({ label: 'not well-formed (unclosed)', doc: '<TEI><p>x</TEI>', schema: 'builtinLite' });
CASES.push({ label: 'not well-formed (bad entity)', doc: '<p>&nope;</p>', schema: 'rngLite' });

describe('Node platform vs default platform: identical diagnostics', () => {
  it(`covers ${CASES.length} schema × document cases`, () => {
    expect(CASES.length).toBeGreaterThan(80);
  });

  for (const c of CASES) {
    it(c.label, () => {
      const [a, b] = both((side) =>
        shape(validateXml(c.doc, side.schemas[c.schema], { references: true })),
      );
      expect(b).toEqual(a);
    });
  }

  it(`engine fix cases (${ENGINE_CASES.length}): identical grammar diagnostics`, () => {
    ENGINE_CASES.forEach((c, i) => {
      const [a, b] = both((side) => shape(side.grammars[i].validate(c.xml, { references: true })));
      expect(b, c.name).toEqual(a);
    });
  });
});

describe('Node platform: embedded TEI Schematron on valid documents', () => {
  for (const [label, doc, schema] of [
    ['TEI Lite × rich TEI Lite document', RICH_LITE_DOC, 'builtinLite'],
    ['TEI All × rich TEI All document', RICH_ALL_DOC, 'builtinAll'],
    ['TEI All × minimal template', MINIMAL_DOC, 'builtinAll'],
  ] as const) {
    it(`${label}: 0 diagnostics`, async () => {
      const node = sides[1];
      setXmlPlatform(node.platform);
      try {
        const schemaInfo = node.schemas[schema];
        expect(schemaInfo.embeddedRules).toBeTruthy();
        const checked = await checkDocumentText(doc, schema, schemaInfo, [], {
          references: false,
          embeddedRules: true,
        });
        expect(checked.errors.filter((e) => !e.notice)).toEqual([]);
        expect(checked.checkingLevel).toBe('full');
      } finally {
        setXmlPlatform(null);
      }
    });
  }
});
