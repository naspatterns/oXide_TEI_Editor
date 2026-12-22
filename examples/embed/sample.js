// Synthetic sample data for the example viewer: a made-up letter book, its
// "decisions", and a small RELAX NG schema with embedded Schematron rules.

const HEAD = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-model href="https://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng" schematypens="http://relaxng.org/ns/structure/1.0"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>Letters from a lighthouse</title></titleStmt>
      <publicationStmt><p>Sample data of the oXide example</p></publicationStmt>
      <sourceDesc><p>Invented</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
`;
const TAIL = `    </body>
  </text>
</TEI>
`;
const letter = (n, who, line) => `      <div xml:id="letter-${n}" type="letter">
        <head>Letter ${n}</head>
        <p xml:id="p-${n}-1">${who}</p>
        <p xml:id="p-${n}-2">${line}</p>
      </div>
`;
const LETTERS = Array.from({ length: 12 }, (_, i) =>
  letter(
    i + 1,
    `Dear <name type="person">Keeper ${i + 1}</name>, the lamp was lit at dusk.`,
    `The wind turned to the ${['north', 'east', 'south', 'west'][i % 4]} before midnight.`,
  ),
);

/** The frozen base text. */
export const BASE = HEAD + LETTERS.join('') + TAIL;

/** What the "current decisions" change: line number (1-based) → new line. */
const lines = BASE.split('\n');
const lineOf = (needle) => lines.findIndex((l) => l.includes(needle)) + 1;
export const DECISIONS = [
  {
    line: lineOf('xml:id="p-2-1"'),
    text: '        <p xml:id="p-2-1">Dear <name type="person">Marta</name>, the lamp was lit at dusk.</p>',
    note: 'Name identified',
  },
  {
    line: lineOf('xml:id="p-7-2"'),
    text: '        <p xml:id="p-7-2">The wind turned to the <name type="place">South Cape</name> before midnight.</p>',
    note: 'Place name tagged',
  },
];
export const PENDING = [{ line: lineOf('xml:id="p-9-1"'), note: 'Who is Keeper 9?' }];

/** The base text with the decisions applied (same number of lines). */
export function withDecisions() {
  const out = [...lines];
  for (const d of DECISIONS) out[d.line - 1] = d.text;
  return out.join('\n');
}

/** Indexes (from 0) of the lines that differ. */
export function changedLines(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  return new Set(y.map((l, i) => (l === x[i] ? -1 : i)).filter((i) => i !== -1));
}

/** The project's own schema: stricter than TEI Lite, which the files declare. */
export const SCHEMA = `<grammar xmlns="http://relaxng.org/ns/structure/1.0" ns="http://www.tei-c.org/ns/1.0"
  xmlns:sch="http://purl.oclc.org/dsdl/schematron" xmlns:tei="http://www.tei-c.org/ns/1.0"
  datatypeLibrary="http://www.w3.org/2001/XMLSchema-datatypes">
  <sch:ns prefix="tei" uri="http://www.tei-c.org/ns/1.0"/>
  <start>
    <element name="TEI">
      <element name="teiHeader">
        <element name="fileDesc">
          <element name="titleStmt"><element name="title"><text/></element></element>
          <element name="publicationStmt"><element name="p"><text/></element></element>
          <element name="sourceDesc"><element name="p"><text/></element></element>
        </element>
      </element>
      <element name="text"><element name="body"><oneOrMore><ref name="div"/></oneOrMore></element></element>
    </element>
  </start>
  <define name="div">
    <element name="div">
      <sch:pattern>
        <sch:rule context="tei:div[@type = ('letter', 'note')]">
          <sch:assert test="matches(@xml:id, '^letter-[0-9]+$')">A letter needs an xml:id like "letter-1".</sch:assert>
        </sch:rule>
      </sch:pattern>
      <ref name="id"/>
      <attribute name="type"><choice><value>letter</value><value>note</value></choice></attribute>
      <element name="head"><text/></element>
      <oneOrMore><element name="p"><ref name="id"/><mixed><zeroOrMore><ref name="name"/></zeroOrMore></mixed></element></oneOrMore>
    </element>
  </define>
  <define name="name">
    <element name="name">
      <attribute name="type"><choice><value>person</value><value>place</value></choice></attribute>
      <text/>
    </element>
  </define>
  <define name="id"><attribute name="xml:id"><data type="ID"/></attribute></define>
</grammar>
`;
