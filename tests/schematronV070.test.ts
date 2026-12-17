/**
 * Schematron v0.7.0 (plan R4): the pieces under the fixture set — static
 * XPath analysis, the unprefixed-name rewrite, source anchors, the lazy
 * XPath 2.0 engine and its failure path, and the counts every UI place shows.
 *
 * jsdom cannot evaluate namespace-aware XPath (local-name(),
 * namespace-uri()), so documents here have no namespace; the TEI-namespaced
 * paths run in Chromium (e2e/schematron.spec.ts).
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  contextHeadNames,
  contextToXPath,
  parseSchematron,
  prepareSchematron,
  summarizeSchematron,
  validateSchematron,
  isSchematronReady,
} from '../src/schema/schematron';
import {
  analyzeXPath,
  rewriteCurrent,
  substituteVariables,
  xpath1Literal,
} from '../src/schema/xpathAnalysis';
import { rewriteUnprefixedNamesToLocalName } from '../src/schema/xpathLocalName';
import { createNodeLocator } from '../src/schema/xmlTokenizer';
import {
  __setXPath2ImporterForTests,
  getXPath2EngineSnapshot,
  loadXPath2Engine,
  type FontoXPath,
} from '../src/schema/xpath2Engine';

const ISO = 'http://purl.oclc.org/dsdl/schematron';
const sch = (body: string, attrs = '') => `<schema xmlns="${ISO}"${attrs}>${body}</schema>`;
const problems = (errors: { notice?: string }[]) => errors.filter((e) => !e.notice);

afterEach(() => {
  __setXPath2ImporterForTests(null);
});

describe('analyzeXPath — where XPath 1.0 and 2.0 agree', () => {
  it.each([
    ['count(chapter) = 1', true],
    ["@type = 'x'", true],
    ["not(@a) and @b = 'x'", true],
    ['a/b[1]', true],
    ['name(..)', true],
    ['string-length(@n) > 0', true],
    // nodes vs number: 1.0 converts to number, 2.0 compares untypedAtomic as double
    // — same result for '1' but not for ' 1x'; we do not guess.
    ['@n = 1', false],
    ['@a < @b', false], // 1.0: numbers; 2.0: strings
    ['sum(x)', false],
    ['$v', false],
  ])('%s → sameIn2 %s', (expr, same) => {
    const a = analyzeXPath(expr);
    expect(a.xpath1).toBe(true);
    expect(a.sameIn2).toBe(same);
  });

  it.each([
    ["tokenize(@a, ' ')", 'tokenize()'],
    ["@type eq 'x'", "'eq'"],
    ['for $x in a return $x', "'for'"],
    ['current()/@n', 'current()'],
  ])('%s is not XPath 1.0 and says why', (expr, why) => {
    const a = analyzeXPath(expr);
    expect(a.xpath1).toBe(false);
    expect(a.notXPath1Reason).toContain(why);
  });

  it('collects variables, prefixes and current()', () => {
    const a = analyzeXPath('tei:p[@n = $n][current()]');
    expect(a.variables).toEqual(['n']);
    expect(a.prefixes).toEqual(['tei']);
    expect(a.usesCurrent).toBe(true);
  });

  it('writes XPath 1.0 literals for let values, or refuses', () => {
    expect(xpath1Literal('it\'s "x"')).toBe(`concat('it', "'", 's "x"')`);
    expect(xpath1Literal(-2)).toBe('(-2)');
    expect(xpath1Literal(Number.NaN)).toBe('(0 div 0)');
    expect(xpath1Literal(true)).toBe('true()');
    expect(substituteVariables("$a = '$a' and $ab", new Map([['a', '1']]))).toBe(
      "1 = '$a' and $ab",
    );
    expect(rewriteCurrent('//p[@n = current()/@n]', 'c')).toBe('//p[@n = $c/@n]');
  });
});

describe('rewriteUnprefixedNamesToLocalName', () => {
  it('rewrites non-ASCII names (v0.6.3 left them unprefixed → no match)', () => {
    expect(rewriteUnprefixedNamesToLocalName('장[@제목]')).toBe("*[local-name()='장'][@제목]");
  });

  it('keeps XPath 2.0 keywords, variables and binding words', () => {
    expect(
      rewriteUnprefixedNamesToLocalName("every $p in tokenize(p, ' ') satisfies $p eq 'x'"),
    ).toBe("every $p in tokenize(*[local-name()='p'], ' ') satisfies $p eq 'x'");
    expect(rewriteUnprefixedNamesToLocalName('if (a) then b else c')).toBe(
      "if (*[local-name()='a']) then *[local-name()='b'] else *[local-name()='c']",
    );
    expect(rewriteUnprefixedNamesToLocalName('@n castable as xs:integer')).toBe(
      '@n castable as xs:integer',
    );
  });

  it('leaves attribute:: and namespace:: names, Q{} names and comments alone', () => {
    expect(rewriteUnprefixedNamesToLocalName('attribute::type')).toBe('attribute::type');
    expect(rewriteUnprefixedNamesToLocalName('Q{urn:x}a/b')).toBe("Q{urn:x}a/*[local-name()='b']");
    expect(rewriteUnprefixedNamesToLocalName('a (: b :)')).toBe("*[local-name()='a'] (: b :)");
  });

  it('pins the namespace when one is given', () => {
    expect(rewriteUnprefixedNamesToLocalName('div/head', 'urn:t')).toBe(
      "*[local-name()='div' and namespace-uri()='urn:t']/*[local-name()='head' and namespace-uri()='urn:t']",
    );
  });
});

describe('contextToXPath', () => {
  it.each([
    ['head | trailer', '//head | //trailer'],
    ['(front|back)/note', '(//front | //back)/note'],
    ['/book', '/book'],
    ['chapter/@n', '//chapter/@n'],
    ["id('x')", "id('x')"],
  ])('%s → %s', (context, xpath) => {
    expect(contextToXPath(context)).toBe(xpath);
  });
});

describe('contextHeadNames (skip contexts that cannot match)', () => {
  it.each([
    ['tei:p', ['tei:p']],
    ["tei:desc[@type eq 'x']", ['tei:desc']],
    [
      '(tei:constraintSpec|tei:constraintDecl)[@scheme]',
      ['tei:constraintSpec', 'tei:constraintDecl'],
    ],
    ['tei:rt/@to | 장', ['tei:rt', '장']],
    ['tei:p//tei:hi', ['tei:p']],
  ])('%s → %j', (context, names) => {
    expect(contextHeadNames(context)).toEqual(names);
  });

  it.each([
    '/*[count(//x) gt 1]',
    'tei:*[@when]',
    'text()',
    '@n',
    'tei:p | text()',
    'ancestor::x',
    'tei:p except tei:q',
    'id("a")',
  ])('%s → no shortcut', (context) => {
    expect(contextHeadNames(context)).toBeNull();
  });

  it('skips only when no starting element occurs', () => {
    const rules = parseSchematron(
      sch(
        `<pattern><rule context="(a|b)[@x]"><assert test="false()">hit</assert></rule></pattern>`,
      ),
      'heads',
    );
    expect(validateSchematron('<r><c x="1"/></r>', rules)).toEqual([]);
    expect(validateSchematron('<r><c/><b x="1"/></r>', rules)).toHaveLength(1);
  });
});

describe('createNodeLocator', () => {
  const xml = `<book>
  <tei:chapter xmlns:tei="urn:t"
      n="1"
      title="x">text</tei:chapter>
</book>`;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const locate = createNodeLocator(xml, doc);
  const chapter = doc.documentElement.firstElementChild!;

  it('anchors an element on its tag name, prefix included', () => {
    expect(locate(chapter)).toEqual({ line: 2, column: 4, endLine: 2, endColumn: 15 });
  });

  it('anchors an attribute on its name, on its own line', () => {
    expect(locate(chapter.getAttributeNode('title')!)).toEqual({
      line: 4,
      column: 7,
      endLine: 4,
      endColumn: 12,
    });
  });

  it('anchors a text node on its parent element and the document on the root', () => {
    expect(locate(chapter.firstChild!)).toEqual(locate(chapter));
    expect(locate(doc)).toEqual({ line: 1, column: 2, endLine: 1, endColumn: 6 });
  });
});

describe('lets, roles and first-matching rules', () => {
  it('evaluates schema, pattern and rule lets in their own contexts', () => {
    const rules = parseSchematron(
      sch(`<let name="max" value="2"/>
      <pattern><let name="kind" value="'chapter'"/>
        <rule context="book"><let name="n" value="count(chapter)"/>
          <assert test="$n &lt;= $max">At most <value-of select="$max"/> <value-of select="$kind"/>s.</assert>
        </rule></pattern>`),
      'lets',
    );
    expect(rules.skippedCount).toBe(0);
    expect(validateSchematron('<book><chapter/><chapter/></book>', rules)).toEqual([]);
    const errors = validateSchematron('<book><chapter/><chapter/><chapter/></book>', rules);
    expect(errors.map((e) => e.message)).toEqual(['[Schematron] At most 2 chapters.']);
  });

  it('an unbound variable is listed as skipped, never evaluated as ""', () => {
    const rules = parseSchematron(
      sch('<pattern><rule context="a"><assert test="@x = $nope">x</assert></rule></pattern>'),
      'unbound',
    );
    expect(rules.skips).toEqual([
      { where: "pattern 1 › rule 'a'", reason: 'variable $nope is not defined', count: 1 },
    ]);
    expect(validateSchematron('<a/>', rules)).toEqual([]);
  });

  it('a rule without assertions still claims its nodes', () => {
    const rules = parseSchematron(
      sch(
        `<pattern><rule context="p[@rend]"/><rule context="p"><assert test="false()">p</assert></rule></pattern>`,
      ),
      'exempt',
    );
    expect(validateSchematron('<d><p rend="x"/></d>', rules)).toEqual([]);
    expect(validateSchematron('<d><p/></d>', rules)).toHaveLength(1);
  });

  it('role comes from the assertion, else the rule, else the pattern', () => {
    const rules = parseSchematron(
      sch(`<pattern role="info"><rule context="a" role="warning">
        <assert test="false()">rule role</assert>
        <assert test="false()" role="fatal">own role</assert>
      </rule></pattern>
      <pattern role="info"><rule context="a"><assert test="false()">pattern role</assert></rule></pattern>`),
      'roles',
    );
    const sev = Object.fromEntries(
      validateSchematron('<a/>', rules).map((e) => [e.message, e.severity]),
    );
    expect(sev).toEqual({
      '[Schematron] rule role': 'warning',
      '[Schematron] own role': 'error',
      '[Schematron] pattern role': 'warning',
    });
  });

  it('a context that cannot compile blocks the rules after it in its pattern', () => {
    const rules = parseSchematron(
      sch(`<pattern><rule context="a[matches(., 'x')]"><assert test="false()">first</assert></rule>
        <rule context="a"><assert test="false()">second</assert></rule></pattern>`),
      'blocked',
    );
    expect(rules.skippedCount).toBe(2);
    expect(rules.skips[1].reason).toContain('comes after rule');
    expect(validateSchematron('<a/>', rules)).toEqual([]);
  });
});

describe('XPath 2.0 rule sets (fontoxpath)', () => {
  const XSLT2 = ' queryBinding="xslt2"';

  it('loads the engine only for rule sets that need it', async () => {
    const plain = parseSchematron(
      sch('<pattern><rule context="a"><assert test="@b">b</assert></rule></pattern>', XSLT2),
      'p',
    );
    expect(plain.needsXPath2).toBe(false);
    expect(isSchematronReady(plain)).toBe(true);
    const two = parseSchematron(
      sch(`<pattern><rule context="a"><assert test="@b eq 'x'">b</assert></rule></pattern>`, XSLT2),
      't',
    );
    expect(two.needsXPath2).toBe(true);
  });

  it('never runs a 1.0-compilable test natively when 2.0 means something else', async () => {
    const rules = parseSchematron(
      sch(
        '<pattern><rule context="r"><assert test="@from &lt; @to">order</assert></rule></pattern>',
        XSLT2,
      ),
      'cmp',
    );
    expect(rules.patterns[0].rules[0].tests[0].expr?.engine).toBe('xpath2');
    await prepareSchematron(rules);
    // '10' < '9' as strings (2.0) — the 1.0 numeric answer would be the opposite.
    expect(problems(validateSchematron('<x><r from="10" to="9"/></x>', rules))).toEqual([]);
    expect(problems(validateSchematron('<x><r from="9" to="10"/></x>', rules))).toHaveLength(1);
  });

  it('a static error in the engine becomes a listed skip with its reason', async () => {
    const rules = parseSchematron(
      sch(
        '<pattern><rule context="a"><assert test="no-such-function(.)">x</assert></rule></pattern>',
        XSLT2,
      ),
      'static',
    );
    await prepareSchematron(rules);
    const summary = summarizeSchematron(rules);
    expect(summary.active).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(summary.skips[0].reason).toMatch(/no-such-function/);
    expect(validateSchematron('<a/>', rules)).toEqual([]);
  });

  it('a dynamic error skips that check on that node — a notice, never a problem', async () => {
    const rules = parseSchematron(
      sch(
        '<pattern><rule context="a"><assert test="xs:integer(@n) gt 0">positive</assert></rule></pattern>',
        XSLT2,
      ),
      'dyn',
    );
    await prepareSchematron(rules);
    const errors = validateSchematron('<d><a n="x"/><a n="-1"/></d>', rules);
    expect(problems(errors).map((e) => e.message)).toEqual(['[Schematron] positive']);
    const notices = errors.filter((e) => e.notice === 'skipped');
    expect(notices).toHaveLength(1);
    expect(notices[0].checks).toBe(1);
    expect(notices[0].message).toContain('FORG0001');
  });

  it('when the engine chunk cannot load, its rules are skipped with the reason; retry recovers', async () => {
    let fail = true;
    const real = await import('fontoxpath');
    __setXPath2ImporterForTests(() =>
      fail
        ? Promise.reject(new Error('Failed to fetch dynamically imported module'))
        : Promise.resolve(real as FontoXPath),
    );
    const rules = parseSchematron(
      sch(
        `<pattern><rule context="a"><assert test="@b eq 'x'">two</assert><assert test="@c">one</assert></rule></pattern>`,
        XSLT2,
      ),
      'offline',
    );
    await prepareSchematron(rules);
    expect(getXPath2EngineSnapshot().status).toBe('failed');
    const down = summarizeSchematron(rules);
    expect(down).toMatchObject({ active: 1, skipped: 1, engineStatus: 'failed' });
    expect(down.skips[0].reason).toContain('could not be loaded');
    // Only the native check runs; nothing is reported for the skipped one.
    expect(validateSchematron('<a b="y"/>', rules).map((e) => e.message)).toEqual([
      '[Schematron] one',
    ]);
    // No automatic retry on every lint pass…
    expect(await loadXPath2Engine()).toBeNull();
    // …but an explicit retry works.
    fail = false;
    expect(await loadXPath2Engine({ retry: true })).not.toBeNull();
    await prepareSchematron(rules);
    expect(summarizeSchematron(rules)).toMatchObject({
      active: 2,
      skipped: 0,
      engineStatus: 'ready',
    });
    expect(
      validateSchematron('<a b="y"/>', rules)
        .map((e) => e.message)
        .sort(),
    ).toEqual(['[Schematron] one', '[Schematron] two']);
  });

  it('current() refers to the rule context node', async () => {
    const rules = parseSchematron(
      sch(
        `<pattern><rule context="a"><report test="count(//a[@n = current()/@n]) gt 1">dup</report></rule></pattern>`,
        XSLT2,
      ),
      'current',
    );
    await prepareSchematron(rules);
    const errors = validateSchematron('<d><a n="1"/><a n="2"/><a n="1"/></d>', rules);
    expect(errors.map((e) => e.line)).toHaveLength(2);
  });
});

describe('counts', () => {
  it('active + skipped covers every assertion, and skips add up', async () => {
    const rules = parseSchematron(
      sch(`<pattern><rule context="a"><assert test="@x">1</assert><assert test="$u">2</assert></rule></pattern>
        <pattern abstract="true" id="ab"><rule context="$e"><assert test="@y">3</assert></rule></pattern>
        <pattern is-a="ab"><param name="e" value="b"/></pattern>`),
      'counts',
    );
    await prepareSchematron(rules);
    const s = summarizeSchematron(rules);
    expect(s.active + s.skipped).toBe(3);
    expect(s.skipped).toBe(s.skips.reduce((n, k) => n + k.count, 0));
    expect(rules.testCount).toBe(s.active);
  });
});
