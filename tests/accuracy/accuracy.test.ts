/**
 * Validation ACCURACY harness.
 *
 * The rest of the suite checks that the validator does what its code says.
 * This file checks that what it says is TRUE, against documents whose
 * validity was established with a real RELAX NG validator (xmllint) and the
 * official TEI schemas:
 *
 *   PRECISION — a valid document must produce ZERO diagnostics. Before this
 *     harness existed, uploading the official tei_lite.rng and opening the
 *     app's own 23-line template produced 133 errors, and a real 2,500-line
 *     edition produced 11,631 — all false.
 *   RECALL — an injected error must be reported. Tracked as a ratchet (see
 *     MUTATIONS in fixtures.ts).
 *
 * See tests/accuracy/README.md for how to re-verify ground truth and how to
 * add your own (private) schema + documents under tests/accuracy/local/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseRng } from '../../src/schema/rngParser';
import { RngGrammar } from '../../src/schema/relaxng';
import { SchemaEngine } from '../../src/schema/SchemaEngine';
import { validateXml } from '../../src/schema/xmlValidator';
import { getTeiAllElements, getTeiLiteElements } from '../../src/schema/teiStaticSchema';
import type { ElementSpec, SchemaInfo, ValidationError } from '../../src/types/schema';
import {
  ID_MUTATIONS,
  MINIMAL_DOC,
  MULTI_FILE_MUTATIONS,
  MUTATIONS,
  RICH_ALL_DOC,
  RICH_LITE_DOC,
} from './fixtures';

const FIXTURE_DIR = path.resolve(__dirname, '../../src/schema/official');
const LOCAL_DIR = path.resolve(__dirname, 'local');

function toSchema(id: string, elements: ElementSpec[]): SchemaInfo {
  return {
    id,
    name: id,
    elements,
    elementMap: new Map(elements.map((e) => [e.name, e])),
    hasSalveGrammar: false,
  };
}

/**
 * An uploaded .rng as the app sees it: element tables for completion plus the
 * compiled grammar that validation runs on. `heuristic: true` omits the
 * grammar, i.e. the fallback used for schemas the engine cannot compile.
 */
function loadRng(file: string, heuristic = false): SchemaInfo {
  const source = fs.readFileSync(file, 'utf8');
  const schema = toSchema(path.basename(file), parseRng(source));
  if (!heuristic) schema.grammar = new RngGrammar(source);
  return schema;
}

/** Compact, readable failure output: message kinds with counts. */
function summarize(errors: ValidationError[]): string[] {
  const counts = new Map<string, number>();
  for (const e of errors) {
    const key = `${e.severity}: ${e.message}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([k, n]) => `${n}× ${k}`);
}

function expectNoDiagnostics(doc: string, schema: SchemaInfo) {
  expect(summarize(validateXml(doc, schema))).toEqual([]);
}

// ---------------------------------------------------------------------------
// Uploaded .rng path (parseRng) — the official TEI schemas
// ---------------------------------------------------------------------------

describe('accuracy: official TEI .rng (upload path)', () => {
  let teiLite: SchemaInfo;
  let teiAll: SchemaInfo;

  beforeAll(() => {
    teiLite = loadRng(path.join(FIXTURE_DIR, 'tei_lite.rng'));
    teiAll = loadRng(path.join(FIXTURE_DIR, 'tei_all.rng'));
  });

  it('extracts every element of the official schemas', () => {
    expect(teiLite.elements.length).toBe(140);
    expect(teiAll.elements.length).toBe(588);
  });

  describe('precision: valid documents produce zero diagnostics', () => {
    it('tei_lite.rng × minimal template', () => expectNoDiagnostics(MINIMAL_DOC, teiLite));
    it('tei_lite.rng × rich TEI Lite document', () => expectNoDiagnostics(RICH_LITE_DOC, teiLite));
    it('tei_all.rng × minimal template', () => expectNoDiagnostics(MINIMAL_DOC, teiAll));
    it('tei_all.rng × rich TEI Lite document', () => expectNoDiagnostics(RICH_LITE_DOC, teiAll));
    it('tei_all.rng × rich TEI All document', () => expectNoDiagnostics(RICH_ALL_DOC, teiAll));
  });

  describe('recall: injected errors (ratchet)', () => {
    for (const mutation of MUTATIONS) {
      it(`${mutation.detected ? 'detects' : 'KNOWN GAP —'} ${mutation.label}`, () => {
        const base = mutation.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC;
        const mutated = mutation.apply(base);
        expect(mutated, 'mutation did not apply — fixture drifted').not.toBe(base);
        for (const schema of mutation.base === 'all' ? [teiAll] : [teiLite, teiAll]) {
          const found = validateXml(mutated, schema).length > 0;
          if (mutation.detected) {
            expect(found, `${schema.name} missed: ${mutation.label}`).toBe(true);
          } else if (found) {
            // Progress! Flip `detected` to true in fixtures.ts to lock it in.
            expect.fail(`${schema.name} now detects "${mutation.label}" — set detected: true`);
          }
        }
      });
    }
  });

  it('keeps suggested ("semi-open") value lists as completion suggestions', () => {
    // <q type="…"> offers suggested values but accepts anything.
    const type = teiAll.elementMap.get('q')?.attributes?.find((a) => a.name === 'type');
    expect(type?.values?.length).toBeGreaterThan(0);
    expect(type?.valuesOpen).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Built-in schemas (teiStaticSchema / generated P5 data)
// ---------------------------------------------------------------------------

describe('accuracy: built-in schemas', () => {
  let builtinLite: SchemaInfo;
  let builtinAll: SchemaInfo;

  beforeAll(async () => {
    const engine = new SchemaEngine();
    builtinLite = await engine.loadBuiltin('tei_lite');
    builtinAll = await engine.loadBuiltin('tei_all');
  });

  it('validate against the official grammars', () => {
    expect(builtinLite.grammar).toBeDefined();
    expect(builtinAll.grammar).toBeDefined();
  });

  it('detect every injected error', () => {
    for (const mutation of MUTATIONS) {
      const base = mutation.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC;
      for (const schema of mutation.base === 'all' ? [builtinAll] : [builtinLite, builtinAll]) {
        expect(
          validateXml(mutation.apply(base), schema).length,
          `${schema.name}: ${mutation.label}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('TEI All × minimal template', () => expectNoDiagnostics(MINIMAL_DOC, builtinAll));
  it('TEI All × rich TEI Lite document', () => expectNoDiagnostics(RICH_LITE_DOC, builtinAll));
  it('TEI All × rich TEI All document', () => expectNoDiagnostics(RICH_ALL_DOC, builtinAll));
  it('TEI Lite × minimal template', () => expectNoDiagnostics(MINIMAL_DOC, builtinLite));
  it('TEI Lite × rich TEI Lite document', () => expectNoDiagnostics(RICH_LITE_DOC, builtinLite));
});

// ---------------------------------------------------------------------------
// Heuristic fallback (no compiled grammar): used when a schema cannot be
// compiled. It detects less, but must never flag a valid document.
// ---------------------------------------------------------------------------

describe('accuracy: heuristic fallback stays precise', () => {
  let teiLite: SchemaInfo;
  let teiAll: SchemaInfo;
  let builtinLite: SchemaInfo;
  let builtinAll: SchemaInfo;

  beforeAll(async () => {
    teiLite = loadRng(path.join(FIXTURE_DIR, 'tei_lite.rng'), true);
    teiAll = loadRng(path.join(FIXTURE_DIR, 'tei_all.rng'), true);
    builtinLite = toSchema('builtin tei_lite', getTeiLiteElements());
    builtinAll = toSchema('builtin tei_all', await getTeiAllElements());
  });

  it('tei_lite.rng × minimal template', () => expectNoDiagnostics(MINIMAL_DOC, teiLite));
  it('tei_lite.rng × rich TEI Lite document', () => expectNoDiagnostics(RICH_LITE_DOC, teiLite));
  it('tei_all.rng × rich TEI Lite document', () => expectNoDiagnostics(RICH_LITE_DOC, teiAll));
  it('tei_all.rng × rich TEI All document', () => expectNoDiagnostics(RICH_ALL_DOC, teiAll));
  it('built-in TEI Lite × rich TEI Lite document', () =>
    expectNoDiagnostics(RICH_LITE_DOC, builtinLite));
  it('built-in TEI All × rich TEI All document', () =>
    expectNoDiagnostics(RICH_ALL_DOC, builtinAll));
});

// ---------------------------------------------------------------------------
// v0.6.0: multi-file schema (<include>/<externalRef>) and ID/IDREF fixtures,
// loaded through the upload path. Ground truth: xmllint --relaxng.
// ---------------------------------------------------------------------------

describe('accuracy: multi-file and ID fixtures (v0.6.0)', () => {
  const FIX = path.resolve(__dirname, '../fixtures');
  const multiFiles = [
    'modules/core.rng',
    'modules/header.rng',
    'common/datatypes.rng',
    'common/author.rng',
    'parts/note.rng',
  ].map((p) => ({ path: p, text: fs.readFileSync(path.join(FIX, 'rng-multi', p), 'utf8') }));
  let multi: SchemaInfo;
  let ids: SchemaInfo;
  const multiDoc = fs.readFileSync(path.join(FIX, 'rng-multi/docs/valid.xml'), 'utf8');
  const idDoc = fs.readFileSync(path.join(FIX, 'rng-idref/valid.xml'), 'utf8');

  beforeAll(async () => {
    const engine = new SchemaEngine();
    multi = await engine.loadCustomRng(
      fs.readFileSync(path.join(FIX, 'rng-multi/poem.rng'), 'utf8'),
      'poem',
      'poem.rng',
      { companions: multiFiles },
    );
    ids = await engine.loadCustomRng(
      fs.readFileSync(path.join(FIX, 'rng-idref/ids.rng'), 'utf8'),
      'ids',
      'ids.rng',
    );
  });

  it('valid documents → zero diagnostics', () => {
    expectNoDiagnostics(multiDoc, multi);
    expectNoDiagnostics(idDoc, ids);
  });

  for (const [name, list, doc, schema] of [
    ['multi-file', MULTI_FILE_MUTATIONS, multiDoc, () => multi],
    ['ID/IDREF', ID_MUTATIONS, idDoc, () => ids],
  ] as const) {
    for (const mutation of list) {
      it(`${name}: detects ${mutation.label}`, () => {
        const mutated = mutation.apply(doc);
        expect(mutated, 'mutation did not apply — fixture drifted').not.toBe(doc);
        expect(validateXml(mutated, schema()).length).toBeGreaterThan(0);
      });
    }
  }
});

// ---------------------------------------------------------------------------
// Private corpus (gitignored): tests/accuracy/local/<name>/schema.rng
//                              tests/accuracy/local/<name>/valid/*.xml
// ---------------------------------------------------------------------------

const localCorpora = fs.existsSync(LOCAL_DIR)
  ? fs
      .readdirSync(LOCAL_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(LOCAL_DIR, d.name, 'schema.rng')))
      .map((d) => d.name)
  : [];

describe.skipIf(localCorpora.length === 0)('accuracy: local private corpus', () => {
  for (const name of localCorpora) {
    const dir = path.join(LOCAL_DIR, name);
    const validDir = path.join(dir, 'valid');
    const docs = fs.existsSync(validDir)
      ? fs.readdirSync(validDir).filter((f) => f.endsWith('.xml'))
      : [];
    for (const docFile of docs) {
      it(`${name}/schema.rng × ${docFile} (valid) → zero diagnostics`, () => {
        const doc = fs.readFileSync(path.join(validDir, docFile), 'utf8');
        expectNoDiagnostics(doc, loadRng(path.join(dir, 'schema.rng')));
        expectNoDiagnostics(doc, loadRng(path.join(dir, 'schema.rng'), true));
      });
    }
  }
});

// ---------------------------------------------------------------------------
// Ground-truth helper: ACCURACY_DUMP_DIR=/some/dir npx vitest run tests/accuracy
// writes every fixture + mutated document so they can be re-checked with
// xmllint / jing (see README.md).
// ---------------------------------------------------------------------------

const dumpDir = process.env.ACCURACY_DUMP_DIR;
describe.skipIf(!dumpDir)('accuracy: dump fixtures for external validation', () => {
  it('writes documents', () => {
    fs.mkdirSync(dumpDir!, { recursive: true });
    fs.writeFileSync(path.join(dumpDir!, 'valid-minimal.xml'), MINIMAL_DOC);
    fs.writeFileSync(path.join(dumpDir!, 'valid-rich-lite.xml'), RICH_LITE_DOC);
    fs.writeFileSync(path.join(dumpDir!, 'valid-rich-all.xml'), RICH_ALL_DOC);
    MUTATIONS.forEach((m, i) => {
      fs.writeFileSync(
        path.join(
          dumpDir!,
          `invalid-${String(i + 1).padStart(2, '0')}${m.base === 'all' ? '-all' : ''}.xml`,
        ),
        m.apply(m.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC),
      );
    });
    // v0.6.0 fixtures: check against tests/fixtures/rng-multi/poem.rng and
    // tests/fixtures/rng-idref/ids.rng respectively.
    const fix = path.resolve(__dirname, '../fixtures');
    const multiDoc = fs.readFileSync(path.join(fix, 'rng-multi/docs/valid.xml'), 'utf8');
    const idDoc = fs.readFileSync(path.join(fix, 'rng-idref/valid.xml'), 'utf8');
    MULTI_FILE_MUTATIONS.forEach((m, i) =>
      fs.writeFileSync(path.join(dumpDir!, `invalid-multi-${i + 1}.xml`), m.apply(multiDoc)),
    );
    ID_MUTATIONS.forEach((m, i) =>
      fs.writeFileSync(path.join(dumpDir!, `invalid-ids-${i + 1}.xml`), m.apply(idDoc)),
    );
  });
});
