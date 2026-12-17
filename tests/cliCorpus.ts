/**
 * A small on-disk corpus for the oxide-validate tests (v0.9.0), built from
 * the committed fixtures in a temporary folder. Verdicts of the RELAX NG
 * part are xmllint's (tests/fixtures/rng-multi: valid.xml valid, the rest
 * invalid; the TEI documents are the accuracy harness's, checked against the
 * official grammars).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import AjvDraft04 from 'ajv-draft-04';
import addFormats from 'ajv-formats';
import { RICH_LITE_DOC } from './accuracy/fixtures';

const ROOT = path.resolve(__dirname, '..');
const FIX = path.resolve(__dirname, 'fixtures');
const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
const TEI_NS = 'http://www.tei-c.org/ns/1.0';

const model = (href: string) => `<?xml-model href="${href}" schematypens="${RNG_NS}"?>\n`;
const declare = (doc: string, href: string) =>
  doc.replace(
    /^(<\?xml[^>]*\?>\n?)?/,
    (m) => `${m}${m && !m.endsWith('\n') ? '\n' : ''}${model(href)}`,
  );

export const TEI_SMALL = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="${TEI_NS}"><teiHeader><fileDesc><titleStmt><title>t</title></titleStmt>
<publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader>
<text><body><p>x</p></body></text></TEI>
`;

/** A rule set whose only assertion is a warning (role="warning"). */
export const WARNING_RULES = `<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <ns prefix="tei" uri="${TEI_NS}"/>
  <pattern><rule context="tei:p"><assert test="@n" role="warning">a paragraph has no @n</assert></rule></pattern>
</schema>
`;

export interface Corpus {
  root: string;
  /** Valid at the full level (exit 0). */
  valid: string[];
  /** Invalid documents (exit 1). */
  invalid: string[];
  /** No problem, but checked below the full level (exit 3). */
  partial: string;
  /** A document with a dangling #pointer only (reference warning; exit 0). */
  reference: string;
  /** Not well-formed. */
  broken: string;
  rules: string;
  cleanup(): void;
}

export function makeCorpus(): Corpus {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oxide-cli-'));
  const w = (rel: string, text: string | Buffer) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
    return rel;
  };
  fs.cpSync(path.join(FIX, 'rng-multi'), path.join(root, 'schemas'), {
    recursive: true,
    filter: (src) => !src.includes(`${path.sep}docs`),
  });
  const docs = path.join(FIX, 'rng-multi/docs');
  const valid = [
    w(
      'corpus/poems/valid.xml',
      declare(fs.readFileSync(path.join(docs, 'valid.xml'), 'utf8'), '../../schemas/poem.rng'),
    ),
    w(
      'corpus/tei/lite.xml',
      declare(
        RICH_LITE_DOC,
        'http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng',
      ),
    ),
    // CRLF + BOM, no declaration → TEI Lite assumed.
    w(
      'corpus/tei/crlf.xml',
      Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(TEI_SMALL.replace(/\n/g, '\r\n')),
      ]),
    ),
  ];
  const invalid = ['bad-type.xml', 'missing-n.xml'].map((f) =>
    w(
      `corpus/poems/${f}`,
      declare(fs.readFileSync(path.join(docs, f), 'utf8'), '../../schemas/poem.rng'),
    ),
  );
  const partial = w(
    'elsewhere/remote.xml',
    declare(TEI_SMALL, 'https://example.org/schemas/private.rng'),
  );
  const reference = w(
    'elsewhere/pointer.xml',
    TEI_SMALL.replace('<p>x</p>', '<p><ref target="#nowhere">x</ref></p>'),
  );
  const broken = w('elsewhere/broken.xml', '<TEI><p>x</TEI>\n');
  const rules = w('rules/warn.sch', WARNING_RULES);
  return {
    root,
    valid,
    invalid,
    partial,
    reference,
    broken,
    rules,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

/** Validators for the JSON report schema and the vendored SARIF 2.1.0 schema. */
export function reportValidators() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const json = ajv.compile(
    JSON.parse(
      fs.readFileSync(path.join(ROOT, 'schemas/oxide-validate-report-1.schema.json'), 'utf8'),
    ),
  );
  const ajv4 = new AjvDraft04({ allErrors: true, strict: false });
  addFormats(ajv4);
  const sarif = ajv4.compile(
    JSON.parse(
      fs.readFileSync(path.join(ROOT, 'tests/fixtures/sarif/sarif-schema-2.1.0.json'), 'utf8'),
    ),
  );
  return { json, sarif };
}
