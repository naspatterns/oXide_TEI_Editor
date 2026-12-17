/**
 * Schema upload failure paths (v0.3.2).
 *
 * Before this release a wrong or unsupported file was registered as an EMPTY
 * schema without a word, and the document then lit up with "Unknown element"
 * on every tag. Each case below must now end in a SchemaLoadError whose
 * message names the cause — never in a registered schema.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { SchemaEngine } from '../src/schema/SchemaEngine';
import {
  classifySchemaFile,
  isRelaxNgSchema,
  SchemaLoadError,
  sniffRootElement,
} from '../src/schema/schemaFile';
import { extractEmbeddedSchematron, validateSchematron } from '../src/schema/schematron';
import {
  MAX_STORED_SCHEMAS,
  upsertStoredSchema,
  type StoredSchema,
} from '../src/schema/customSchemaStore';
import { findSchemaNode, resolveWorkspacePath } from '../src/file/workspaceSchema';
import {
  customSchemaIdForFileName,
  detectSchemaDeclarations,
  detectSchemaIdFromContent,
  findCustomSchemaDeclaration,
  schemaNameFromFileName,
} from '../src/utils/schemaDetector';
import type { FileTreeNode } from '../src/types/workspace';
import { setLocale } from '../src/i18n/i18n';

// These tests assert the KOREAN messages: select that locale explicitly
// (v0.8.0 — English is the default UI language).
beforeEach(() => setLocale('ko'));

const RNG = 'http://relaxng.org/ns/structure/1.0';
const SCH = 'http://purl.oclc.org/dsdl/schematron';

const GOOD_RNG = `<?xml version="1.0" encoding="UTF-8"?>
<!-- generated <grammar> look-alike in a comment must not confuse the sniffer -->
<grammar xmlns="${RNG}" ns="http://www.tei-c.org/ns/1.0">
  <start><ref name="poem"/></start>
  <define name="poem"><element name="poem"><oneOrMore><ref name="line"/></oneOrMore></element></define>
  <define name="line"><element name="line"><text/></element></define>
</grammar>`;

const MODULAR_RNG = `<grammar xmlns="${RNG}">
  <include href="modules/core.rng"/>
  <include href='modules/header.rng'/>
  <start><ref name="TEI"/></start>
</grammar>`;

const OLD_RNG = `<grammar xmlns="http://relaxng.org/ns/structure/0.9"><start><element name="a"><text/></element></start></grammar>`;
const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="a"/></xs:schema>`;
const TEI_DOC = `<?xml version="1.0"?>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><p>x</p></body></text></TEI>`;
const ODD = `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><schemaSpec ident="my" start="TEI"/></body></text></TEI>`;
const RNC = `namespace tei = "http://www.tei-c.org/ns/1.0"\nstart = element tei:TEI { text }`;
const DTD = `<!ELEMENT TEI (teiHeader, text)>`;
const SCHEMATRON = `<schema xmlns="${SCH}"><pattern><rule context="a"><assert test="b">need b</assert></rule></pattern></schema>`;

async function loadError(source: string, fileName: string): Promise<SchemaLoadError> {
  try {
    await new SchemaEngine().loadCustomRng(source, fileName.replace(/\.\w+$/, ''), fileName);
  } catch (err) {
    expect(err).toBeInstanceOf(SchemaLoadError);
    return err as SchemaLoadError;
  }
  throw new Error(`${fileName} was accepted as a schema`);
}

describe('classifySchemaFile', () => {
  it.each([
    ['rng', GOOD_RNG, 'a.rng'],
    ['rng-old', OLD_RNG, 'a.rng'],
    ['xsd', XSD, 'a.xsd'],
    ['tei-document', TEI_DOC, 'doc.xml'],
    ['odd', ODD, 'my.odd'],
    ['rnc', RNC, 'a.rnc'],
    ['dtd', DTD, 'a.dtd'],
    ['schematron', SCHEMATRON, 'rules.sch'],
    ['other-xml', '<html><body/></html>', 'page.xml'],
    ['not-xml', 'just some text', 'notes.txt'],
  ])('recognises %s', (kind, text, name) => {
    expect(classifySchemaFile(text, name)).toBe(kind);
  });

  it('goes by content, not by extension', () => {
    expect(classifySchemaFile(TEI_DOC, 'schema.rng')).toBe('tei-document');
    expect(isRelaxNgSchema(GOOD_RNG, 'schema.xml')).toBe(true);
    expect(classifySchemaFile(RNC, 'schema.rng')).toBe('rnc');
  });

  it('reads the root through BOM, declaration, comments, DOCTYPE and prefixes', () => {
    const tricky = `\uFEFF<?xml version="1.0"?>\n<!DOCTYPE g [ <!ENTITY x "<a>"> ]>\n<!-- c -->\n<rng:grammar\n   xmlns:rng='${RNG}' a="x>y">`;
    expect(sniffRootElement(tricky)).toEqual({ local: 'grammar', ns: RNG });
    expect(classifySchemaFile(tricky + '</rng:grammar>', 'x.rng')).toBe('rng');
    expect(sniffRootElement('   ')).toBeNull();
  });

  it('a bare <element> pattern is a valid RELAX NG schema', () => {
    expect(isRelaxNgSchema(`<element name="a" xmlns="${RNG}"><text/></element>`)).toBe(true);
  });
});

describe('SchemaEngine.loadCustomRng never registers an unusable file', () => {
  it('loads a real schema and records where it came from', async () => {
    const info = await new SchemaEngine().loadCustomRng(GOOD_RNG, 'poem', 'poem.rng');
    expect(info.id).toBe('custom_poem');
    expect(info.elements.map((e) => e.name)).toEqual(['line', 'poem']);
    expect(info.sourceFileName).toBe('poem.rng');
    expect(info.embeddedRules).toBeNull();
    expect(info.loadWarnings).toBeUndefined();
  });

  it('modular schema (<include>): names the files it needs', async () => {
    const err = await loadError(MODULAR_RNG, 'tei_modular.rng');
    expect(err.code).toBe('needs-includes');
    expect(err.message).toContain('modules/core.rng');
    expect(err.message).toContain('modules/header.rng');
    expect(err.message).toMatch(/함께 고르세요/);
  });

  it('partly modular schema is refused too (v0.6.0: never a partial grammar)', async () => {
    const partial = GOOD_RNG.replace('<start>', '<include href="extra.rng"/><start>');
    const err = await loadError(partial, 'partial.rng');
    expect(err.code).toBe('needs-includes');
    expect(err.message).toContain('extra.rng');
  });

  it.each([
    ['rng-old', OLD_RNG, 'old.rng', /0\.9/],
    ['xsd', XSD, 'schema.xsd', /XML Schema/],
    ['tei-document', TEI_DOC, 'TSP17.xml', /TEI 문서/],
    ['odd', ODD, 'project.odd', /ODD/],
    ['rnc', RNC, 'schema.rnc', /Compact/],
    ['dtd', DTD, 'tei.dtd', /DTD/],
    ['schematron', SCHEMATRON, 'rules.sch', /규칙\.\.\./],
    ['other-xml', '<html/>', 'page.xml', /RELAX NG 스키마가 아닙니다/],
    ['not-xml', 'hello', 'readme.txt', /XML 파일이 아닙니다/],
  ])('%s → explained, not registered', async (code, source, fileName, pattern) => {
    const err = await loadError(source, fileName);
    expect(err.code).toBe(code);
    expect(err.message).toMatch(pattern);
    expect(err.message).toContain(fileName);
  });

  it('truncated download (not well-formed)', async () => {
    const err = await loadError(GOOD_RNG.slice(0, GOOD_RNG.length - 30), 'cut.rng');
    expect(err.code).toBe('not-well-formed');
  });

  it('grammar without any element definition', async () => {
    const err = await loadError(
      `<grammar xmlns="${RNG}"><start><text/></start></grammar>`,
      'empty.rng',
    );
    expect(err.code).toBe('no-elements');
  });
});

describe('extractEmbeddedSchematron', () => {
  const WITH_RULES = `<grammar xmlns="${RNG}" xmlns:sch="${SCH}">
  <sch:ns prefix="tei" uri="http://www.tei-c.org/ns/1.0"/>
  <start><ref name="book"/></start>
  <define name="book">
    <element name="book">
      <pattern xmlns="${SCH}" id="p1">
        <rule context="book">
          <assert test="title">A book needs a title</assert>
          <assert test="matches(@n, '^\\d+$') or $strict">needs XPath 2.0 / a variable</assert>
        </rule>
      </pattern>
      <sch:pattern>
        <sch:rule context="chapter[$limit]"><sch:assert test="p">unusable context</sch:assert></sch:rule>
        <sch:rule context="chapter"><sch:assert test="p">must not inherit the nodes above</sch:assert></sch:rule>
      </sch:pattern>
      <zeroOrMore><ref name="any"/></zeroOrMore>
    </element>
  </define>
  <define name="any"><element><anyName/><text/></element></define>
</grammar>`;

  it('returns null for a schema without embedded rules', () => {
    expect(extractEmbeddedSchematron(GOOD_RNG, 'poem')).toBeNull();
  });

  it('collects patterns and <ns>, and counts what it cannot evaluate', () => {
    const rules = extractEmbeddedSchematron(WITH_RULES, 'book')!;
    expect(rules.embedded).toBe(true);
    expect(rules.nsMap).toEqual({ tei: 'http://www.tei-c.org/ns/1.0' });
    // pattern 1: one usable assert, one using a variable.
    // pattern 2: the unusable CONTEXT ends the pattern (2 asserts skipped) —
    // its second rule must not start claiming <chapter> nodes on its own.
    // (v0.7.0: embedded rules are XPath 2.0, so matches() would run; the
    // undefined $strict still makes that assertion unusable.)
    expect(rules.testCount).toBe(1);
    expect(rules.skippedCount).toBe(3);
    expect(rules.skips.map((k) => k.count)).toEqual([1, 1, 1]);
    expect(rules.patterns[1].rules.every((r) => r.skip)).toBe(true);
  });

  it('runs the usable rules and stays silent about the rest', () => {
    const rules = extractEmbeddedSchematron(WITH_RULES, 'book')!;
    const errors = validateSchematron('<book><chapter/></book>', rules);
    expect(errors.map((e) => e.message)).toEqual(['[Schematron] A book needs a title']);
    expect(validateSchematron('<book><title>t</title></book>', rules)).toEqual([]);
  });

  it('is attached to the schema by the engine', async () => {
    const info = await new SchemaEngine().loadCustomRng(WITH_RULES, 'book', 'book.rng');
    expect(info.embeddedRules?.testCount).toBe(1);
  });
});

describe('document ↔ schema file matching', () => {
  const pi = (href: string) =>
    `<?xml-model href="${href}" type="application/xml" schematypens="${RNG}"?>\n<TEI xmlns="http://www.tei-c.org/ns/1.0"/>`;

  it('a document and the file it declares get the same id', () => {
    expect(detectSchemaIdFromContent(pi('../schema/TSP-17-schema.rng'))).toBe(
      'custom_TSP-17-schema',
    );
    expect(customSchemaIdForFileName('TSP-17-schema.rng')).toBe('custom_TSP-17-schema');
    expect(detectSchemaIdFromContent(pi('https://example.org/s/My%20Schema.rng?v=2'))).toBe(
      'custom_My Schema',
    );
    expect(schemaNameFromFileName('C:\\proj\\schema\\x.rng')).toBe('x');
  });

  it('built-in and official TEI schemas keep their built-in ids', () => {
    expect(
      detectSchemaIdFromContent(
        pi('https://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_all.rng'),
      ),
    ).toBe('tei_all');
    expect(detectSchemaIdFromContent(pi('tei_lite.rng'))).toBe('tei_lite');
    // Official subsets of TEI All are checked against TEI All (no false errors).
    expect(
      detectSchemaIdFromContent(
        pi('https://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_ms.rng'),
      ),
    ).toBe('tei_all');
  });

  it('finds the custom declaration among several', () => {
    const doc = `<?xml-model href="a.dtd"?>\n${pi('proj.rng')}`;
    expect(findCustomSchemaDeclaration(detectSchemaDeclarations(doc))?.href).toBe('proj.rng');
    expect(findCustomSchemaDeclaration(detectSchemaDeclarations(pi('tei_all.rng')))).toBeNull();
  });
});

describe('workspace schema lookup', () => {
  const file = (path: string): FileTreeNode => ({
    name: path.split('/').pop()!,
    path,
    type: 'file',
    handle: { kind: 'file', name: path } as unknown as FileSystemHandle,
  });
  const dir = (path: string, children: FileTreeNode[]): FileTreeNode => ({
    name: path.split('/').pop()!,
    path,
    type: 'directory',
    handle: { kind: 'directory', name: path } as unknown as FileSystemHandle,
    children,
  });
  const tree = [
    dir('schema', [file('schema/proj.rng'), file('schema/other.rng')]),
    dir('texts', [dir('texts/vol1', [file('texts/vol1/a.xml'), file('texts/vol1/other.rng')])]),
  ];

  it('resolves relative paths against the declaring document', () => {
    expect(resolveWorkspacePath('texts/vol1/a.xml', '../../schema/proj.rng')).toBe(
      'schema/proj.rng',
    );
    expect(resolveWorkspacePath('a.xml', './s/x%20y.rng')).toBe('s/x y.rng');
    expect(resolveWorkspacePath('a.xml', '../outside.rng')).toBeNull();
    expect(resolveWorkspacePath('a.xml', 'https://example.org/x.rng')).toBeNull();
  });

  it('prefers the exact relative path', () => {
    expect(findSchemaNode(tree, 'texts/vol1/a.xml', '../../schema/other.rng')?.path).toBe(
      'schema/other.rng',
    );
    expect(findSchemaNode(tree, 'texts/vol1/a.xml', 'other.rng')?.path).toBe(
      'texts/vol1/other.rng',
    );
  });

  it('falls back to a UNIQUE file name, and refuses to guess', () => {
    expect(findSchemaNode(tree, null, 'https://example.org/schemas/PROJ.rng')?.path).toBe(
      'schema/proj.rng',
    );
    expect(findSchemaNode(tree, null, 'other.rng')).toBeNull(); // two candidates
    expect(findSchemaNode(tree, 'texts/vol1/a.xml', 'missing.rng')).toBeNull();
    expect(findSchemaNode([], 'a.xml', 'proj.rng')).toBeNull();
  });
});

describe('stored schema list', () => {
  const rec = (id: string, savedAt: number): StoredSchema => ({
    id,
    name: id,
    fileName: `${id}.rng`,
    rngXml: '<grammar/>',
    savedAt,
  });

  it('replaces a re-uploaded schema and keeps the newest first', () => {
    const list = upsertStoredSchema([rec('a', 1), rec('b', 2)], rec('b', 3));
    expect(list.map((s) => [s.id, s.savedAt])).toEqual([
      ['b', 3],
      ['a', 1],
    ]);
  });

  it('is bounded', () => {
    let list: StoredSchema[] = [];
    for (let i = 0; i < MAX_STORED_SCHEMAS + 3; i++)
      list = upsertStoredSchema(list, rec(`s${i}`, i));
    expect(list).toHaveLength(MAX_STORED_SCHEMAS);
    expect(list[0].id).toBe(`s${MAX_STORED_SCHEMAS + 2}`);
  });
});
