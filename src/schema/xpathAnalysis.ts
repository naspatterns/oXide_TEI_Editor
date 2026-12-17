/**
 * Static analysis of XPath expressions for the Schematron engine (v0.7.0).
 *
 * The Schematron layer has two evaluators: the browser's native XPath 1.0
 * (`document.evaluate`, fast) and fontoxpath (XPath 3.1, a lazily loaded
 * chunk). Which one may run an expression is decided HERE, before anything is
 * evaluated, so the decision is the same for every document:
 *
 *  - `analyzeXPath(expr)` parses the expression as XPath 1.0. When that fails
 *    it says why in words ("uses function tokenize()", "uses operator 'eq'").
 *  - For a rule set with XPath 2.0 semantics (queryBinding xslt2/xslt3/…)
 *    the native engine may only run an expression whose XPath 1.0 result is
 *    PROVABLY the XPath 2.0 result (`sameIn2`). The proof is a small static
 *    type check (node-set / string / exact number / double / boolean, plus
 *    "at most one node") over the constructs whose semantics differ between
 *    the two languages: general comparisons with numbers or booleans,
 *    relational comparisons on non-numbers, functions given more than one
 *    node, integer division, sum(), id(), the namespace axis, variables.
 *    Anything outside the proven subset goes to fontoxpath.
 *
 * The tokenizer also serves `substituteVariables` (XPath 1.0 rule sets bind
 * `sch:let` values by writing them into the expression as literals) and
 * `rewriteCurrent` (XSLT's current() as a variable for fontoxpath).
 */

export type XKind = 'nodes' | 'string' | 'number' | 'double' | 'boolean' | 'any';
/** 'one' = exactly one item; 'opt' = zero or one; 'many' = any number. */
export type XCard = 'one' | 'opt' | 'many';

export interface XType {
  kind: XKind;
  card: XCard;
}

export interface XPathAnalysis {
  /** Parses as XPath 1.0 using only XPath 1.0 core functions. */
  xpath1: boolean;
  /** Why it is not XPath 1.0 (when `xpath1` is false). */
  notXPath1Reason?: string;
  /** Static result type (when `xpath1`). */
  type?: XType;
  /** XPath 1.0 evaluation provably gives the XPath 2.0 result. */
  sameIn2: boolean;
  /** First construct whose XPath 2.0 meaning may differ (when not `sameIn2`). */
  diffReason?: string;
  /** Variable names referenced (`$x` → 'x'), in order, unique. */
  variables: string[];
  /** Namespace prefixes used in name tests and function names. */
  prefixes: string[];
  /** Uses XSLT's current() function. */
  usesCurrent: boolean;
}

// ─── Tokenizer ──────────────────────────────────────────────────────────────

type TokKind =
  | 'str'
  | 'num'
  | 'var'
  | 'name'
  | 'star'
  | 'mul'
  | 'opname'
  | 'axis'
  | 'func'
  | '('
  | ')'
  | '['
  | ']'
  | '.'
  | '..'
  | '@'
  | ','
  | '/'
  | '//'
  | '|'
  | '+'
  | '-'
  | '='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'bad';

interface Tok {
  kind: TokKind;
  value: string;
  start: number;
  end: number;
}

const NC_START = /[\p{L}\p{Nl}_]/u;
const NC_CHAR = /[\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}_.\-·]/u;

function readNCName(s: string, i: number): number {
  if (i >= s.length || !NC_START.test(s[i])) return i;
  let j = i + 1;
  while (j < s.length && NC_CHAR.test(s[j])) j++;
  return j;
}

const OPERATOR_KINDS = new Set<TokKind>([
  'mul',
  'opname',
  '/',
  '//',
  '|',
  '+',
  '-',
  '=',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
]);
const NO_OPERATOR_AFTER = new Set<TokKind>(['@', 'axis', '(', '[', ',']);

function skipWs(s: string, i: number): number {
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

/**
 * Tokenize with XPath 1.0's lexical disambiguation rules (spec 3.7). Input
 * that XPath 1.0 cannot tokenize yields a 'bad' token naming the text.
 */
export function tokenizeXPath(s: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const prevAllowsOperator = (): boolean => {
    const p = toks[toks.length - 1];
    return !!p && !NO_OPERATOR_AFTER.has(p.kind) && !OPERATOR_KINDS.has(p.kind);
  };
  const push = (kind: TokKind, start: number, end: number, value = s.slice(start, end)) => {
    toks.push({ kind, value, start, end });
  };

  while (i < s.length) {
    i = skipWs(s, i);
    if (i >= s.length) break;
    const c = s[i];
    const start = i;

    if (c === '"' || c === "'") {
      const close = s.indexOf(c, i + 1);
      if (close === -1) {
        push('bad', i, s.length, 'an unterminated string');
        break;
      }
      push('str', i, close + 1, s.slice(i + 1, close));
      i = close + 1;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] ?? ''))) {
      let j = i;
      while (j < s.length && /[0-9]/.test(s[j])) j++;
      if (s[j] === '.') {
        j++;
        while (j < s.length && /[0-9]/.test(s[j])) j++;
      }
      if (/[eE]/.test(s[j] ?? '')) {
        push('bad', i, j + 1, 'a number in exponent notation');
        i = j + 1;
        continue;
      }
      push('num', i, j);
      i = j;
      continue;
    }
    if (c === '.') {
      if (s[i + 1] === '.') {
        push('..', i, i + 2);
        i += 2;
      } else {
        push('.', i, i + 1);
        i++;
      }
      continue;
    }
    if (c === '$') {
      const a = readNCName(s, i + 1);
      if (a === i + 1) {
        push('bad', i, i + 1, "'$'");
        i++;
        continue;
      }
      let end = a;
      if (s[a] === ':' && s[a + 1] !== ':') {
        const b = readNCName(s, a + 1);
        if (b > a + 1) end = b;
      }
      push('var', i, end, s.slice(i + 1, end));
      i = end;
      continue;
    }
    if (c === '*') {
      push(prevAllowsOperator() ? 'mul' : 'star', i, i + 1);
      i++;
      continue;
    }
    if (NC_START.test(c)) {
      const a = readNCName(s, i);
      let end = a;
      // QName or prefix:* (a single ':' directly after the prefix).
      if (s[a] === ':' && s[a + 1] !== ':') {
        if (s[a + 1] === '*') end = a + 2;
        else {
          const b = readNCName(s, a + 1);
          if (b > a + 1) end = b;
        }
      }
      const name = s.slice(i, end);
      if (prevAllowsOperator()) {
        push('opname', i, end, name);
        i = end;
        continue;
      }
      const k = skipWs(s, end);
      if (s[k] === '(') push('func', i, end, name);
      else if (s[k] === ':' && s[k + 1] === ':') {
        push('axis', i, k + 2, name);
        i = k + 2;
        continue;
      } else push('name', i, end, name);
      i = end;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '//' || two === '!=' || two === '<=' || two === '>=') {
      push(two as TokKind, i, i + 2);
      i += 2;
      continue;
    }
    if ('()[]@,/|+-=<>'.includes(c)) {
      push(c as TokKind, i, i + 1);
      i++;
      continue;
    }
    // Anything else is not XPath 1.0 ('!', '{', ':=', '#', '?', …).
    let j = i + 1;
    if (c === ':' && s[i + 1] === '=') j = i + 2;
    else if (c === '|' && s[i + 1] === '|') j = i + 2;
    else if (c === '=' && s[i + 1] === '>') j = i + 2;
    push('bad', start, j, `'${s.slice(start, j)}'`);
    i = j;
  }
  return toks;
}

// ─── Parser / type checker ─────────────────────────────────────────────────

class NotXPath1 extends Error {}

const XPATH2_KEYWORDS = new Set([
  'eq',
  'ne',
  'lt',
  'le',
  'gt',
  'ge',
  'is',
  'to',
  'idiv',
  'intersect',
  'except',
  'union',
  'instance',
  'treat',
  'castable',
  'cast',
  'then',
  'else',
  'return',
  'satisfies',
  'in',
]);
const XPATH2_EXPR_STARTERS = new Set(['if', 'for', 'some', 'every', 'let']);

type ArgKind = 'nodes' | 'nodes1' | 'str' | 'str1' | 'num' | 'any1' | 'atom1' | 'ebv';

interface FnSig {
  min: number;
  max: number;
  args: ArgKind[];
  /** Result kind; 'arg0' = same numeric kind as the first argument. */
  ret: XKind | 'arg0';
  /** The function itself behaves differently in XPath 2.0. */
  differs?: string;
}

const F1: Record<string, FnSig> = {
  last: { min: 0, max: 0, args: [], ret: 'number' },
  position: { min: 0, max: 0, args: [], ret: 'number' },
  count: { min: 1, max: 1, args: ['nodes'], ret: 'number' },
  id: { min: 1, max: 1, args: ['ebv'], ret: 'nodes', differs: 'id() depends on DTD-declared IDs' },
  'local-name': { min: 0, max: 1, args: ['nodes1'], ret: 'string' },
  'namespace-uri': { min: 0, max: 1, args: ['nodes1'], ret: 'string' },
  name: { min: 0, max: 1, args: ['nodes1'], ret: 'string' },
  string: { min: 0, max: 1, args: ['any1'], ret: 'string' },
  concat: { min: 2, max: Infinity, args: ['atom1'], ret: 'string' },
  'starts-with': { min: 2, max: 2, args: ['str', 'str'], ret: 'boolean' },
  contains: { min: 2, max: 2, args: ['str', 'str'], ret: 'boolean' },
  'substring-before': { min: 2, max: 2, args: ['str', 'str'], ret: 'string' },
  'substring-after': { min: 2, max: 2, args: ['str', 'str'], ret: 'string' },
  substring: { min: 2, max: 3, args: ['str', 'num', 'num'], ret: 'string' },
  'string-length': { min: 0, max: 1, args: ['str'], ret: 'number' },
  'normalize-space': { min: 0, max: 1, args: ['str'], ret: 'string' },
  translate: { min: 3, max: 3, args: ['str', 'str1', 'str1'], ret: 'string' },
  boolean: { min: 1, max: 1, args: ['ebv'], ret: 'boolean' },
  not: { min: 1, max: 1, args: ['ebv'], ret: 'boolean' },
  true: { min: 0, max: 0, args: [], ret: 'boolean' },
  false: { min: 0, max: 0, args: [], ret: 'boolean' },
  lang: { min: 1, max: 1, args: ['str1'], ret: 'boolean' },
  number: { min: 0, max: 1, args: ['any1'], ret: 'double' },
  sum: {
    min: 1,
    max: 1,
    args: ['nodes'],
    ret: 'double',
    differs: 'sum() of untyped nodes may raise an error in XPath 2.0',
  },
  floor: { min: 1, max: 1, args: ['num'], ret: 'arg0' },
  ceiling: { min: 1, max: 1, args: ['num'], ret: 'arg0' },
  round: { min: 1, max: 1, args: ['num'], ret: 'arg0' },
};

const NODE_TYPES = new Set(['node', 'text', 'comment', 'processing-instruction']);
const XSLT_FUNCTIONS = new Set([
  'current',
  'key',
  'document',
  'format-number',
  'generate-id',
  'system-property',
  'element-available',
  'function-available',
  'unparsed-entity-uri',
  'unparsed-text',
  'regex-group',
]);

const isNumeric = (t: XType) => t.kind === 'number' || t.kind === 'double';
const single = (t: XType) => t.card !== 'many';

class Parser {
  private i = 0;
  diff: string | null = null;
  readonly variables: string[] = [];
  readonly prefixes = new Set<string>();
  usesCurrent = false;

  constructor(private readonly toks: Tok[]) {}

  private peek(off = 0): Tok | undefined {
    return this.toks[this.i + off];
  }
  private next(): Tok {
    const t = this.toks[this.i++];
    if (!t) throw new NotXPath1('an incomplete expression');
    return t;
  }
  private accept(kind: TokKind, value?: string): Tok | null {
    const t = this.peek();
    if (t && t.kind === kind && (value === undefined || t.value === value)) {
      this.i++;
      return t;
    }
    return null;
  }
  private expect(kind: TokKind): Tok {
    const t = this.peek();
    if (!t || t.kind !== kind) throw new NotXPath1(this.describeUnexpected(t));
    this.i++;
    return t;
  }
  private noteDiff(reason: string): void {
    if (!this.diff) this.diff = reason;
  }
  private notePrefix(qname: string): void {
    const colon = qname.indexOf(':');
    if (colon > 0) this.prefixes.add(qname.slice(0, colon));
  }

  describeUnexpected(t: Tok | undefined): string {
    if (!t) return 'an incomplete expression';
    if (t.kind === 'bad') return `XPath 2.0+ syntax (${t.value})`;
    if (t.kind === 'opname' && XPATH2_KEYWORDS.has(t.value))
      return `XPath 2.0 operator '${t.value}'`;
    if (t.kind === 'opname') return `'${t.value}' where an operator is expected`;
    if (t.kind === ',') return 'a sequence (XPath 2.0)';
    return `unexpected '${t.value}'`;
  }

  parseAll(): XType {
    const t = this.expr();
    if (this.i < this.toks.length) throw new NotXPath1(this.describeUnexpected(this.peek()));
    return t;
  }

  private expr(): XType {
    return this.orExpr();
  }

  private orExpr(): XType {
    let t = this.andExpr();
    while (this.accept('opname', 'or')) {
      this.andExpr();
      t = { kind: 'boolean', card: 'one' };
    }
    return t;
  }

  private andExpr(): XType {
    let t = this.equalityExpr();
    while (this.accept('opname', 'and')) {
      this.equalityExpr();
      t = { kind: 'boolean', card: 'one' };
    }
    return t;
  }

  private equalityExpr(): XType {
    let a = this.relationalExpr();
    for (;;) {
      const op = this.accept('=') ?? this.accept('!=');
      if (!op) return a;
      const b = this.relationalExpr();
      this.checkEquality(a, b, op.value);
      a = { kind: 'boolean', card: 'one' };
    }
  }

  private checkEquality(a: XType, b: XType, op: string): void {
    const k = [a.kind, b.kind].sort().join('/');
    const ok = new Set([
      'nodes/nodes',
      'nodes/string',
      'string/string',
      'boolean/boolean',
      'double/double',
      'double/number',
      'number/number',
    ]);
    if (!ok.has(k)) this.noteDiff(`'${op}' between ${a.kind} and ${b.kind} differs in XPath 2.0`);
  }

  private relationalExpr(): XType {
    let a = this.additiveExpr();
    for (;;) {
      const op = this.accept('<') ?? this.accept('<=') ?? this.accept('>') ?? this.accept('>=');
      if (!op) return a;
      const b = this.additiveExpr();
      if (!isNumeric(a) || !isNumeric(b))
        this.noteDiff(`'${op.value}' on non-numbers differs in XPath 2.0`);
      a = { kind: 'boolean', card: 'one' };
    }
  }

  private additiveExpr(): XType {
    let a = this.multiplicativeExpr();
    for (;;) {
      const op = this.accept('+') ?? this.accept('-');
      if (!op) return a;
      const b = this.multiplicativeExpr();
      a = this.arith(a, b, op.value);
    }
  }

  private multiplicativeExpr(): XType {
    let a = this.unaryExpr();
    for (;;) {
      const op = this.accept('mul') ?? this.accept('opname', 'div') ?? this.accept('opname', 'mod');
      if (!op) return a;
      const b = this.unaryExpr();
      if (
        (op.value === 'div' || op.value === 'mod') &&
        a.kind !== 'double' &&
        b.kind !== 'double'
      ) {
        this.noteDiff(`'${op.value}' on integers differs in XPath 2.0`);
      }
      a = this.arith(a, b, op.value);
    }
  }

  private arith(a: XType, b: XType, op: string): XType {
    if (!isNumeric(a) || !isNumeric(b))
      this.noteDiff(`'${op}' on non-numbers differs in XPath 2.0`);
    const kind: XKind =
      a.kind === 'double' || b.kind === 'double' || op === 'div' ? 'double' : 'number';
    return { kind, card: 'one' };
  }

  private unaryExpr(): XType {
    let neg = false;
    while (this.accept('-')) neg = true;
    const t = this.unionExpr();
    if (neg) {
      if (!isNumeric(t)) this.noteDiff("unary '-' on a non-number differs in XPath 2.0");
      return { kind: isNumeric(t) ? t.kind : 'double', card: 'one' };
    }
    return t;
  }

  private unionExpr(): XType {
    let t = this.pathExpr();
    while (this.accept('|')) {
      const b = this.pathExpr();
      if (t.kind !== 'nodes' || b.kind !== 'nodes') this.noteDiff("'|' on non-nodes");
      t = { kind: 'nodes', card: 'many' };
    }
    return t;
  }

  private pathExpr(): XType {
    const t = this.peek();
    if (!t) throw new NotXPath1('an incomplete expression');
    // FilterExpr starts: variable, '(', literal, number, function call (not a node type).
    if (
      t.kind === 'var' ||
      t.kind === '(' ||
      t.kind === 'str' ||
      t.kind === 'num' ||
      (t.kind === 'func' && !NODE_TYPES.has(t.value))
    ) {
      let ft = this.filterExpr();
      if (this.peek()?.kind === '/' || this.peek()?.kind === '//') {
        if (ft.kind !== 'nodes') this.noteDiff('a path step after a non-node value');
        this.next();
        this.relativePath();
        ft = { kind: 'nodes', card: 'many' };
      }
      return ft;
    }
    return this.locationPath();
  }

  private filterExpr(): XType {
    let t = this.primaryExpr();
    while (this.peek()?.kind === '[') {
      this.predicate();
      if (t.kind !== 'nodes') this.noteDiff('a predicate on a non-node value');
      t = { kind: t.kind, card: t.card === 'one' ? 'opt' : t.card };
    }
    return t;
  }

  private primaryExpr(): XType {
    const t = this.next();
    switch (t.kind) {
      case 'var':
        if (!this.variables.includes(t.value)) this.variables.push(t.value);
        this.notePrefix(t.value);
        this.noteDiff('uses a variable');
        return { kind: 'any', card: 'many' };
      case 'str':
        return { kind: 'string', card: 'one' };
      case 'num':
        return { kind: 'number', card: 'one' };
      case '(': {
        if (this.peek()?.kind === ')') throw new NotXPath1('an empty sequence () (XPath 2.0)');
        const inner = this.expr();
        if (this.peek()?.kind === ',') throw new NotXPath1('a sequence (XPath 2.0)');
        this.expect(')');
        return inner;
      }
      case 'func':
        return this.functionCall(t);
      default:
        throw new NotXPath1(this.describeUnexpected(t));
    }
  }

  private functionCall(t: Tok): XType {
    const name = t.value;
    if (XPATH2_EXPR_STARTERS.has(name)) throw new NotXPath1(`an XPath 2.0 '${name}' expression`);
    if (name === 'current') this.usesCurrent = true;
    if (name.includes(':')) {
      this.notePrefix(name);
      throw new NotXPath1(`function ${name}() (not in XPath 1.0)`);
    }
    const sig = F1[name];
    if (!sig) {
      throw new NotXPath1(
        XSLT_FUNCTIONS.has(name)
          ? `XSLT function ${name}()`
          : `function ${name}() (not in XPath 1.0)`,
      );
    }
    this.expect('(');
    const args: XType[] = [];
    if (!this.accept(')')) {
      for (;;) {
        args.push(this.expr());
        if (this.accept(')')) break;
        this.expect(',');
      }
    }
    if (args.length < sig.min || args.length > sig.max) {
      throw new NotXPath1(`${name}() with ${args.length} argument${args.length === 1 ? '' : 's'}`);
    }
    if (sig.differs) this.noteDiff(sig.differs);
    args.forEach((a, n) => this.checkArg(name, sig.args[Math.min(n, sig.args.length - 1)], a));
    if (name === 'string' && args[0]?.kind === 'double')
      this.noteDiff('string() of a double is formatted differently in XPath 2.0');
    if (name === 'concat' && args.some((a) => a.kind === 'double'))
      this.noteDiff('a double is formatted differently in XPath 2.0');
    const kind: XKind =
      sig.ret === 'arg0' ? (args[0]?.kind === 'double' ? 'double' : 'number') : sig.ret;
    return { kind, card: kind === 'nodes' ? 'many' : 'one' };
  }

  private checkArg(fn: string, kind: ArgKind, a: XType): void {
    const bad = (why: string) => this.noteDiff(`${fn}() ${why} in XPath 2.0`);
    switch (kind) {
      case 'nodes':
        if (a.kind !== 'nodes') bad('given a non-node argument behaves differently');
        break;
      case 'nodes1':
        if (a.kind !== 'nodes' || !single(a)) bad('given more than one node raises an error');
        break;
      case 'str':
        if (!(a.kind === 'string' || (a.kind === 'nodes' && single(a))))
          bad('needs a single string');
        break;
      case 'str1':
        if (!(a.kind === 'string' || (a.kind === 'nodes' && a.card === 'one')))
          bad('needs exactly one string');
        break;
      case 'num':
        if (!isNumeric(a)) bad('needs a number');
        break;
      case 'any1':
      case 'atom1':
        if (!single(a) || a.kind === 'any') bad('given more than one item raises an error');
        break;
      case 'ebv':
        break;
    }
  }

  private predicate(): void {
    this.expect('[');
    this.expr();
    this.expect(']');
  }

  private locationPath(): XType {
    const t = this.peek()!;
    if (t.kind === '/') {
      this.next();
      const n = this.peek();
      if (n && this.startsStep(n)) {
        this.relativePath();
        return { kind: 'nodes', card: 'many' };
      }
      return { kind: 'nodes', card: 'one' };
    }
    if (t.kind === '//') {
      this.next();
      this.relativePath();
      return { kind: 'nodes', card: 'many' };
    }
    return this.relativePath();
  }

  private startsStep(t: Tok): boolean {
    return (
      ['name', 'star', 'axis', '@', '.', '..'].includes(t.kind) ||
      (t.kind === 'func' && NODE_TYPES.has(t.value))
    );
  }

  private relativePath(): XType {
    let card = this.step();
    let steps = 1;
    while (this.peek()?.kind === '/' || this.peek()?.kind === '//') {
      this.next();
      this.step();
      steps++;
      card = 'many';
    }
    return { kind: 'nodes', card: steps === 1 ? card : 'many' };
  }

  /** Parse one step; returns its cardinality relative to one context node. */
  private step(): XCard {
    const t = this.next();
    if (t.kind === '.') return 'one';
    if (t.kind === '..') return 'opt';
    let axis = 'child';
    let nodeTest: Tok;
    if (t.kind === '@') {
      axis = 'attribute';
      nodeTest = this.next();
    } else if (t.kind === 'axis') {
      axis = t.value;
      const AXES = [
        'ancestor',
        'ancestor-or-self',
        'attribute',
        'child',
        'descendant',
        'descendant-or-self',
        'following',
        'following-sibling',
        'namespace',
        'parent',
        'preceding',
        'preceding-sibling',
        'self',
      ];
      if (!AXES.includes(axis)) throw new NotXPath1(`the axis '${axis}'`);
      if (axis === 'namespace') this.noteDiff('the namespace axis is not available in XPath 2.0');
      nodeTest = this.next();
    } else {
      nodeTest = t;
    }
    let nameTest = false;
    if (nodeTest.kind === 'name') {
      this.notePrefix(nodeTest.value);
      nameTest = !nodeTest.value.endsWith(':*');
    } else if (nodeTest.kind === 'star') {
      // wildcard
    } else if (nodeTest.kind === 'func' && NODE_TYPES.has(nodeTest.value)) {
      this.expect('(');
      if (nodeTest.value === 'processing-instruction') this.accept('str');
      this.expect(')');
    } else if (nodeTest.kind === 'func') {
      throw new NotXPath1(
        ['element', 'attribute', 'document-node', 'schema-element', 'schema-attribute'].includes(
          nodeTest.value,
        )
          ? `the XPath 2.0 kind test ${nodeTest.value}()`
          : `function ${nodeTest.value}() in a path step`,
      );
    } else {
      throw new NotXPath1(this.describeUnexpected(nodeTest));
    }
    while (this.peek()?.kind === '[') this.predicate();
    if ((axis === 'attribute' && nameTest) || axis === 'self' || axis === 'parent') return 'opt';
    return 'many';
  }
}

const cache = new Map<string, XPathAnalysis>();

/** Analyse an expression (memoized; expressions repeat across documents). */
export function analyzeXPath(expr: string): XPathAnalysis {
  const hit = cache.get(expr);
  if (hit) return hit;
  const toks = tokenizeXPath(expr);
  const p = new Parser(toks);
  let result: XPathAnalysis;
  try {
    if (toks.length === 0) throw new NotXPath1('an empty expression');
    const type = p.parseAll();
    result = {
      xpath1: true,
      type,
      sameIn2: p.diff === null,
      diffReason: p.diff ?? undefined,
      variables: p.variables,
      prefixes: [...p.prefixes],
      usesCurrent: p.usesCurrent,
    };
  } catch (err) {
    if (!(err instanceof NotXPath1)) throw err;
    // `for $x in …`, `some $x …`: name the construct, not the variable.
    const starter = toks.findIndex(
      (t, n) =>
        t.kind === 'name' && XPATH2_EXPR_STARTERS.has(t.value) && toks[n + 1]?.kind === 'var',
    );
    if (starter !== -1) err.message = `an XPath 2.0 '${toks[starter].value}' expression`;
    // Variables / prefixes / current() still matter for a non-1.0 expression.
    const variables: string[] = [];
    const prefixes = new Set<string>();
    let usesCurrent = false;
    toks.forEach((t, n) => {
      if (t.kind === 'var' && !variables.includes(t.value)) variables.push(t.value);
      if ((t.kind === 'name' || t.kind === 'func' || t.kind === 'var') && t.value.includes(':')) {
        prefixes.add(t.value.slice(0, t.value.indexOf(':')));
      }
      if (
        t.kind === 'func' &&
        t.value === 'current' &&
        toks[n + 1]?.kind === '(' &&
        toks[n + 2]?.kind === ')'
      )
        usesCurrent = true;
    });
    // Words that tokenized as names but are XPath 2.0 keywords (e.g. `for $x in`).
    for (const v of rescanVariables(expr)) if (!variables.includes(v)) variables.push(v);
    result = {
      xpath1: false,
      notXPath1Reason: `uses ${err.message}`,
      sameIn2: false,
      diffReason: 'not XPath 1.0',
      variables,
      prefixes: [...prefixes],
      usesCurrent,
    };
  }
  if (cache.size > 5000) cache.clear();
  cache.set(expr, result);
  return result;
}

/** `$name` references outside string literals (robust for XPath 2.0+ text). */
function rescanVariables(expr: string): string[] {
  const out: string[] = [];
  forEachVariable(expr, (name) => {
    if (!out.includes(name)) out.push(name);
    return undefined;
  });
  return out;
}

/**
 * Visit `$name` references outside string literals, in any XPath version.
 * The callback returns a replacement or undefined to keep the text.
 */
function forEachVariable(expr: string, visit: (name: string) => string | undefined): string {
  let out = '';
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '"' || c === "'") {
      // XPath 2.0 doubles a quote to escape it; scanning to the next quote
      // and continuing handles both forms.
      const close = expr.indexOf(c, i + 1);
      const end = close === -1 ? expr.length : close + 1;
      out += expr.slice(i, end);
      i = end;
      continue;
    }
    if (c === '(' && expr[i + 1] === ':') {
      // XPath 2.0 comment (: … :)
      const close = expr.indexOf(':)', i + 2);
      const end = close === -1 ? expr.length : close + 2;
      out += expr.slice(i, end);
      i = end;
      continue;
    }
    if (c === '$') {
      const j = skipWs(expr, i + 1);
      const a = readNCName(expr, j);
      if (a > j) {
        let end = a;
        if (expr[a] === ':' && expr[a + 1] !== ':') {
          const b = readNCName(expr, a + 1);
          if (b > a + 1) end = b;
        }
        const name = expr.slice(j, end);
        const rep = visit(name);
        out += rep ?? expr.slice(i, end);
        i = end;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** Variables referenced by an expression of any XPath version. */
export function variablesOf(expr: string): string[] {
  return rescanVariables(expr);
}

/** Write a JS value as an XPath 1.0 expression of the same type and value. */
export function xpath1Literal(value: string | number | boolean): string | null {
  if (typeof value === 'boolean') return value ? 'true()' : 'false()';
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return '(0 div 0)';
    if (value === Infinity) return '(1 div 0)';
    if (value === -Infinity) return '(-1 div 0)';
    if (Object.is(value, -0)) return '(-0)';
    const text = String(Math.abs(value));
    if (/e/i.test(text)) return null; // no exact XPath 1.0 spelling
    return value < 0 ? `(-${text})` : text;
  }
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `concat(${value
    .split("'")
    .map((part) => `'${part}'`)
    .join(`, "'", `)})`;
}

/** Replace `$name` references (outside literals) by the given expressions. */
export function substituteVariables(expr: string, values: ReadonlyMap<string, string>): string {
  return forEachVariable(expr, (name) => values.get(name));
}

/**
 * Replace XSLT's `current()` (outside literals) by a variable reference, so
 * fontoxpath can evaluate it: current() is the rule's context node.
 */
export function rewriteCurrent(expr: string, variable: string): string {
  let out = '';
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '"' || c === "'") {
      const close = expr.indexOf(c, i + 1);
      const end = close === -1 ? expr.length : close + 1;
      out += expr.slice(i, end);
      i = end;
      continue;
    }
    const m = /^current\s*\(\s*\)/.exec(expr.slice(i));
    if (m && (i === 0 || !(NC_CHAR.test(expr[i - 1]) || /[:$]/.test(expr[i - 1])))) {
      out += `$${variable}`;
      i += m[0].length;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}
