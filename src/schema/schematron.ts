/**
 * Lightweight Schematron engine (P2 — the audit's "team house rules" layer).
 *
 * Interprets ISO Schematron (.sch) directly with the browser-native
 * DOMParser + document.evaluate (XPath 1.0) — no XSLT skeleton pipeline, no
 * added dependencies, and nothing the production CSP (`script-src 'self'`)
 * objects to.
 *
 * Supported subset (covers typical TEI project rules):
 *   <ns prefix uri>, <pattern>, <rule context>, <assert test>, <report test>,
 *   @role severity mapping, <name/> substitution inside messages,
 *   first-matching-rule-wins per pattern (ISO semantics).
 * Not supported (documented): phases, abstract patterns/rules, <let>,
 *   <value-of>, key(), document().
 *
 * Rules EMBEDDED in a RELAX NG schema are read by extractEmbeddedSchematron;
 * the ones this XPath 1.0 engine cannot run are skipped and counted.
 *
 * Namespace handling: expressions are evaluated with a resolver built from
 * the schema's own <ns> declarations (plus tei/xml conveniences). If the
 * .sch declares NO namespaces, unprefixed name steps are rewritten via
 * convertToLocalNameXPath-style local-name() comparisons so that quick,
 * prefix-less rules still match default-namespaced TEI documents.
 *
 * NOTE (testing): jsdom's XPath engine cannot evaluate prefixed name tests
 * or local-name() predicates, so full evaluation against TEI-namespaced
 * documents is verified in a real browser; unit tests exercise parsing,
 * line attribution, and evaluation over no-namespace documents.
 */

import type { ValidationError } from '../types/schema';
import { createElementLineResolver } from './xmlTokenizer';
import { rewriteUnprefixedNamesToLocalName, splitTopLevelUnion } from './xpathLocalName';

/** One assert/report inside a rule. */
export interface SchematronTest {
  /** XPath test expression, evaluated with the rule's matched node as context. */
  test: string;
  /** Human message (with <name/> placeholders resolved at fire time). */
  message: string;
  /** 'assert' fires when the test is FALSE; 'report' fires when TRUE. */
  kind: 'assert' | 'report';
  severity: 'error' | 'warning';
}

export interface SchematronRule {
  context: string;
  tests: SchematronTest[];
}

export interface SchematronPattern {
  /** Rules in document order — the FIRST rule whose context matches a node wins. */
  rules: SchematronRule[];
}

export interface SchematronSchema {
  /** Display name (usually the uploaded file name). */
  name: string;
  /** <title> of the schema, if any. */
  title: string | null;
  /** prefix → namespace URI from <ns> declarations. */
  nsMap: Record<string, string>;
  patterns: SchematronPattern[];
  /** Total assert+report count (for UI display). */
  testCount: number;
  /**
   * Asserts/reports left out because this engine cannot evaluate them
   * (XPath 2.0 functions, <let> variables, abstract patterns). Only counted
   * for rules embedded in a RELAX NG schema.
   */
  skippedCount?: number;
  /**
   * True for rules extracted from a RELAX NG schema (ODD-generated schemas
   * embed them). They were written for an XPath 2.0 processor by the schema
   * author, not picked by the user, so anything this engine cannot evaluate
   * is skipped silently instead of producing a per-document warning.
   */
  embedded?: boolean;
}

const SCH_NAMESPACES = new Set([
  'http://purl.oclc.org/dsdl/schematron', // ISO
  'http://www.ascc.net/xml/schematron', // legacy 1.x
]);

/** True for a Schematron element of the given local name (namespace-tolerant). */
function isSch(el: Element, local: string): boolean {
  if (el.localName !== local) return false;
  return el.namespaceURI === null || SCH_NAMESPACES.has(el.namespaceURI);
}

function childrenOf(el: Element, local: string): Element[] {
  return Array.from(el.children).filter((c) => isSch(c, local));
}

function mapRoleToSeverity(role: string | null, kind: 'assert' | 'report'): 'error' | 'warning' {
  switch ((role ?? '').toLowerCase()) {
    case 'fatal':
    case 'error':
      return 'error';
    case 'warning':
    case 'warn':
    case 'nonfatal':
    case 'info':
    case 'information':
      return 'warning';
    default:
      // Convention: violated asserts are errors, fired reports are advisory.
      return kind === 'assert' ? 'error' : 'warning';
  }
}

/**
 * Parse a Schematron document into an executable schema.
 * Throws with a readable message when the input is not usable.
 */
export function parseSchematron(schXml: string, name: string): SchematronSchema {
  const doc = new DOMParser().parseFromString(schXml, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Not well-formed XML');
  }

  const root = doc.documentElement;
  if (!isSch(root, 'schema')) {
    throw new Error(`Root element is <${root.localName}>, expected Schematron <schema>`);
  }

  const nsMap: Record<string, string> = {};
  for (const ns of childrenOf(root, 'ns')) {
    const prefix = ns.getAttribute('prefix');
    const uri = ns.getAttribute('uri');
    if (prefix && uri) nsMap[prefix] = uri;
  }

  const titleEl = childrenOf(root, 'title')[0];
  const title = titleEl?.textContent?.trim() || null;

  const patterns: SchematronPattern[] = [];
  let testCount = 0;

  for (const patternEl of childrenOf(root, 'pattern')) {
    if (patternEl.getAttribute('abstract') === 'true') continue; // unsupported
    const parsed = parseRules(childrenOf(patternEl, 'rule'), null);
    testCount += parsed.testCount;
    if (parsed.rules.length > 0) patterns.push({ rules: parsed.rules });
  }

  if (testCount === 0) {
    throw new Error('No <rule>/<assert> found — is this a Schematron file?');
  }

  return { name, title, nsMap, patterns, testCount };
}

/**
 * Parse the <rule>s of one pattern.
 *
 * `canEvaluate === null` is the strict mode used for a user-supplied .sch:
 * every assert is kept and an expression the engine cannot run surfaces as a
 * "could not be evaluated" warning at validation time.
 *
 * With a predicate (embedded rules) unusable asserts are dropped and counted.
 * A rule whose tests were all dropped is KEPT, empty: ISO Schematron lets
 * only the first matching rule of a pattern check a node, so removing the
 * rule would hand its nodes to a later rule that was never meant for them
 * (a false positive). For the same reason a rule whose CONTEXT is unusable
 * ends the pattern — nothing after it can be evaluated faithfully.
 */
function parseRules(
  ruleEls: Element[],
  canEvaluate: ((expr: string) => boolean) | null,
): { rules: SchematronRule[]; testCount: number; skippedCount: number } {
  const rules: SchematronRule[] = [];
  let testCount = 0;
  let skippedCount = 0;

  const rawTests = (ruleEl: Element): Element[] =>
    Array.from(ruleEl.children).filter((el) => (isSch(el, 'assert') || isSch(el, 'report')) && el.getAttribute('test'));

  for (let r = 0; r < ruleEls.length; r++) {
    const ruleEl = ruleEls[r];
    if (ruleEl.getAttribute('abstract') === 'true') continue; // unsupported
    const context = ruleEl.getAttribute('context');
    if (!context) continue;

    if (canEvaluate && !canEvaluate(contextToXPath(context))) {
      for (let k = r; k < ruleEls.length; k++) skippedCount += rawTests(ruleEls[k]).length;
      break;
    }

    const tests: SchematronTest[] = [];
    for (const el of rawTests(ruleEl)) {
      const kind = isSch(el, 'assert') ? 'assert' : 'report';
      const test = el.getAttribute('test') as string;
      if (canEvaluate && !canEvaluate(test)) {
        skippedCount++;
        continue;
      }
      tests.push({
        test,
        message: extractMessageTemplate(el),
        kind,
        severity: mapRoleToSeverity(el.getAttribute('role'), kind),
      });
    }

    if (tests.length > 0 || canEvaluate) {
      rules.push({ context, tests });
      testCount += tests.length;
    }
  }

  return { rules, testCount, skippedCount };
}

/** Namespace resolver shared by evaluation and the load-time compile check. */
function makeResolver(nsMap: Record<string, string>): (prefix: string | null) => string | null {
  return (prefix) => {
    if (!prefix) return null;
    return (
      nsMap[prefix] ??
      ({ tei: 'http://www.tei-c.org/ns/1.0', xml: 'http://www.w3.org/XML/1998/namespace' } as Record<string, string>)[prefix] ??
      null
    );
  };
}

/** True when the expression uses a variable reference outside a string literal. */
function usesVariable(expr: string): boolean {
  return expr.replace(/"[^"]*"|'[^']*'/g, '').includes('$');
}

/**
 * Build the "can this engine run the expression?" predicate for embedded
 * rules. Uses the browser's own XPath 1.0 parser, so XPath 2.0 functions
 * (matches, tokenize, ends-with…), sequences and if/for expressions are
 * recognised exactly as the evaluator would reject them. Variables need the
 * extra check because parsers accept `$x` and only fail when evaluating.
 */
function makeEvaluableCheck(nsMap: Record<string, string>): (expr: string) => boolean {
  const resolver = makeResolver(nsMap);
  const compiles = (expr: string): boolean => {
    try {
      document.createExpression(expr, resolver);
      return true;
    } catch {
      return false;
    }
  };
  // An engine that cannot even compile a trivial prefixed step (jsdom) tells
  // us nothing — fall back to the variable check alone.
  const engineUsable = typeof document.createExpression === 'function' && compiles('tei:a[@b]') && !compiles('a b');
  return (expr) => !usesVariable(expr) && (!engineUsable || compiles(expr));
}

/**
 * Extract the Schematron rules embedded in a RELAX NG schema.
 *
 * ODD-generated schemas carry their <constraintSpec> rules as
 * `<pattern xmlns="http://purl.oclc.org/dsdl/schematron">` scattered through
 * the grammar, with `<ns>` declarations alongside. Returns null when the
 * schema embeds no usable rule.
 */
export function extractEmbeddedSchematron(rngXml: string, name: string): SchematronSchema | null {
  const doc = new DOMParser().parseFromString(rngXml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;

  const schElements: Element[] = [];
  for (const ns of SCH_NAMESPACES) {
    schElements.push(...Array.from(doc.getElementsByTagNameNS(ns, '*')));
  }
  if (schElements.length === 0) return null;

  const nsMap: Record<string, string> = {};
  for (const el of schElements) {
    if (el.localName !== 'ns') continue;
    const prefix = el.getAttribute('prefix');
    const uri = el.getAttribute('uri');
    if (prefix && uri) nsMap[prefix] = uri;
  }

  const canEvaluate = makeEvaluableCheck(nsMap);
  const patterns: SchematronPattern[] = [];
  let testCount = 0;
  let skippedCount = 0;

  const countTests = (el: Element): number =>
    Array.from(el.getElementsByTagName('*')).filter((c) => (isSch(c, 'assert') || isSch(c, 'report')) && c.getAttribute('test')).length;

  const addGroup = (ruleEls: Element[]) => {
    const parsed = parseRules(ruleEls, canEvaluate);
    testCount += parsed.testCount;
    skippedCount += parsed.skippedCount;
    if (parsed.rules.length > 0) patterns.push({ rules: parsed.rules });
  };

  for (const el of schElements) {
    if (el.localName === 'pattern') {
      // Abstract patterns / instantiations (is-a) are not supported.
      if (el.getAttribute('abstract') === 'true' || el.hasAttribute('is-a')) {
        skippedCount += countTests(el);
        continue;
      }
      addGroup(childrenOf(el, 'rule'));
    } else if (el.localName === 'rule') {
      // A rule embedded without its own <pattern> forms a pattern by itself.
      const parent = el.parentElement;
      if (!parent || !isSch(parent, 'pattern')) addGroup([el]);
    }
  }

  if (testCount === 0 && skippedCount === 0) return null;
  return { name, title: null, nsMap, patterns, testCount, skippedCount, embedded: true };
}

/**
 * Flatten an assert/report body into a message template. `<name/>` becomes
 * the placeholder `\u0000name\u0000`, resolved to the context element's name
 * when the diagnostic fires; other child elements contribute their text.
 */
const NAME_PLACEHOLDER = '\u0000name\u0000';

function extractMessageTemplate(el: Element): string {
  let out = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node as Element;
      out += isSch(child, 'name') && !child.getAttribute('path') ? NAME_PLACEHOLDER : (child.textContent ?? '');
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Build the descendant-or-absolute context expression for a rule. Schematron
 * contexts are match patterns ("tei:div" means every div anywhere), so each
 * relative UNION BRANCH gets the descendant prefix independently — a union
 * like "head | trailer" must become "//head | //trailer", not "//head |
 * trailer" (whose second branch would be relative to the document root).
 */
function contextToXPath(context: string): string {
  return splitTopLevelUnion(context)
    .map((branch) => (branch.startsWith('/') ? branch : `//${branch}`))
    .join(' | ');
}

/**
 * Validate a document against a parsed Schematron schema.
 * Returns ValidationError[] in the same shape the schema validator emits, so
 * the linter can simply concatenate the two result sets.
 */
export function validateSchematron(xmlContent: string, schema: SchematronSchema): ValidationError[] {
  const errors: ValidationError[] = [];

  const doc = new DOMParser().parseFromString(xmlContent, 'application/xml');
  if (doc.querySelector('parsererror')) {
    // Not well-formed — the main validator already reports this.
    return errors;
  }

  const hasNs = Object.keys(schema.nsMap).length > 0;
  const resolver = makeResolver(schema.nsMap);
  // Unprefixed XPath names never match a default-namespaced document
  // (XPath 1.0), so when the .sch declares no namespaces AND the document
  // uses one, rewrite name steps to local-name() comparisons. Documents
  // without a namespace evaluate unprefixed names natively.
  const needsRewrite = !hasNs && !!doc.documentElement.namespaceURI;
  const prep = (expr: string): string => (needsRewrite ? rewriteUnprefixedNamesToLocalName(expr) : expr);

  // Node→line attribution, built lazily on the first fired diagnostic (most
  // lint passes fire nothing, so a clean document never pays for this). The
  // shared resolver does ONE tokenizer pass (skips comments/CDATA, spans
  // multi-line tags) + a DOM walk, so it stays aligned with document order.
  // This replaces the old per-error findNthTagLine, which re-compiled a RegExp
  // and rescanned every line for EACH fired error — O(errors × lines) — and
  // miscounted commented-out/multi-line markup (audit #4, also fixes #29 here).
  // The resolver is now shared with the XPath toolbar search so the two paths
  // can't drift (that drift is exactly what regressed XPath — audit #19/#20).
  let resolveLine: ((el: Element) => number) | null = null;
  const lineOf = (el: Element): number => {
    if (!resolveLine) resolveLine = createElementLineResolver(xmlContent, doc);
    return resolveLine(el);
  };

  const ruleErrorReported = new Set<string>();
  const reportRuleError = (expr: string, err: unknown) => {
    // Embedded rules: see SchematronSchema.embedded — never warn per document.
    if (schema.embedded) return;
    if (ruleErrorReported.has(expr)) return;
    ruleErrorReported.add(expr);
    errors.push({
      message: `Schematron rule could not be evaluated: ${expr} (${err instanceof Error ? err.message : 'XPath error'})`,
      line: 1,
      column: 1,
      severity: 'warning',
    });
  };

  for (const pattern of schema.patterns) {
    // ISO semantics: within a pattern, a node is checked only by the FIRST
    // rule whose context matches it.
    const claimed = new Set<Element>();

    for (const rule of pattern.rules) {
      const contextExpr = contextToXPath(rule.context);

      let matched: Element[];
      try {
        const snapshot = doc.evaluate(
          prep(contextExpr),
          doc,
          resolver,
          XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null,
        );
        matched = [];
        for (let i = 0; i < snapshot.snapshotLength; i++) {
          const node = snapshot.snapshotItem(i);
          if (node && node.nodeType === Node.ELEMENT_NODE) matched.push(node as Element);
        }
        // A context that resolved to only non-element nodes (attribute, text,
        // root, or comment contexts) is silently inert under this
        // element-only engine — surface it instead of reporting a false clean.
        if (snapshot.snapshotLength > 0 && matched.length === 0) {
          reportRuleError(
            rule.context,
            new Error('context matched only non-element nodes (attribute/text/root contexts are not supported)'),
          );
          continue;
        }
      } catch (err) {
        reportRuleError(rule.context, err);
        continue;
      }

      for (const el of matched) {
        if (claimed.has(el)) continue;
        claimed.add(el);

        for (const t of rule.tests) {
          let value: boolean;
          try {
            value = doc.evaluate(prep(t.test), el, resolver, XPathResult.BOOLEAN_TYPE, null).booleanValue;
          } catch (err) {
            reportRuleError(t.test, err);
            continue;
          }

          const fired = t.kind === 'assert' ? !value : value;
          if (fired) {
            errors.push({
              message: `[Schematron] ${t.message.split(NAME_PLACEHOLDER).join(`<${el.localName}>`)}`,
              line: lineOf(el),
              column: 1,
              severity: t.severity,
            });
          }
        }
      }
    }
  }

  return errors;
}
