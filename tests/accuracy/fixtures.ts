/**
 * Documents for the accuracy harness (tests/accuracy/accuracy.test.ts).
 *
 * Kept as TS strings because `*.xml` is gitignored in this repo.
 *
 * GROUND TRUTH: every document below was checked with a real RELAX NG
 * validator (`xmllint --relaxng`, libxml2) against the official TEI schemas in
 * src/schema/official/. Validity is recorded next to each document; if you edit
 * one, re-verify it (see tests/accuracy/README.md) before changing the record.
 */

/** The app's default new-document skeleton. Valid: tei_lite.rng, tei_all.rng. */
export const MINIMAL_DOC = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Untitled Document</title>
      </titleStmt>
      <publicationStmt>
        <p>Unpublished</p>
      </publicationStmt>
      <sourceDesc>
        <p>Born digital</p>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <div>
        <head>Section Title</head>
        <p>Start writing here...</p>
      </div>
    </body>
  </text>
</TEI>`;

/**
 * Everyday TEI Lite constructs: attributes on most elements, semi-open value
 * lists (@type on <q>), whitespace-separated pointer lists (@source), a verse
 * group inside a quotation, repeatable mixed content in <bibl>.
 * Valid: tei_lite.rng, tei_all.rng.
 */
export const RICH_LITE_DOC = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title type="main">Accuracy fixture</title>
        <author>Anonymous</author>
        <respStmt>
          <resp>encoding</resp>
          <name xml:id="ED">Editor</name>
        </respStmt>
      </titleStmt>
      <publicationStmt>
        <publisher>oXide</publisher>
        <date when="2026-01-01">1 January 2026</date>
        <availability status="free">
          <p>Test data.</p>
        </availability>
      </publicationStmt>
      <sourceDesc>
        <bibl><author>Someone</author>, <title level="m">A Book</title>, <biblScope unit="page">12</biblScope>.</bibl>
      </sourceDesc>
    </fileDesc>
    <revisionDesc>
      <change when="2026-01-02" who="#ED">created</change>
    </revisionDesc>
  </teiHeader>
  <text xml:lang="en">
    <body>
      <div type="chapter" n="1" xml:id="c1">
        <head>Heading with <hi rend="italic bold">emphasis</hi></head>
        <p>Prose with a <q type="reuse" source="#a #b">quoted <foreign xml:lang="sa">pramāṇa</foreign> phrase</q>,
          a <ref target="https://example.org/?a=1&amp;b=2">link</ref>, a <date when="1900">date</date>,
          a <name type="person">Name</name> and a <term>term</term>.<note place="foot">A note with <emph>emphasis</emph>.</note></p>
        <q>
          <lg type="stanza">
            <l n="1">first line <lb/>broken</l>
            <l n="2">second line</l>
          </lg>
        </q>
        <lg>
          <head>Verse</head>
          <l>a <choice><sic>mistak</sic><corr>mistake</corr></choice> here</l>
          <l>and <del>removed</del><add place="above">added</add> text <gap reason="illegible"/></l>
        </lg>
        <list type="ordered">
          <head>Items</head>
          <item n="1">one</item>
          <item n="2">two <pb n="2"/></item>
        </list>
        <table>
          <row role="label"><cell>h</cell></row>
          <row><cell>d</cell></row>
        </table>
        <div type="section">
          <p>Nested <seg type="x">segment</seg> and <abbr>abbr.</abbr></p>
        </div>
      </div>
    </body>
  </text>
</TEI>`;

/**
 * Constructs beyond TEI Lite: prosopography, taxonomy, critical apparatus,
 * referring strings. Valid: tei_all.rng only.
 */
export const RICH_ALL_DOC = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Accuracy fixture (TEI All)</title>
      </titleStmt>
      <editionStmt>
        <edition n="1.0">First</edition>
      </editionStmt>
      <publicationStmt>
        <p>Unpublished</p>
      </publicationStmt>
      <sourceDesc>
        <listBibl>
          <bibl xml:id="b1"><author ref="#p1">A. Author</author> <title>Title</title> <biblScope unit="vol">2</biblScope></bibl>
        </listBibl>
      </sourceDesc>
    </fileDesc>
    <encodingDesc>
      <classDecl>
        <taxonomy xml:id="tx">
          <category xml:id="cat1"><catDesc>One</catDesc></category>
        </taxonomy>
      </classDecl>
    </encodingDesc>
    <profileDesc>
      <particDesc>
        <listPerson>
          <person xml:id="p1">
            <persName>Person One</persName>
            <floruit notBefore="0600" notAfter="0660">7th c.</floruit>
            <affiliation>School</affiliation>
          </person>
          <listRelation>
            <relation name="teacher" active="#p1" passive="#p2"/>
          </listRelation>
        </listPerson>
        <listOrg>
          <org xml:id="o1"><orgName>Org</orgName></org>
        </listOrg>
      </particDesc>
    </profileDesc>
  </teiHeader>
  <text>
    <body>
      <div type="topic" ana="#cat1">
        <p>An <rs type="view" ana="critical" ref="#p1">opponent</rs> says
          <q type="quotation" source="#b1 #b1" ana="authoritative"><lg><l>verse in a quote</l></lg></q>.</p>
        <p><app><lem wit="#A">reading</lem><rdg wit="#B">variant</rdg></app> and <persName ref="#p1">name</persName>.</p>
        <lg>
          <l><seg type="pada">a</seg> <caesura/> <seg type="pada">b</seg></l>
        </lg>
      </div>
    </body>
  </text>
</TEI>`;

/**
 * One injected error per entry, applied to RICH_LITE_DOC. Each mutated
 * document is INVALID against both tei_lite.rng and tei_all.rng (xmllint).
 *
 * `detected` records whether oXide reports at least one diagnostic. It is a
 * RATCHET: a true → false flip is a regression and fails the test. Since the
 * grammar-based engine (v0.4.0) every entry is detected; a new entry may start
 * as `false` to document a gap.
 */
export interface Mutation {
  label: string;
  apply: (doc: string) => string;
  detected: boolean;
  /** Document the mutation applies to (default: RICH_LITE_DOC, both schemas). */
  base?: 'all';
}

export const MUTATIONS: Mutation[] = [
  {
    label: 'unknown element',
    apply: (d) => d.replace('</body>', '<foo>x</foo></body>'),
    detected: true,
  },
  {
    label: 'unknown attribute',
    apply: (d) => d.replace('<body>', '<body bogus="1">'),
    detected: true,
  },
  {
    label: 'element in a parent that does not allow it (<div> inside <title>)',
    apply: (d) =>
      d.replace('</title>\n        <author>', '<div><p>x</p></div></title>\n        <author>'),
    detected: true,
  },
  {
    label: 'closed enumeration violated (@status on <availability>)',
    apply: (d) => d.replace('status="free"', 'status="zzz"'),
    detected: true,
  },
  {
    label: 'closed enumeration violated (xml:space)',
    apply: (d) => d.replace('<body>', '<body xml:space="zzz">'),
    detected: true,
  },
  {
    label: 'child element inside an empty element (<lb><hi/></lb>)',
    apply: (d) => d.replace('<lb/>', '<lb><hi>x</hi></lb>'),
    detected: true,
  },
  {
    label: 'element in a parent that does not allow it (<p> directly inside <row>)',
    apply: (d) => d.replace('<row><cell>d</cell></row>', '<row><p>d</p></row>'),
    detected: true,
  },
  {
    label: 'required child missing (<titleStmt> without <title>)',
    apply: (d) => d.replace('<title type="main">Accuracy fixture</title>', ''),
    detected: true,
  },
  {
    label: 'wrong order (<text> before <teiHeader>)',
    apply: (d) => d.replace(/(<teiHeader>[\s\S]*?<\/teiHeader>)\s*(<text[\s\S]*<\/text>)/, '$2$1'),
    detected: true,
  },
  {
    label: 'character data where only elements are allowed (<body>stray</body>)',
    apply: (d) => d.replace('</body>', 'stray text</body>'),
    detected: true,
  },
  {
    label: 'element repeated beyond its maximum (second <teiHeader>)',
    apply: (d) =>
      d.replace(
        '</teiHeader>',
        '</teiHeader><teiHeader><fileDesc><titleStmt><title>x</title></titleStmt><publicationStmt><p>x</p></publicationStmt><sourceDesc><p>x</p></sourceDesc></fileDesc></teiHeader>',
      ),
    detected: true,
  },
  // ── Found only by the grammar engine (v0.4.0) ──
  {
    label: 'wrong order inside the header (<sourceDesc> before <publicationStmt>)',
    apply: (d) =>
      d.replace(
        /(<publicationStmt>[\s\S]*?<\/publicationStmt>)(\s*)(<sourceDesc>[\s\S]*?<\/sourceDesc>)/,
        '$3$2$1',
      ),
    detected: true,
  },
  {
    label: 'required element missing (<fileDesc> without <sourceDesc>)',
    apply: (d) => d.replace(/<sourceDesc>[\s\S]*?<\/sourceDesc>/, ''),
    detected: true,
  },
  {
    label: 'datatype violated (@when is not a date)',
    apply: (d) => d.replace('when="2026-01-01"', 'when="next tuesday"'),
    detected: true,
  },
  {
    label: 'duplicate xml:id',
    apply: (d) => d.replace('<body>', '<body xml:id="ED">'),
    detected: true,
  },
  {
    label: 'empty element that requires content (<body/>)',
    apply: (d) => d.replace(/<body>[\s\S]*<\/body>/, '<body/>'),
    detected: true,
  }, // ── Datatype checks added in v0.6.0 ──
  {
    label: 'a day that does not exist (@when="2026-02-30")',
    apply: (d) => d.replace('when="2026-01-01"', 'when="2026-02-30"'),
    detected: true,
  },
  {
    label: 'year zero (@when="0000")',
    apply: (d) => d.replace('<date when="1900">', '<date when="0000">'),
    detected: true,
  },
  {
    label: 'probability that is not a number (@cert="NaN")',
    apply: (d) => d.replace('<date when="1900">', '<date when="1900" cert="NaN">'),
    detected: true,
  },
];

/**
 * v0.6.0 non-TEI fixtures (tests/fixtures/rng-multi, rng-idref): mutations of
 * their valid.xml, each confirmed invalid with xmllint --relaxng.
 */
export const MULTI_FILE_MUTATIONS: Omit<Mutation, 'base'>[] = [
  {
    label: 'include override: required @n missing',
    apply: (d) => d.replace('<line n="3">', '<line>'),
    detected: true,
  },
  {
    label: 'nested include datatype: positiveInteger @n="0"',
    apply: (d) => d.replace('n="1"', 'n="0"'),
    detected: true,
  },
  {
    label: 'xml:base externalRef: <author> before <title>',
    apply: (d) =>
      d.replace(
        '<title>Test</title><author>Anon</author>',
        '<author>Anon</author><title>Test</title>',
      ),
    detected: true,
  },
  {
    label: 'externalRef inherits the namespace: <note> in no namespace',
    apply: (d) => d.replace('<note resp="ed">', '<note xmlns="" resp="ed">'),
    detected: true,
  },
];

export const ID_MUTATIONS: Omit<Mutation, 'base'>[] = [
  {
    label: 'duplicate value of an attribute typed ID',
    apply: (d) => d.replace('<person id="p2"', '<person id="p1"'),
    detected: true,
  },
  {
    label: 'ID-typed attribute repeating an xml:id',
    apply: (d) => d.replace('<person id="p2"', '<person id="pl1"'),
    detected: true,
  },
  {
    label: 'IDREF to no ID',
    apply: (d) => d.replace('<mention target="pl1">', '<mention target="pl9">'),
    detected: true,
  },
  {
    label: 'IDREFS with one dangling token',
    apply: (d) => d.replace('members="p1 p2  pl1"', 'members="p1 p3  pl1"'),
    detected: true,
  },
  {
    label: 'IDREF to a non-ID attribute value (@key)',
    apply: (d) => d.replace('<mention target="pl1">', '<mention target="paris">'),
    detected: true,
  },
];
