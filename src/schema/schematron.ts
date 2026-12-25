/**
 * Schematron engine (P2 2026-07; rewritten for v0.7.0).
 *
 * Interprets ISO Schematron directly — no XSLT skeleton — with two XPath
 * evaluators:
 *  - the browser's native XPath 1.0 (`document.evaluate`), fast, always there;
 *  - fontoxpath (XPath 3.1, MIT), a lazily loaded chunk (`xpath2Engine.ts`),
 *    for expressions the native engine may not run.
 *
 * SEMANTICS are chosen per rule set by `queryBinding` (never per expression,
 * so a rule cannot change verdict depending on which engine ran it):
 *  - no queryBinding, "xslt", "xpath", "xslt1": XPath 1.0. Every expression
 *    runs natively; one that is not XPath 1.0 is SKIPPED with its reason.
 *    `sch:let` values (string / number / boolean) are written into the
 *    expressions as literals; a variable holding nodes is skipped.
 *  - "xslt2", "xslt3", "xpath2", "xpath3", "xpath31" (and rules embedded in an
 *    ODD-generated RELAX NG schema, which the TEI stylesheets run as xslt2):
 *    XPath 2.0+. An expression runs natively only when xpathAnalysis proves
 *    its XPath 1.0 result equals the XPath 2.0 one; everything else (and every
 *    expression with variables) goes to fontoxpath, `sch:let`s bound as
 *    `let $v := … return …`.
 *
 * SOUNDNESS: anything that cannot be evaluated with certainty is skipped and
 * listed (see `skips` and `summarizeSchematron`), never reported as a
 * failure: unsupported syntax, undeclared prefixes or variables, a missing
 * include, a phase not selected, a dynamic error during evaluation (that one
 * check on that node), an engine that failed to load. Within a pattern a node
 * is claimed by the FIRST rule whose context matches it (ISO); a rule without
 * usable assertions still claims its nodes; when a context cannot be
 * evaluated, that rule and the rest of its pattern are skipped, because which
 * nodes later rules would see is unknown.
 *
 * Supported: ns, let (schema / phase / pattern / rule), pattern, rule,
 * assert, report, @role (assert ← rule ← pattern), name (+@path), value-of,
 * emph/dir/span (text), abstract rules + extends, abstract patterns + is-a +
 * param, include (resolved only among files the user supplied), phases
 * (defaultPhase; there is no phase picker), attribute / text / root contexts,
 * parenthesised contexts like `(a|b)/c`.
 *
 * Unprefixed names: when the rule set binds no prefix to the document's own
 * namespace, an unprefixed element name means an element in that namespace
 * (XSLT 2.0's xpath-default-namespace) — so quick prefix-less rules work on
 * TEI documents. Otherwise unprefixed names mean "no namespace", as in XSLT.
 */

import type { ValidationError } from '../types/schema';
import type { DiagnosticData } from '../types/diagnostic';
import { createNodeLocator, type SourceSpan } from './xmlTokenizer';
import {
  DOCUMENT_POSITION_FOLLOWING,
  getXmlPlatform,
  NODE_TYPE,
  parseErrorElement,
  parseXml,
  XPATH_RESULT,
  type XmlPlatform,
  type XPath1Result,
} from './platform';
import { rewriteUnprefixedNamesToLocalName, splitTopLevelUnion } from './xpathLocalName';
import {
  analyzeXPath,
  rewriteCurrent,
  substituteVariables,
  variablesOf,
  xpath1Literal,
} from './xpathAnalysis';
import {
  getXPath2Engine,
  getXPath2EngineSnapshot,
  loadXPath2Engine,
  notifyXPath2Change,
  type FontoXPath,
} from './xpath2Engine';

export type QuerySemantics = '1.0' | '2.0';
export type XPathEngineKind = 'native' | 'xpath2';

/** One compiled expression. */
export interface SchematronExpr {
  /** Text as written (after param substitution). */
  source: string;
  engine: XPathEngineKind;
  /** xpath2: the text fontoxpath evaluates (let bindings + current() rewrite). */
  code: string;
  /** native, XPath 1.0 rule sets: variables to write in as literals, in binding order. */
  vars: string[];
  /** native: the static result is a node-set (value-of joins / takes the first). */
  nodes: boolean;
}

export type MessagePart =
  | string
  | { kind: 'name'; expr: SchematronExpr | null }
  | { kind: 'value-of'; expr: SchematronExpr | null };

/** One assert/report inside a rule. */
export interface SchematronTest {
  /** XPath test expression as written. */
  test: string;
  /** Message text with <name/> as "<name>" (display only). */
  message: string;
  /** 'assert' fires when the test is FALSE; 'report' fires when TRUE. */
  kind: 'assert' | 'report';
  severity: 'error' | 'warning';
  /** Effective @role (own, else the rule's, else the pattern's). */
  role: string | null;
  /** Compiled test; absent when skipped. */
  expr?: SchematronExpr;
  parts: MessagePart[];
  /** Static skip reason — listed as skipped, never evaluated. */
  skip?: string;
}

export interface SchematronLet {
  name: string;
  /** Absent when the value cannot be evaluated (`skip` says why). */
  expr?: SchematronExpr;
  skip?: string;
  /** 'global' = schema/phase/pattern level (document root context). */
  scope: 'global' | 'rule';
}

export interface SchematronRule {
  context: string;
  /** Absent when the context cannot be evaluated (`skip`). */
  contextExpr?: SchematronExpr;
  lets: SchematronLet[];
  tests: SchematronTest[];
  /** Display location, e.g. "pattern 'p1' › rule 'tei:p'". */
  where: string;
  /** Set when this rule is not evaluated at all (its tests are listed). */
  skip?: string;
}

export interface SchematronPattern {
  label: string;
  /** Pattern-level lets (document root context). */
  lets: SchematronLet[];
  /** Rules in document order — the FIRST rule whose context matches a node wins. */
  rules: SchematronRule[];
}

/** A group of checks that will not run, with the reason. */
export interface SchematronSkip {
  where: string;
  reason: string;
  /** Assertions affected (0 for e.g. a missing include, whose content is unknown). */
  count: number;
}

export interface SchematronSchema {
  /** Display name (usually the uploaded file name). */
  name: string;
  /** <title> of the schema, if any. */
  title: string | null;
  /** prefix → namespace URI from <ns> declarations. */
  nsMap: Record<string, string>;
  /** @queryBinding as written (null when absent). */
  queryBinding: string | null;
  semantics: QuerySemantics;
  /** The phase that runs (null = all patterns). */
  phase: string | null;
  patterns: SchematronPattern[];
  /** Schema- and phase-level lets (pattern-level ones live with their rules). */
  lets: SchematronLet[];
  /** Assertions that will be evaluated (statically usable). */
  testCount: number;
  /** Assertions statically skipped (sum of `skips[].count`). */
  skippedCount: number;
  skips: SchematronSkip[];
  /** Some usable expression needs the XPath 2.0 engine. */
  needsXPath2: boolean;
  /** Rules extracted from a RELAX NG schema (ODD constraints). */
  embedded?: boolean;
}

export interface SchematronParseOptions {
  /** Other files the user supplied, by file name, for sch:include. */
  files?: Record<string, string>;
}

const SCH_NAMESPACES = new Set([
  'http://purl.oclc.org/dsdl/schematron', // ISO
  'http://www.ascc.net/xml/schematron', // legacy 1.x
]);
const TEI_NS = 'http://www.tei-c.org/ns/1.0';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
/** fontoxpath variable standing for XSLT's current(). */
const CURRENT_VAR = 'oxide-current';
const XPATH2_BUILTIN_PREFIXES = new Set(['xs', 'fn', 'math', 'map', 'array', 'err', 'local']);
const XPATH1_BINDINGS = new Set(['xslt', 'xslt1', 'xpath', 'xpath1', 'exslt']);
const XPATH2_BINDINGS = new Set([
  'xslt2',
  'xslt3',
  'xpath2',
  'xpath3',
  'xpath31',
  'xquery',
  'xquery3',
  'xquery31',
]);

/** True for a Schematron element of the given local name (namespace-tolerant). */
function isSch(el: Element, local: string): boolean {
  if (el.localName !== local) return false;
  return el.namespaceURI === null || SCH_NAMESPACES.has(el.namespaceURI);
}

function isSchAny(el: Element): boolean {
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

// ─── Parsing ────────────────────────────────────────────────────────────────

/**
 * Parse a Schematron document into an executable schema.
 * Throws with a readable message when the input is not usable.
 */
export function parseSchematron(
  schXml: string,
  name: string,
  options: SchematronParseOptions = {},
): SchematronSchema {
  const doc = parseXml(schXml);
  if (parseErrorElement(doc)) {
    throw new Error('Not well-formed XML');
  }
  const root = doc.documentElement;
  if (!isSch(root, 'schema')) {
    throw new Error(`Root element is <${root.localName}>, expected Schematron <schema>`);
  }

  const skips: SchematronSkip[] = [];
  resolveIncludes(root, options.files ?? {}, skips, 0, new Set());

  const all = Array.from(root.getElementsByTagName('*')).filter(isSchAny);
  const nsMap = collectNamespaces(all);
  const titleEl = childrenOf(root, 'title')[0];
  const title = titleEl?.textContent?.trim() || null;

  const schema = build({
    name,
    title,
    nsMap,
    queryBinding: root.getAttribute('queryBinding'),
    defaultPhase: root.getAttribute('defaultPhase'),
    schemaLets: childrenOf(root, 'let'),
    phases: childrenOf(root, 'phase'),
    patternEls: childrenOf(root, 'pattern'),
    looseRules: [],
    all,
    skips,
  });

  if (schema.testCount + schema.skippedCount === 0) {
    throw new Error('No <rule>/<assert> found — is this a Schematron file?');
  }
  return schema;
}

/**
 * Extract the Schematron rules embedded in a RELAX NG schema.
 *
 * ODD-generated schemas carry their <constraintSpec> rules as
 * `<pattern xmlns="http://purl.oclc.org/dsdl/schematron">` scattered through
 * the grammar, with `<ns>` declarations alongside. The TEI stylesheets run
 * them with queryBinding="xslt2", so they get XPath 2.0 semantics. Returns
 * null when the schema embeds no rule.
 */
export function extractEmbeddedSchematron(rngXml: string, name: string): SchematronSchema | null {
  const doc = parseXml(rngXml);
  if (parseErrorElement(doc)) return null;

  const all: Element[] = [];
  for (const ns of SCH_NAMESPACES) all.push(...Array.from(doc.getElementsByTagNameNS(ns, '*')));
  if (all.length === 0) return null;
  // Document order (the two namespace lists were concatenated).
  all.sort((a, b) => (a.compareDocumentPosition(b) & DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

  const skips: SchematronSkip[] = [];
  for (const inc of all.filter((el) => el.localName === 'include')) {
    skips.push({
      where: `include '${inc.getAttribute('href') ?? ''}'`,
      reason: 'included file is not available inside a RELAX NG schema',
      count: 0,
    });
  }
  const schemaEl = all.find((el) => el.localName === 'schema');
  const isTop = (el: Element) => {
    const p = el.parentElement;
    return !p || !isSchAny(p) || p === schemaEl;
  };

  const schema = build({
    name,
    title: null,
    nsMap: collectNamespaces(all),
    queryBinding: schemaEl?.getAttribute('queryBinding') ?? 'xslt2',
    defaultPhase: schemaEl?.getAttribute('defaultPhase') ?? null,
    schemaLets: all.filter((el) => el.localName === 'let' && isTop(el)),
    phases: all.filter((el) => el.localName === 'phase'),
    patternEls: all.filter((el) => el.localName === 'pattern'),
    // A rule embedded without its own <pattern> forms a pattern by itself.
    looseRules: all.filter(
      (el) =>
        el.localName === 'rule' &&
        !(el.parentElement && isSch(el.parentElement, 'pattern')) &&
        !(el.parentElement && isSch(el.parentElement, 'rules')),
    ),
    all,
    skips,
  });
  schema.embedded = true;
  if (schema.testCount + schema.skippedCount === 0) return null;
  return schema;
}

function collectNamespaces(all: Element[]): Record<string, string> {
  const nsMap: Record<string, string> = {};
  for (const el of all) {
    if (el.localName !== 'ns') continue;
    const prefix = el.getAttribute('prefix');
    const uri = el.getAttribute('uri');
    if (prefix && uri) nsMap[prefix] = uri;
  }
  return nsMap;
}

/** Replace sch:include elements by the referenced content (supplied files only). */
function resolveIncludes(
  root: Element,
  files: Record<string, string>,
  skips: SchematronSkip[],
  depth: number,
  active: Set<string>,
): void {
  const includes = Array.from(root.getElementsByTagName('*')).filter((el) => isSch(el, 'include'));
  for (const inc of includes) {
    const href = inc.getAttribute('href') ?? '';
    const [path, fragment] = href.split('#');
    const base = path.split('/').pop() ?? path;
    // Own entries only: an href like "constructor" must not find Object's.
    const pick = (key: string): string | undefined =>
      Object.prototype.hasOwnProperty.call(files, key) && typeof files[key] === 'string'
        ? files[key]
        : undefined;
    const text = pick(path) ?? pick(base);
    const fail = (reason: string) => {
      skips.push({ where: `include '${href}'`, reason, count: 0 });
      inc.remove();
    };
    if (text === undefined) {
      fail('file not supplied — choose it together with the rule set (nothing is fetched)');
      continue;
    }
    if (depth > 20 || active.has(base)) {
      fail('include cycle');
      continue;
    }
    const incDoc = parseXml(text);
    if (parseErrorElement(incDoc)) {
      fail('included file is not well-formed XML');
      continue;
    }
    let target: Element | null = incDoc.documentElement;
    if (fragment)
      target =
        Array.from(incDoc.getElementsByTagName('*')).find(
          (e) => e.getAttribute('id') === fragment,
        ) ?? null;
    if (!target) {
      fail(`no element with id '${fragment}' in the included file`);
      continue;
    }
    active.add(base);
    resolveIncludes(target, files, skips, depth + 1, active);
    active.delete(base);
    const owner = inc.ownerDocument;
    const inserted = isSch(target, 'schema') ? Array.from(target.children) : [target];
    for (const el of inserted) inc.parentNode?.insertBefore(owner.importNode(el, true), inc);
    inc.remove();
  }
}

interface BuildInput {
  name: string;
  title: string | null;
  nsMap: Record<string, string>;
  queryBinding: string | null;
  defaultPhase: string | null;
  schemaLets: Element[];
  phases: Element[];
  patternEls: Element[];
  looseRules: Element[];
  all: Element[];
  skips: SchematronSkip[];
}

interface LetInfo {
  let: SchematronLet;
  /** Static type of the value is a node-set (XPath 1.0 rule sets cannot bind it). */
  nodes: boolean;
}

type Scope = Map<string, LetInfo>;

class ExpandError extends Error {}

/** `$name` → value substitution for abstract-pattern parameters (ISO macro). */
function substituteParams(text: string, params: Map<string, string> | null): string {
  if (!params || params.size === 0 || !text.includes('$')) return text;
  const names = [...params.keys()].sort((a, b) => b.length - a.length);
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '$') {
      // Longest name first; a following '.' ends the name (sentence text).
      const hit = names.find(
        (n) => text.startsWith(n, i + 1) && !/[\w\-·\p{L}]/u.test(text[i + 1 + n.length] ?? ''),
      );
      if (hit !== undefined) {
        out += params.get(hit);
        i += 1 + hit.length;
        continue;
      }
    }
    out += text[i];
    i++;
  }
  return out;
}

function nativeCompileCheck(nsMap: Record<string, string>): (expr: string) => boolean {
  // The platform's XPath 1.0 engine, when it can tell (v0.9.0: the seam);
  // otherwise the static analysis alone decides.
  const platform = getXmlPlatform();
  const resolver = makeNativeResolver(nsMap);
  return (expr) => platform.compilesXPath1(expr, resolver) ?? true;
}

function makeNativeResolver(
  nsMap: Record<string, string>,
): (prefix: string | null) => string | null {
  return (prefix) => {
    if (!prefix) return null;
    return nsMap[prefix] ?? (prefix === 'tei' ? TEI_NS : prefix === 'xml' ? XML_NS : null);
  };
}

const QNAME = String.raw`(?:[\p{L}_][\p{L}\p{N}_.\-·]*:)?[\p{L}_][\p{L}\p{N}_.\-·]*`;
const HEAD_STEP = new RegExp(
  String.raw`^\s*(?:\(\s*(${QNAME}(?:\s*\|\s*${QNAME})*)\s*\)|(${QNAME}))\s*(?:[\[/]|$)`,
  'u',
);

/**
 * The element names a context must start from: for `tei:p[…]/x | (a|b)/c`
 * → tei:p, a, b. Every node such a context selects is reached from an
 * element with one of these names, so when none occurs in the document the
 * context selects nothing and need not be evaluated (a whole-document scan
 * per rule — TEI's ODD-only rules are most of tei_all's set). Null when a
 * branch starts any other way (`/`, an axis, `*`, a function…). v0.7.0.
 */
export function contextHeadNames(context: string): string[] | null {
  const names: string[] = [];
  for (const branch of splitTopLevelUnion(context)) {
    const m = HEAD_STEP.exec(branch);
    if (!m) return null;
    names.push(...(m[1] ?? m[2]).split('|').map((n) => n.trim()));
  }
  return names.length > 0 ? names : null;
}

/** Variables bound inside an XPath 2.0 expression itself (for/some/every/let). */
function locallyBound(expr: string): Set<string> {
  const out = new Set<string>();
  const re = /\$\s*([\p{L}_][\p{L}\p{N}_.\-·]*)\s*(?:in\b|:=)/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr)) !== null) out.add(m[1]);
  return out;
}

function build(input: BuildInput): SchematronSchema {
  const { nsMap, skips } = input;
  const qb = input.queryBinding?.trim().toLowerCase() || null;
  const semantics: QuerySemantics = qb && XPATH2_BINDINGS.has(qb) ? '2.0' : '1.0';
  const bindingLabel = input.queryBinding
    ? `queryBinding="${input.queryBinding}"`
    : 'no queryBinding';
  const unknownBinding = qb !== null && !XPATH1_BINDINGS.has(qb) && !XPATH2_BINDINGS.has(qb);
  const compiles = nativeCompileCheck(nsMap);
  let needsXPath2 = false;

  const prefixDeclared = (p: string) =>
    p in nsMap ||
    p === 'xml' ||
    p === 'tei' ||
    (semantics === '2.0' && XPATH2_BUILTIN_PREFIXES.has(p));

  /** Compile one expression in a scope; returns the expression or a skip reason. */
  const compile = (
    source: string,
    scope: Scope,
    opts: { context?: boolean } = {},
  ): { expr?: SchematronExpr; skip?: string } => {
    const text = opts.context ? contextToXPath(source) : source;
    const a = analyzeXPath(text);
    if (unknownBinding) return { skip: `unknown queryBinding '${input.queryBinding}'` };
    const undeclared = a.prefixes.find((p) => !prefixDeclared(p));
    if (undeclared)
      return {
        skip: `namespace prefix '${undeclared}' is not declared (add <ns prefix="${undeclared}" uri="…"/>)`,
      };

    const local = semantics === '2.0' ? locallyBound(text) : new Set<string>();
    const refs = variablesOf(text).filter((v) => !local.has(v));
    // Transitive dependencies, in binding order.
    const needed: string[] = [];
    const visit = (v: string): string | null => {
      if (needed.includes(v)) return null;
      const info = scope.get(v);
      if (!info) return `variable $${v} is not defined`;
      if (info.let.skip) return `uses variable $${v}, which cannot be evaluated (${info.let.skip})`;
      if (semantics === '1.0' && info.nodes)
        return `variable $${v} holds nodes; XPath 1.0 rule sets can only use string, number or boolean variables`;
      for (const dep of info.let.expr?.vars ?? []) {
        const r = visit(dep);
        if (r) return r;
      }
      if (info.let.expr && info.let.expr.engine === 'xpath2') {
        for (const dep of variablesOf(info.let.expr.source)) {
          if (locallyBound(info.let.expr.source).has(dep)) continue;
          const r = visit(dep);
          if (r) return r;
        }
      }
      needed.push(v);
      return null;
    };
    for (const v of refs) {
      const r = visit(v);
      if (r) return { skip: r };
    }
    const ordered = [...scope.keys()].filter((v) => needed.includes(v));

    if (semantics === '1.0') {
      if (!a.xpath1) {
        // key(), document()… are XSLT, not XPath: no engine here has them.
        if (a.notXPath1Reason?.includes('XSLT function'))
          return { skip: `${a.notXPath1Reason}, which is not supported` };
        return { skip: `${a.notXPath1Reason}; the rule set uses XPath 1.0 (${bindingLabel})` };
      }
      const probe = substituteVariables(text, new Map(ordered.map((v) => [v, "''"])));
      if (!compiles(probe))
        return { skip: "the browser's XPath 1.0 engine rejects this expression" };
      return {
        expr: {
          source,
          engine: 'native',
          code: text,
          vars: ordered,
          nodes: a.type?.kind === 'nodes',
        },
      };
    }

    // XPath 2.0 semantics.
    if (a.xpath1 && a.sameIn2 && refs.length === 0 && !a.usesCurrent && compiles(text)) {
      return {
        expr: { source, engine: 'native', code: text, vars: [], nodes: a.type?.kind === 'nodes' },
      };
    }
    needsXPath2 = true;
    let code = a.usesCurrent ? rewriteCurrent(text, CURRENT_VAR) : text;
    if (ordered.length > 0) {
      const bindings = ordered.map((v) => {
        const info = scope.get(v)!;
        const src = info.let.expr!.source;
        const value = src.includes('current()') ? rewriteCurrent(src, CURRENT_VAR) : src;
        return info.let.scope === 'global'
          ? `$${v} := (root(.) ! (${value}))`
          : `$${v} := (${value})`;
      });
      code = `let ${bindings.join(', ')} return (${code})`;
    }
    return { expr: { source, engine: 'xpath2', code, vars: [], nodes: false } };
  };

  const makeLet = (
    el: Element,
    scope: Scope,
    level: 'global' | 'rule',
    params: Map<string, string> | null,
  ): LetInfo | null => {
    const name = el.getAttribute('name');
    if (!name) return null;
    const value = el.getAttribute('value');
    const let_: SchematronLet = { name, scope: level };
    let nodes = false;
    if (value === null) {
      let_.skip = 'a let without @value (element content) is not supported';
    } else {
      const text = substituteParams(value, params);
      const r = compile(text, scope);
      if (r.skip) let_.skip = r.skip;
      else {
        let_.expr = r.expr;
        const a = analyzeXPath(text);
        nodes = !!a.xpath1 && a.type?.kind === 'nodes';
        if (semantics === '1.0' && nodes)
          let_.skip =
            'its value is a node-set; XPath 1.0 rule sets can only use string, number or boolean variables';
      }
    }
    return { let: let_, nodes };
  };

  const addLets = (
    els: Element[],
    scope: Scope,
    level: 'global' | 'rule',
    params: Map<string, string> | null,
    out?: SchematronLet[],
  ) => {
    for (const el of els) {
      const info = makeLet(el, scope, level, params);
      if (!info) continue;
      scope.set(info.let.name, info);
      out?.push(info.let);
    }
  };

  // Schema-level lets.
  const globalScope: Scope = new Map();
  const schemaLets: SchematronLet[] = [];
  addLets(input.schemaLets, globalScope, 'global', null, schemaLets);

  // Phases.
  let phase: string | null = null;
  let activePatterns: Set<string> | null = null;
  let phaseProblem: string | null = null;
  const dp = input.defaultPhase?.trim();
  if (dp && dp !== '#ALL') {
    const phaseEl = input.phases.find((p) => p.getAttribute('id') === dp);
    if (!phaseEl) {
      phaseProblem = `the default phase '${dp}' is not defined`;
    } else {
      phase = dp;
      activePatterns = new Set(
        childrenOf(phaseEl, 'active').map((a) => a.getAttribute('pattern') ?? ''),
      );
      addLets(childrenOf(phaseEl, 'let'), globalScope, 'global', null, schemaLets);
    }
  }

  // Abstract rules and patterns, by id.
  const abstractRules = new Map<string, Element>();
  const abstractPatterns = new Map<string, Element>();
  for (const el of input.all) {
    if (el.getAttribute('abstract') !== 'true' || !el.getAttribute('id')) continue;
    if (el.localName === 'rule') abstractRules.set(el.getAttribute('id')!, el);
    if (el.localName === 'pattern') abstractPatterns.set(el.getAttribute('id')!, el);
  }

  /** A rule's children with every <extends rule="id"/> replaced by the abstract rule's children. */
  const expandRule = (ruleEl: Element, depth = 0): Element[] => {
    if (depth > 20) throw new ExpandError('extends nests too deeply (cycle?)');
    const out: Element[] = [];
    for (const child of Array.from(ruleEl.children)) {
      if (isSch(child, 'extends')) {
        const id = child.getAttribute('rule');
        if (!id) throw new ExpandError('extends with @href is not supported');
        const target = abstractRules.get(id);
        if (!target) throw new ExpandError(`extends an unknown abstract rule '${id}'`);
        out.push(...expandRule(target, depth + 1));
      } else {
        out.push(child);
      }
    }
    return out;
  };

  const patterns: SchematronPattern[] = [];
  let testCount = 0;
  let patternNo = 0;

  const countAssertions = (els: Element[]): number => {
    let n = 0;
    for (const el of els) {
      for (const d of [el, ...Array.from(el.getElementsByTagName('*'))]) {
        if ((isSch(d, 'assert') || isSch(d, 'report')) && d.getAttribute('test') !== null) n++;
      }
    }
    return n;
  };

  const buildPattern = (
    patternEl: Element | null,
    ruleEls: Element[],
    params: Map<string, string> | null,
    id: string | null,
  ) => {
    patternNo++;
    const label = id ? `pattern '${id}'` : `pattern ${patternNo}`;
    if (phaseProblem) {
      const n = countAssertions(ruleEls);
      skips.push({ where: label, reason: phaseProblem, count: n });
      return;
    }
    if (activePatterns && !(id && activePatterns.has(id))) {
      const n = countAssertions(ruleEls);
      if (n > 0)
        skips.push({
          where: label,
          reason: `phase not selected (the rule set runs phase '${phase}')`,
          count: n,
        });
      return;
    }
    const scope: Scope = new Map(globalScope);
    const patternLets: SchematronLet[] = [];
    if (patternEl) addLets(childrenOf(patternEl, 'let'), scope, 'global', params, patternLets);
    const patternRole = patternEl?.getAttribute('role') ?? null;
    const rules: SchematronRule[] = [];
    let blocked: string | null = null;

    for (const ruleEl of ruleEls) {
      if (ruleEl.getAttribute('abstract') === 'true') continue;
      const rawContext = ruleEl.getAttribute('context');
      if (rawContext === null) continue;
      const context = substituteParams(rawContext, params);
      const where = `${label} › rule '${context}'`;
      const rule: SchematronRule = { context, lets: [], tests: [], where };
      let children: Element[];
      try {
        children = expandRule(ruleEl);
      } catch (err) {
        rule.skip = err instanceof Error ? err.message : 'extends failed';
        const n = countAssertions(Array.from(ruleEl.children).filter((c) => !isSch(c, 'extends')));
        skips.push({ where, reason: rule.skip, count: n });
        // Its nodes cannot be claimed faithfully either.
        blocked = `comes after rule '${context}', which cannot be evaluated`;
        rules.push(rule);
        continue;
      }
      const assertionEls = children.filter(
        (c) => (isSch(c, 'assert') || isSch(c, 'report')) && c.getAttribute('test') !== null,
      );

      if (blocked) {
        rule.skip = blocked;
      } else {
        const r = compile(context, scope, { context: true });
        if (r.skip) {
          rule.skip = `context: ${r.skip}`;
          blocked = `comes after rule '${context}', whose context cannot be evaluated`;
        } else rule.contextExpr = r.expr;
      }

      const ruleScope: Scope = new Map(scope);
      if (!rule.skip)
        addLets(
          children.filter((c) => isSch(c, 'let')),
          ruleScope,
          'rule',
          params,
          rule.lets,
        );
      const ruleRole = ruleEl.getAttribute('role') ?? patternRole;

      let skippedHere = 0;
      const reasons = new Map<string, number>();
      for (const el of assertionEls) {
        const kind = isSch(el, 'assert') ? 'assert' : 'report';
        const test = substituteParams(el.getAttribute('test') as string, params);
        const role = el.getAttribute('role') ?? ruleRole;
        const t: SchematronTest = {
          test,
          kind,
          role,
          severity: mapRoleToSeverity(role, kind),
          message: '',
          parts: [],
        };
        if (rule.skip) {
          t.skip = rule.skip;
        } else {
          const r = compile(test, ruleScope);
          if (r.skip) t.skip = r.skip;
          else t.expr = r.expr;
          t.parts = messageParts(
            el,
            (expr) => {
              const m = compile(substituteParams(expr, params), ruleScope);
              return m.expr ?? null;
            },
            (text) => substituteParams(text, params),
          );
        }
        t.message = substituteParams(flattenMessage(el), params);
        if (t.skip) {
          skippedHere++;
          reasons.set(t.skip, (reasons.get(t.skip) ?? 0) + 1);
        } else testCount++;
        rule.tests.push(t);
      }
      if (rule.skip?.startsWith('context:') && assertionEls.length === 0) {
        // An exemption rule (no assertions) whose context fails still blocks
        // the rules after it: say why.
        skips.push({ where, reason: rule.skip, count: 0 });
      }
      if (skippedHere > 0)
        for (const [reason, count] of reasons) skips.push({ where, reason, count });
      rules.push(rule);
    }
    patterns.push({ label, lets: patternLets, rules });
  };

  for (const patternEl of input.patternEls) {
    if (patternEl.getAttribute('abstract') === 'true') continue; // a template, instantiated via is-a
    const id = patternEl.getAttribute('id');
    const isA = patternEl.getAttribute('is-a');
    if (isA) {
      const template = abstractPatterns.get(isA);
      if (!template) {
        patternNo++;
        skips.push({
          where: id ? `pattern '${id}'` : `pattern ${patternNo}`,
          reason: `is-a names an unknown abstract pattern '${isA}'`,
          count: 0,
        });
        continue;
      }
      const params = new Map<string, string>();
      for (const p of childrenOf(patternEl, 'param')) {
        const n = p.getAttribute('name');
        if (n) params.set(n, p.getAttribute('value') ?? '');
      }
      buildPattern(template, childrenOf(template, 'rule'), params, id);
      continue;
    }
    buildPattern(patternEl, childrenOf(patternEl, 'rule'), null, id);
  }
  for (const ruleEl of input.looseRules) buildPattern(null, [ruleEl], null, null);

  const skippedCount = skips.reduce((n, s) => n + s.count, 0);
  return {
    name: input.name,
    title: input.title,
    nsMap,
    queryBinding: input.queryBinding,
    semantics,
    phase,
    patterns,
    lets: schemaLets,
    testCount,
    skippedCount,
    skips,
    needsXPath2,
  };
}

/** Message template for display: `<name/>` → "<name>", other markup → text. */
function flattenMessage(el: Element): string {
  let out = '';
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === NODE_TYPE.TEXT_NODE || node.nodeType === NODE_TYPE.CDATA_SECTION_NODE)
      out += node.textContent ?? '';
    else if (node.nodeType === NODE_TYPE.ELEMENT_NODE) {
      const child = node as Element;
      if (isSch(child, 'name')) out += '<name>';
      else if (isSch(child, 'value-of')) out += `{${child.getAttribute('select') ?? ''}}`;
      else out += flattenMessage(child);
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function messageParts(
  el: Element,
  compileExpr: (expr: string) => SchematronExpr | null,
  text: (s: string) => string,
): MessagePart[] {
  const parts: MessagePart[] = [];
  const walk = (parent: Element) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === NODE_TYPE.TEXT_NODE || node.nodeType === NODE_TYPE.CDATA_SECTION_NODE) {
        // Abstract-pattern parameters are substituted in message text too.
        parts.push(text(node.textContent ?? ''));
      } else if (node.nodeType === NODE_TYPE.ELEMENT_NODE) {
        const child = node as Element;
        if (isSch(child, 'name')) {
          const path = child.getAttribute('path');
          parts.push({ kind: 'name', expr: path ? compileExpr(`name(${path})`) : null });
        } else if (isSch(child, 'value-of')) {
          const select = child.getAttribute('select');
          parts.push({ kind: 'value-of', expr: select ? compileExpr(select) : null });
        } else {
          walk(child); // emph, dir, span, foreign markup: their text
        }
      }
    }
  };
  walk(el);
  return parts;
}

/**
 * Turn a rule context (an XSLT match pattern) into an expression selecting
 * every node it matches. Each union branch is made descendant-relative on its
 * own ("head | trailer" → "//head | //trailer"); a parenthesised branch is
 * handled inside the parentheses ("(a|b)/c" → "(//a | //b)/c"); rooted
 * branches ("/", "/TEI", "id('x')") are kept.
 */
export function contextToXPath(context: string): string {
  return splitTopLevelUnion(context)
    .map((branch) => {
      if (branch.startsWith('/')) return branch;
      if (branch.startsWith('(')) {
        const close = matchingParen(branch, 0);
        if (close > 0)
          return `(${contextToXPath(branch.slice(1, close))})${branch.slice(close + 1)}`;
      }
      if (/^(id|key|doc|document|root)\s*\(/.test(branch)) return branch;
      return `//${branch}`;
    })
    .join(' | ');
}

function matchingParen(s: string, open: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// ─── Preparing the XPath 2.0 engine ────────────────────────────────────────

/** Per rule set: xpath2 expressions fontoxpath refuses statically → reason. */
const staticFailures = new WeakMap<SchematronSchema, Map<string, string>>();

function forEachExpr(schema: SchematronSchema, visit: (e: SchematronExpr) => void): void {
  for (const l of schema.lets) if (l.expr) visit(l.expr);
  for (const p of schema.patterns) {
    for (const r of p.rules) {
      if (r.contextExpr) visit(r.contextExpr);
      for (const l of r.lets) if (l.expr) visit(l.expr);
      for (const t of r.tests) {
        if (t.expr) visit(t.expr);
        for (const part of t.parts) if (typeof part !== 'string' && part.expr) visit(part.expr);
      }
    }
  }
}

function describeStaticError(message: string): string {
  const first =
    message.split('\n').find((l) => /XP[SD]T\d{4}|XPST/.test(l)) ?? message.split('\n')[0];
  const fn = /XPST0017: Function Q\{[^}]*\}([\w.-]+) with arity of (\d+)/.exec(first);
  if (fn)
    return `function ${fn[1]}() with ${fn[2]} argument${fn[2] === '1' ? '' : 's'} is not available`;
  if (first.startsWith('XPST0003')) return 'XPath syntax not supported by the XPath 2.0 engine';
  if (first.startsWith('XPST0081')) return 'a namespace prefix is not declared';
  if (first.startsWith('XPST0008')) return 'a variable is not defined';
  return first.replace(/\s+/g, ' ').slice(0, 160);
}

/**
 * Make a rule set ready: load the XPath 2.0 engine when it needs one and
 * check every xpath2 expression once (static errors — unknown functions,
 * syntax the engine lacks — become skips with their reason). Safe to call
 * on every lint pass; cheap after the first.
 */
export async function prepareSchematron(
  schema: SchematronSchema | null | undefined,
): Promise<void> {
  if (!schema || !schema.needsXPath2 || staticFailures.has(schema)) return;
  const fx = await loadXPath2Engine();
  if (!fx || staticFailures.has(schema)) return;
  const failures = new Map<string, string>();
  const probe = parseXml('<oxide-probe/>');
  forEachExpr(schema, (e) => {
    if (e.engine !== 'xpath2' || failures.has(e.code)) return;
    try {
      fx.evaluateXPath(
        e.code,
        probe.documentElement,
        null,
        { [CURRENT_VAR]: probe.documentElement },
        fx.evaluateXPath.ANY_TYPE,
        {
          namespaceResolver: makeNativeResolver(schema.nsMap) as (p: string) => string | null,
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/^\s*XPST\d{4}|\bXPST\d{4}[:,]/.test(msg) && !/XPST0008, The variable oxide/.test(msg))
        failures.set(e.code, describeStaticError(msg));
    }
  });
  staticFailures.set(schema, failures);
  notifyXPath2Change();
}

/** True when validating this rule set right now would wait for nothing. */
export function isSchematronReady(schema: SchematronSchema | null | undefined): boolean {
  if (!schema || !schema.needsXPath2) return true;
  if (staticFailures.has(schema)) return true;
  return getXPath2EngineSnapshot().status === 'failed';
}

// ─── Summary (what runs, what is skipped) ──────────────────────────────────

export interface SchematronSummary {
  name: string;
  semantics: QuerySemantics;
  queryBinding: string | null;
  /** Assertions that run. */
  active: number;
  /** Assertions that do not run (static + engine). */
  skipped: number;
  skips: SchematronSkip[];
  /** Assertions waiting for the XPath 2.0 engine to load (counted in active). */
  pending: number;
  needsXPath2: boolean;
  engineStatus: 'not-needed' | 'loading' | 'ready' | 'failed';
  engineError?: string;
}

/** Expressions a test needs: contexts of its rule and of earlier rules, lets, the test. */
function testRequirements(
  pattern: SchematronPattern,
  ruleIndex: number,
  test: SchematronTest,
): SchematronExpr[] {
  const req: SchematronExpr[] = [];
  for (let i = 0; i <= ruleIndex; i++) {
    const c = pattern.rules[i].contextExpr;
    if (c) req.push(c);
  }
  if (test.expr) req.push(test.expr);
  return req;
}

/**
 * Counts and reasons for one rule set, as every UI place shows them (toolbar,
 * status bar, Problems panel, problem report) — one function so they agree.
 */
export function summarizeSchematron(schema: SchematronSchema): SchematronSummary {
  const snap = getXPath2EngineSnapshot();
  const failures = staticFailures.get(schema);
  const skips: SchematronSkip[] = [...schema.skips];
  let active = 0;
  let pending = 0;
  const extra = new Map<string, SchematronSkip>();
  const add = (where: string, reason: string) => {
    const key = `${where}\u0000${reason}`;
    const hit = extra.get(key);
    if (hit) hit.count++;
    else extra.set(key, { where, reason, count: 1 });
  };
  for (const p of schema.patterns) {
    p.rules.forEach((r, ri) => {
      for (const t of r.tests) {
        if (t.skip) continue;
        const req = testRequirements(p, ri, t);
        const failed = req
          .map((e) => (e.engine === 'xpath2' ? failures?.get(e.code) : undefined))
          .find((x) => x !== undefined);
        if (failed) {
          add(r.where, failed);
          continue;
        }
        if (req.some((e) => e.engine === 'xpath2')) {
          if (snap.status === 'failed') {
            add(
              r.where,
              `the XPath 2.0 engine could not be loaded (${snap.error ?? 'unknown error'})`,
            );
            continue;
          }
          if (!failures) pending++;
        }
        active++;
      }
    });
  }
  skips.push(...extra.values());
  return {
    name: schema.name,
    semantics: schema.semantics,
    queryBinding: schema.queryBinding,
    active,
    skipped: skips.reduce((n, s) => n + s.count, 0),
    skips,
    pending,
    needsXPath2: schema.needsXPath2,
    engineStatus: !schema.needsXPath2
      ? 'not-needed'
      : snap.status === 'ready'
        ? 'ready'
        : snap.status === 'failed'
          ? 'failed'
          : 'loading',
    engineError: snap.error,
  };
}

// ─── Validation ─────────────────────────────────────────────────────────────

class SkipSignal extends Error {}

type NativeValue = { literal: string } | { error: string };

/**
 * Validate a document against a parsed Schematron schema.
 * Returns ValidationError[] in the same shape the schema validator emits, so
 * the linter can simply concatenate the two result sets. Checks that could
 * not be evaluated on THIS document come back as `notice: 'skipped'` entries
 * (one per reason) — never as problems.
 */
export function validateSchematron(
  xmlContent: string,
  schema: SchematronSchema,
  parsed?: Document,
): ValidationError[] {
  // `parsed`: the caller's DOMParser result for exactly this text (v0.7.1 —
  // one parse per lint pass). Evaluation only reads the DOM.
  const doc = parsed ?? parseXml(xmlContent);
  if (parseErrorElement(doc)) {
    // Not well-formed — the main validator already reports this.
    return [];
  }
  return new SchematronRun(xmlContent, doc, schema).run();
}

/** The element (and attribute) a rule fired on, as written (v0.12.0). */
function namesOfNode(node: Node): DiagnosticData {
  const attribute = node.nodeType === NODE_TYPE.ATTRIBUTE_NODE ? (node as Attr) : null;
  const element = attribute
    ? attribute.ownerElement
    : node.nodeType === NODE_TYPE.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  return {
    ...(element ? { element: element.nodeName } : {}),
    ...(element?.parentElement ? { parent: element.parentElement.nodeName } : {}),
    ...(attribute ? { attribute: attribute.nodeName, value: attribute.value } : {}),
  };
}

class SchematronRun {
  private readonly errors: ValidationError[] = [];
  private readonly runtimeSkips = new Map<string, number>();
  private readonly fx: FontoXPath | null;
  private readonly failures: Map<string, string> | undefined;
  private readonly defaultNs: string | null;
  private readonly nativeResolver: (prefix: string | null) => string | null;
  private readonly fxOptions: { namespaceResolver: (p: string) => string | null };
  private readonly rewritten = new Map<string, string>();
  private readonly globalValues = new Map<string, NativeValue>();
  private locate: ((node: Node) => SourceSpan | null) | null = null;
  private readonly elementCount = new Map<string, number>();
  private pattern: SchematronPattern | null = null;
  private patternIndex = 0;
  private readonly platform: XmlPlatform = getXmlPlatform();
  /** fontoxpath's DOM facade for this run (null: it reads the DOM itself). */
  private readonly facade = this.platform.createXPath2DomFacade() as Parameters<
    FontoXPath['evaluateXPathToNodes']
  >[2];

  constructor(
    private readonly xml: string,
    private readonly doc: Document,
    private readonly schema: SchematronSchema,
  ) {
    this.fx = schema.needsXPath2 ? getXPath2Engine() : null;
    this.failures = staticFailures.get(schema);
    const rootNs = doc.documentElement.namespaceURI;
    // Unprefixed names mean the document's namespace unless the rule set
    // binds a prefix to it (then they mean "no namespace", as in XSLT). An
    // unrelated <ns> (xs, …) no longer disables this (v0.7.0).
    this.defaultNs = rootNs && !Object.values(schema.nsMap).includes(rootNs) ? rootNs : null;
    this.nativeResolver = makeNativeResolver(schema.nsMap);
    this.fxOptions = {
      namespaceResolver: (p: string) => (p === '' ? this.defaultNs : this.nativeResolver(p)),
    };
  }

  run(): ValidationError[] {
    this.schema.patterns.forEach((pattern, index) => this.runPattern(pattern, index));
    for (const [reason, count] of this.runtimeSkips) {
      this.errors.push({
        message: `[Schematron] ${count} check${count === 1 ? '' : 's'} of “${this.schema.name}” could not be evaluated on this document: ${reason}`,
        line: 1,
        column: 1,
        severity: 'warning',
        notice: 'skipped',
        checks: count,
        code: 'schematron-skipped',
      });
    }
    return this.errors;
  }

  private skipRuntime(reason: string, count = 1): void {
    if (count <= 0) return;
    this.runtimeSkips.set(reason, (this.runtimeSkips.get(reason) ?? 0) + count);
  }

  /** Statically unusable (already listed in the summary) → true. */
  private unavailable(e: SchematronExpr): boolean {
    if (e.engine !== 'xpath2') return false;
    if (!this.fx) return true; // engine failed / not loaded: listed by summarizeSchematron
    return this.failures?.has(e.code) ?? false;
  }

  private runPattern(pattern: SchematronPattern, index: number): void {
    this.pattern = pattern;
    this.patternIndex = index;
    const claimed = new Set<Node>();
    for (let ri = 0; ri < pattern.rules.length; ri++) {
      const rule = pattern.rules[ri];
      if (rule.skip || !rule.contextExpr) return; // listed statically; the rest of the pattern too
      if (this.unavailable(rule.contextExpr)) return;
      let matched: Node[];
      try {
        matched = this.cannotMatch(rule.context)
          ? []
          : this.selectNodes(rule.contextExpr, this.doc);
      } catch (err) {
        // The rest of the pattern cannot be checked faithfully.
        let n = 0;
        for (let k = ri; k < pattern.rules.length; k++)
          n += pattern.rules[k].tests.filter((t) => !t.skip).length;
        this.skipRuntime(`context '${rule.context}' could not be evaluated (${errorText(err)})`, n);
        return;
      }
      for (const node of matched) {
        if (claimed.has(node)) continue;
        claimed.add(node);
        this.checkNode(rule, node);
      }
    }
  }

  /** True when none of the elements the context starts from occurs (see contextHeadNames). */
  private cannotMatch(context: string): boolean {
    const heads = contextHeadNames(context);
    if (!heads) return false;
    for (const name of heads) {
      const colon = name.indexOf(':');
      const local = colon === -1 ? name : name.slice(colon + 1);
      // Unprefixed names mean the document's namespace here (or none).
      const ns = colon === -1 ? this.defaultNs : this.nativeResolver(name.slice(0, colon));
      if (colon !== -1 && ns === null) return false; // unknown prefix: let the engine decide
      const key = `${ns ?? ''}\u0000${local}`;
      if (this.elementCount.size === 0) {
        // One walk counts every element name (getElementsByTagNameNS walks
        // the whole tree per name in jsdom).
        this.elementCount.set('', 0);
        for (
          let el: Element | null = this.doc.documentElement;
          el;
          el = el.firstElementChild ?? nextAfter(el)
        ) {
          const k = `${el.namespaceURI ?? ''}\u0000${el.localName}`;
          this.elementCount.set(k, (this.elementCount.get(k) ?? 0) + 1);
        }
      }
      if ((this.elementCount.get(key) ?? 0) > 0) return false;
    }
    return true;
  }

  private checkNode(rule: SchematronRule, node: Node): void {
    const ruleValues = new Map<string, NativeValue>();
    for (const t of rule.tests) {
      if (t.skip || !t.expr || this.unavailable(t.expr)) continue;
      let value: boolean;
      try {
        value = this.evalBoolean(t.expr, node, rule, ruleValues);
      } catch (err) {
        this.skipRuntime(
          err instanceof SkipSignal
            ? err.message
            : `'${t.test}' raised an error (${errorText(err)})`,
        );
        continue;
      }
      const fired = t.kind === 'assert' ? !value : value;
      if (!fired) continue;
      const span = this.spanOf(node);
      this.errors.push({
        message: `[Schematron] ${this.renderMessage(t, node, rule, ruleValues)}`,
        line: span?.line ?? 1,
        column: span?.column ?? 1,
        ...(span ? { endLine: span.endLine, endColumn: span.endColumn } : {}),
        severity: t.severity,
        code: t.kind === 'assert' ? 'schematron-assert' : 'schematron-report',
        ...namesOfNode(node),
      });
    }
  }

  private spanOf(node: Node): SourceSpan | null {
    if (!this.locate) this.locate = createNodeLocator(this.xml, this.doc);
    return this.locate(node);
  }

  // ── native evaluation ──

  private evaluate1(text: string, ctx: Node, type: number): XPath1Result {
    return this.platform.evaluateXPath1(this.doc, text, ctx, this.nativeResolver, type);
  }

  private nativeCode(e: SchematronExpr): string {
    if (this.defaultNs === null) return e.code;
    let hit = this.rewritten.get(e.code);
    if (hit === undefined) {
      hit = rewriteUnprefixedNamesToLocalName(e.code, this.defaultNs);
      this.rewritten.set(e.code, hit);
    }
    return hit;
  }

  /** Native expression text with this node's variable values written in. */
  private nativeText(
    e: SchematronExpr,
    rule: SchematronRule | null,
    node: Node,
    ruleValues: Map<string, NativeValue>,
  ): string {
    const code = this.nativeCode(e);
    if (e.vars.length === 0) return code;
    const values = new Map<string, string>();
    for (const v of e.vars) values.set(v, this.variableLiteral(v, rule, node, ruleValues));
    return substituteVariables(code, values);
  }

  private variableLiteral(
    name: string,
    rule: SchematronRule | null,
    node: Node,
    ruleValues: Map<string, NativeValue>,
  ): string {
    const ruleLet = rule?.lets.find((l) => l.name === name);
    const patternLet = ruleLet ? undefined : this.pattern?.lets.find((l) => l.name === name);
    const cache = ruleLet ? ruleValues : this.globalValues;
    const key = ruleLet ? name : patternLet ? `${this.patternIndex}:${name}` : name;
    let v = cache.get(key);
    if (!v) {
      const letDef = ruleLet ?? patternLet ?? this.schema.lets.find((l) => l.name === name);
      if (!letDef?.expr) v = { error: `variable $${name} is not available` };
      else {
        const ctx: Node = ruleLet ? node : this.doc;
        try {
          const text = this.nativeText(letDef.expr, ruleLet ? rule : null, ctx, ruleValues);
          const r = this.evaluate1(text, ctx, XPATH_RESULT.ANY_TYPE);
          const lit =
            r.resultType === XPATH_RESULT.NUMBER_TYPE
              ? xpath1Literal(r.numberValue)
              : r.resultType === XPATH_RESULT.STRING_TYPE
                ? xpath1Literal(r.stringValue)
                : r.resultType === XPATH_RESULT.BOOLEAN_TYPE
                  ? xpath1Literal(r.booleanValue)
                  : null;
          v =
            lit === null
              ? { error: `variable $${name} does not hold a string, number or boolean` }
              : { literal: lit };
        } catch (err) {
          v = { error: `variable $${name} could not be evaluated (${errorText(err)})` };
        }
      }
      cache.set(key, v);
    }
    if ('error' in v) throw new SkipSignal(v.error);
    return v.literal;
  }

  // ── engine dispatch ──

  private selectNodes(e: SchematronExpr, ctx: Node): Node[] {
    if (e.engine === 'xpath2') {
      return this.fx!.evaluateXPathToNodes(
        e.code,
        ctx,
        this.facade,
        { [CURRENT_VAR]: ctx },
        this.fxOptions,
      ) as unknown as Node[];
    }
    const text = this.nativeText(e, null, ctx, new Map());
    const snap = this.evaluate1(text, ctx, XPATH_RESULT.ORDERED_NODE_SNAPSHOT_TYPE);
    const out: Node[] = [];
    for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i) as Node);
    return out;
  }

  private evalBoolean(
    e: SchematronExpr,
    node: Node,
    rule: SchematronRule,
    ruleValues: Map<string, NativeValue>,
  ): boolean {
    if (e.engine === 'xpath2') {
      return this.fx!.evaluateXPathToBoolean(
        e.code,
        node,
        this.facade,
        { [CURRENT_VAR]: node },
        this.fxOptions,
      );
    }
    const text = this.nativeText(e, rule, node, ruleValues);
    return this.evaluate1(text, node, XPATH_RESULT.BOOLEAN_TYPE).booleanValue;
  }

  private evalString(
    e: SchematronExpr,
    node: Node,
    rule: SchematronRule,
    ruleValues: Map<string, NativeValue>,
  ): string {
    if (e.engine === 'xpath2') {
      if (this.unavailable(e)) throw new Error('unavailable');
      return this.fx!.evaluateXPathToStrings(
        e.code,
        node,
        this.facade,
        { [CURRENT_VAR]: node },
        this.fxOptions,
      ).join(' ');
    }
    const text = this.nativeText(e, rule, node, ruleValues);
    if (e.nodes && this.schema.semantics === '2.0') {
      // xsl:value-of in XSLT 2.0 joins every item with a space.
      const snap = this.evaluate1(text, node, XPATH_RESULT.ORDERED_NODE_SNAPSHOT_TYPE);
      const out: string[] = [];
      for (let i = 0; i < snap.snapshotLength; i++)
        out.push(snap.snapshotItem(i)?.textContent ?? '');
      return out.join(' ');
    }
    return this.evaluate1(text, node, XPATH_RESULT.STRING_TYPE).stringValue;
  }

  private renderMessage(
    t: SchematronTest,
    node: Node,
    rule: SchematronRule,
    ruleValues: Map<string, NativeValue>,
  ): string {
    let out = '';
    for (const part of t.parts) {
      if (typeof part === 'string') {
        out += part;
        continue;
      }
      if (part.kind === 'name' && !part.expr) {
        out += nodeName(node);
        continue;
      }
      try {
        out += part.expr ? this.evalString(part.expr, node, rule, ruleValues) : '…';
      } catch {
        out += '…';
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  }
}

function nodeName(node: Node): string {
  if (node.nodeType === 1 || node.nodeType === 2) return (node as Element | Attr).nodeName;
  return '';
}

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.split('\n')[0].slice(0, 160);
}

function nextAfter(el: Element): Element | null {
  let e: Element | null = el;
  while (e && !e.nextElementSibling) e = e.parentElement;
  return e ? e.nextElementSibling : null;
}
