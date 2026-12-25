/**
 * Validator messages in the UI language (v0.10.1, item 1).
 *
 * The validator keeps writing English (the CLI, SARIF, the embedding
 * protocol and diagnostic grouping depend on it); the UI formats each
 * message in the UI language. These tests check that
 * - every message the validator produces on the test corpus is recognised
 *   (otherwise a Korean UI would show it in English without anyone noticing);
 * - recognised messages come back unchanged in English (a rule applies only
 *   when its English formatting reproduces the message exactly);
 * - Korean output carries every parameter (names, values, counts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { diagnosticText } from '../src/i18n/diagnosticDisplay';
import { isKnownDiagnostic, localizeDiagnostic } from '../src/i18n/diagnosticText';
import { parseRng } from '../src/schema/rngParser';
import { RngGrammar } from '../src/schema/relaxng';
import { validateXml } from '../src/schema/xmlValidator';
import { unresolvedEntitiesMessage } from '../src/schema/xmlEntities';
import type { SchemaInfo } from '../src/types/schema';
import { ENGINE_CASES, ENTITY_SCHEMA, ID_SCHEMA } from './fixtures/engineFixCases';
import {
  ID_MUTATIONS,
  MINIMAL_DOC,
  MUTATIONS,
  RICH_ALL_DOC,
  RICH_LITE_DOC,
} from './accuracy/fixtures';

const HANGUL = /[가-힣]/;
const OFFICIAL = path.resolve(__dirname, '../src/schema/official');

function schemaOf(name: string, source: string, grammar: boolean): SchemaInfo {
  const elements = parseRng(source);
  return {
    id: name,
    name,
    elements,
    elementMap: new Map(elements.map((e) => [e.name, e])),
    hasSalveGrammar: false,
    ...(grammar ? { grammar: new RngGrammar(source) } : {}),
  };
}

const wellFormed = (xml: string) =>
  new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror')
    .length === 0;

/** Every diagnostic message the validator produces on the corpus. */
function corpusMessages(): { message: string; wellFormed: boolean }[] {
  const out: { message: string; wellFormed: boolean }[] = [];
  const run = (xml: string, schema: SchemaInfo | null) => {
    const wf = wellFormed(xml);
    for (const references of [false, true])
      for (const e of validateXml(xml, schema, { references }))
        out.push({ message: e.message, wellFormed: wf });
  };
  const lite = fs.readFileSync(path.join(OFFICIAL, 'tei_lite.rng'), 'utf8');
  const all = fs.readFileSync(path.join(OFFICIAL, 'tei_all.rng'), 'utf8');
  for (const grammar of [true, false]) {
    const schemas = [schemaOf('lite', lite, grammar), schemaOf('all', all, grammar)];
    for (const m of MUTATIONS) {
      const base = m.base === 'all' ? RICH_ALL_DOC : RICH_LITE_DOC;
      for (const s of m.base === 'all' ? [schemas[1]] : schemas) run(m.apply(base), s);
    }
    for (const doc of [MINIMAL_DOC, RICH_LITE_DOC, RICH_ALL_DOC]) run(doc, schemas[1]);
  }
  for (const c of ENGINE_CASES) {
    try {
      run(c.xml, schemaOf(c.name, c.rng, true));
    } catch {
      // a schema the parser cannot read: not a diagnostic source
    }
  }
  const idSchema = schemaOf('ids', ID_SCHEMA, true);
  for (const m of ID_MUTATIONS) run(m.apply('<doc/>'), idSchema);
  run('<doc>&e;</doc>', schemaOf('ent', ENTITY_SCHEMA, true));
  run('<!DOCTYPE doc [<!ENTITY e "<x/>">]><doc>&e;</doc>', schemaOf('ent', ENTITY_SCHEMA, true));
  run('<!DOCTYPE doc [<!ENTITY e "<x/>">]><doc>&e;</doc>', schemaOf('ent', ENTITY_SCHEMA, false));
  // Many problems: the truncation marker
  run(`<doc>${'<bogus/>'.repeat(1100)}</doc>`, schemaOf('ids', ID_SCHEMA, true));
  // Not well-formed: the validator's own tag checks
  run('<TEI><text><body><p>x</body></text></TEI>', null);
  run('<TEI><text><body></p></body></text></TEI>', null);
  run('<TEI>< p/></TEI>', null);
  return out;
}

describe('validator messages in the UI language', () => {
  const messages = corpusMessages();

  it('the corpus produces a wide range of messages', () => {
    expect(new Set(messages.map((m) => m.message)).size).toBeGreaterThan(60);
  });

  it('every message of a well-formed document is recognised', () => {
    const unknown = [
      ...new Set(
        messages.filter((m) => m.wellFormed && !isKnownDiagnostic(m.message)).map((m) => m.message),
      ),
    ];
    expect(unknown).toEqual([]);
  });

  it('only the XML parser’s own messages stay unrecognised', () => {
    // The parser's text comes from the browser (libxml2 in Chrome, jsdom
    // here) and is shown as it is. Our own tag checks are recognised.
    const unknown = messages.filter((m) => !isKnownDiagnostic(m.message));
    for (const m of unknown) expect(m.wellFormed, m.message).toBe(false);
    expect(messages.some((m) => /^Unclosed tag <p>$|^Orphan closing tag/.test(m.message))).toBe(
      true,
    );
  });

  it('English stays byte-identical', () => {
    for (const { message } of messages) expect(localizeDiagnostic('en', message)).toBe(message);
  });

  it('Korean: every recognised message is translated and keeps its names, values and counts', () => {
    for (const { message } of messages) {
      if (!isKnownDiagnostic(message)) continue;
      const ko = localizeDiagnostic('ko', message);
      expect(HANGUL.test(ko), message).toBe(true);
      for (const name of message.match(/<\/?[^<>\s]+>|"[^"]*"|\d+/g) ?? [])
        expect(ko, `${message} → ${ko}`).toContain(name);
    }
  });

  it('the library’s diagnosticText gives the editor’s wording (v0.12.0)', () => {
    for (const { message } of messages) {
      expect(diagnosticText({ message }, 'en')).toBe(message);
      expect(diagnosticText({ message }, 'ko')).toBe(localizeDiagnostic('ko', message));
    }
    expect(diagnosticText({ message: 'Unknown element <foo>' }, 'ko')).toBe(
      '알 수 없는 요소 <foo>',
    );
  });

  it('typical messages', () => {
    const ko = (m: string) => localizeDiagnostic('ko', m);
    expect(ko('Unknown element <foo>')).toBe('알 수 없는 요소 <foo>');
    expect(ko('<p> is not allowed here in <title>; expected <hi>, any element, … (3 more)')).toBe(
      '<p>은(는) <title> 안의 이 위치에 올 수 없습니다; 올 수 있는 것: <hi>, 임의의 요소, … (외 3개)',
    );
    expect(ko('Invalid value "x" for attribute "when" on <date>. Allowed: a, b, …')).toBe(
      '<date>의 "when" 속성 값 "x"이(가) 유효하지 않습니다. 허용 값: a, b, …',
    );
    expect(ko('<div> is missing required attributes: type, n')).toBe(
      '<div>에 필수 속성이 없습니다: type, n',
    );
    // Heuristic (basic) checks
    expect(ko('<item> must appear at least 2 time(s) in <list>')).toBe(
      '<list> 안에 <item>이(가) 2번 이상 있어야 합니다',
    );
    expect(ko('<a> cannot be used together with <b> inside <c> (choice violation)')).toContain(
      '(선택 위반)',
    );
    expect(ko('Invalid value "zz" for @type. Allowed: a, b, c, d, e...')).toContain('허용 값');
    expect(ko('<lg/> is self-closing but requires children: l...')).toContain('<lg/>');
    expect(ko(unresolvedEntitiesMessage(['a']))).toContain('&a;');
    // the outline's tolerant parser
    expect(ko('Expected </p>, found </div>')).toBe('</p>이(가) 와야 하는데 </div>이(가) 있습니다');
    expect(
      ko(
        unresolvedEntitiesMessage(
          ['a', 'b'],
          'are not expanded by the basic checks of this schema',
        ),
      ),
    ).toContain('&a;, &b;');
    expect(ko('Schema "TSP.rng" is not loaded — only well-formedness was checked')).toBe(
      '스키마 "TSP.rng"을(를) 불러오지 않았습니다 — 정형성만 검사했습니다',
    );
  });

  it('unknown text (Schematron rule messages, parser errors) is shown unchanged', () => {
    for (const m of [
      '[Schematron] Every <div> needs a @type',
      'StartTag: invalid element name',
      '',
    ])
      expect(localizeDiagnostic('ko', m)).toBe(m);
  });

  it('a message that only looks like a known one is left alone', () => {
    // A known shape whose English re-rendering is the same: translated.
    expect(localizeDiagnostic('ko', '<a> is missing required attribute: x, y')).toBe(
      '<a>에 필수 속성이 없습니다: x, y',
    );
    // The rule recognises the shape but its English would differ ("02" is
    // written back as "2"): not applied, shown as it came.
    const odd = '<div> is incomplete: missing head, … (02 more)';
    expect(localizeDiagnostic('ko', odd)).toBe(odd);
    expect(isKnownDiagnostic('Unknown element <a> ')).toBe(false);
    expect(localizeDiagnostic('ko', 'Unknown element <a> ')).toBe('Unknown element <a> ');
  });
});
