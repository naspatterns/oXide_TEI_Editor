/**
 * Namespace-agnostic XPath rewriting shared by the Schematron engine and the
 * XPath search toolbar.
 *
 * TEI documents live in a default namespace, but users write prefix-less
 * XPath (`//div/head`) and quick prefix-less Schematron rules. In XPath 1.0 an
 * unprefixed name step never matches a namespaced element, so we rewrite each
 * unprefixed *element name step* to `*[local-name()='name']`.
 *
 * This is done with a small character scanner rather than a regex, because a
 * naive regex (the previous implementation) silently mangled real expressions:
 *   - it skipped `div`/`mod` unconditionally, but those are TEI element names
 *     (`<div>` is the core structural element) as well as XPath operators;
 *   - it rewrote name-looking words INSIDE string literals
 *     (`@rend = 'bold italic underline'`);
 *   - it left axis-qualified steps (`child::p`) and non-final path steps
 *     (`//div/head`) untouched.
 * The scanner tracks quote state, prefixes, axes, attribute/variable sigils,
 * function calls, and operator position so only genuine element name steps are
 * rewritten.
 */

// XML names are Unicode: `<lieu>`, `<사람>`, `<ὄνομα>` are all real element
// names, and an ASCII-only scanner silently skipped them (v0.7.0).
const NAME_START = /[\p{L}\p{Nl}_]/u;
const NAME_CHAR = /[\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}_.\-·]/u;
// Operator keywords recognised in operator position: XPath 1.0's four, plus
// XPath 2.0+'s (v0.7.0 — the same rewrite prepares expressions for the
// XPath 2.0 engine).
const KEYWORD_OPERATORS = new Set([
  'and',
  'or',
  'div',
  'mod',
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
  'then',
  'else',
  'return',
  'satisfies',
  'in',
  'otherwise',
]);
// `instance of T`, `treat as T`, `castable as T`, `cast as T`.
const TYPE_KEYWORDS = new Set(['instance', 'treat', 'castable', 'cast']);
// Expression keywords followed by a variable: `for $x`, `some $x`, `let $x`.
const BINDING_KEYWORDS = new Set(['for', 'some', 'every', 'let']);
// Axes whose node test names an attribute/namespace node, never an element.
const NON_ELEMENT_AXES = new Set(['attribute', 'namespace']);

function quoteLiteral(value: string): string {
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `concat('${value.split("'").join(`', "'", '`)}')`;
}

/**
 * Rewrite every unprefixed element name step in an XPath expression to a
 * `*[local-name()='name']` comparison — or, when `namespaceUri` is given, to
 * `*[local-name()='name' and namespace-uri()='uri']`, which is exactly what an
 * unprefixed name means under a default element namespace (XSLT 2.0's
 * xpath-default-namespace). Leaves untouched: string literals, numbers,
 * prefixed names (`tei:div`), attribute (`@n`, `attribute::n`) and variable
 * (`$x`) names, function/node-type calls (`not(...)`, `text()`), and operator
 * keywords (`and`/`or`/`div`/`mod`, XPath 2.0's `eq`, `to`, …) in operator
 * position.
 */
export function rewriteUnprefixedNamesToLocalName(expr: string, namespaceUri?: string): string {
  const out: string[] = [];
  const n = expr.length;
  let i = 0;
  // Whether the previous significant token produces a value (an operand). Used
  // to tell an operator keyword (`count(a) div count(b)`) from an element name
  // step (`//div`). `false` after openers/operators/axes/sigils.
  let prevIsOperand = false;
  // Whether the previous token was `@`, `$`, or a namespace prefix `:`, so the
  // upcoming name is an attribute/variable/local part and must be copied as-is.
  let copyNextName = false;
  // After `instance`/`cast`/…: the `of`/`as` keyword and the type name follow.
  let typeFollows = 0;

  const push = (s: string, operand: boolean, copyNext = false): void => {
    out.push(s);
    prevIsOperand = operand;
    copyNextName = copyNext;
  };
  const step = (name: string): string =>
    namespaceUri === undefined
      ? `*[local-name()='${name}']`
      : `*[local-name()='${name}' and namespace-uri()=${quoteLiteral(namespaceUri)}]`;

  while (i < n) {
    const c = expr[i];

    // Whitespace — passthrough, does not change token state.
    if (/\s/.test(c)) {
      out.push(c);
      i++;
      continue;
    }

    // XPath 2.0 comment `(: … :)` — copy verbatim.
    if (c === '(' && expr[i + 1] === ':') {
      const close = expr.indexOf(':)', i + 2);
      const end = close === -1 ? n : close + 2;
      out.push(expr.slice(i, end));
      i = end;
      continue;
    }

    // String literal — copy verbatim (never rewrite inside quotes).
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && expr[j] !== c) j++;
      out.push(expr.slice(i, Math.min(j + 1, n)));
      i = j + 1;
      prevIsOperand = true;
      copyNextName = false;
      continue;
    }

    // Number literal.
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(expr[i + 1] ?? ''))) {
      let j = i;
      while (j < n && /[0-9.]/.test(expr[j])) j++;
      if (/[eE]/.test(expr[j] ?? '')) {
        j++;
        if (/[+-]/.test(expr[j] ?? '')) j++;
        while (j < n && /[0-9]/.test(expr[j])) j++;
      }
      out.push(expr.slice(i, j));
      i = j;
      prevIsOperand = true;
      copyNextName = false;
      continue;
    }

    // '..' (parent) and '.' (self).
    if (c === '.') {
      out.push(expr[i + 1] === '.' ? '..' : '.');
      i += expr[i + 1] === '.' ? 2 : 1;
      prevIsOperand = true;
      copyNextName = false;
      continue;
    }

    // Attribute (`@`) and variable (`$`) sigils — the following name is copied.
    if (c === '@' || c === '$') {
      push(c, false, true);
      i++;
      continue;
    }

    // Axis separator `::` — the axis name before it was already emitted; the
    // node-test name after it is a real step and should be rewritten.
    if (c === ':' && expr[i + 1] === ':') {
      push('::', false, copyNextName);
      i += 2;
      continue;
    }

    // EQName `Q{uri}local` — already namespace-qualified.
    if (c === 'Q' && expr[i + 1] === '{') {
      const close = expr.indexOf('}', i + 2);
      let j = close === -1 ? n : close + 1;
      while (j < n && NAME_CHAR.test(expr[j])) j++;
      push(expr.slice(i, j), true, false);
      i = j;
      continue;
    }

    // Name token.
    if (NAME_START.test(c)) {
      let j = i + 1;
      while (j < n && NAME_CHAR.test(expr[j])) j++;
      const name = expr.slice(i, j);
      let k = j;
      while (k < n && /\s/.test(expr[k])) k++;
      const nextNonWs = expr[k] ?? '';

      // Axis name: `name::` — copy the axis verbatim; the node test after the
      // `::` is the real step and is rewritten on the next iteration, unless
      // the axis is attribute:: / namespace:: (those name other node kinds).
      if (expr[k] === ':' && expr[k + 1] === ':') {
        push(name, false, NON_ELEMENT_AXES.has(name));
        i = j;
        continue;
      }

      // Namespace prefix: `name:` (but not `name::`). Emit the prefix and copy
      // the local part next; the whole thing is an already-qualified name.
      if (expr[j] === ':' && expr[j + 1] !== ':' && expr[j + 1] !== '=') {
        out.push(name + ':');
        i = j + 1;
        prevIsOperand = false;
        copyNextName = true;
        typeFollows = 0;
        continue;
      }

      // Function or node-type test: `name(` — copy the function name as-is
      // (`name (: comment :)` is a name followed by a comment).
      if (nextNonWs === '(' && expr[k + 1] !== ':') {
        push(name, false, false);
        typeFollows = 0;
        i = j;
        continue;
      }

      // Attribute/variable/prefixed-local name — copy verbatim.
      if (copyNextName) {
        push(name, true, false);
        i = j;
        continue;
      }

      // `instance of xs:T` / `cast as T` / `treat as element()`.
      if (prevIsOperand && TYPE_KEYWORDS.has(name)) {
        push(name, false, false);
        typeFollows = 2;
        i = j;
        continue;
      }
      if (typeFollows > 0) {
        // `of` / `as`, then the type name: copy both.
        push(name, typeFollows === 1, false);
        typeFollows--;
        i = j;
        continue;
      }

      // `for $x`, `some $x`, `let $x` — a keyword, not a step.
      if (!prevIsOperand && BINDING_KEYWORDS.has(name) && nextNonWs === '$') {
        push(name, false, false);
        i = j;
        continue;
      }

      // Operator keyword in operand position (`a div b`, `x and y`, `a eq b`).
      if (KEYWORD_OPERATORS.has(name) && prevIsOperand) {
        push(name, false, false);
        i = j;
        continue;
      }

      // Genuine unprefixed element name step — rewrite.
      push(step(name), true, false);
      i = j;
      continue;
    }

    // Path separators and openers put us in step/operand-expecting position.
    if (c === '/' && expr[i + 1] === '/') {
      push('//', false, false);
      i += 2;
      continue;
    }
    if (c === '/' || c === '(' || c === '[' || c === ',' || c === '|' || c === '{') {
      push(c, false, false);
      i++;
      continue;
    }
    // Closers produce an operand.
    if (c === ')' || c === ']' || c === '}') {
      push(c, true, false);
      i++;
      continue;
    }
    // `*` — treat as an operand (wildcard / result), so a following div/mod
    // reads as an operator.
    if (c === '*') {
      push('*', true, false);
      i++;
      continue;
    }
    // Comparison / arithmetic / map operators.
    if (
      c === '=' ||
      c === '!' ||
      c === '<' ||
      c === '>' ||
      c === '+' ||
      c === '-' ||
      c === ':' ||
      c === '?'
    ) {
      push(c, false, false);
      i++;
      continue;
    }

    // Anything else — copy through unchanged.
    out.push(c);
    i++;
  }

  return out.join('');
}

/**
 * Split an XPath union expression on top-level `|` only (ignoring `|` inside
 * predicates `[...]`, parentheses, or string literals). Returns the branches
 * with surrounding whitespace trimmed. A non-union expression returns a single
 * element.
 */
export function splitTopLevelUnion(expr: string): string[] {
  const branches: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
    } else if (c === '[' || c === '(') {
      depth++;
    } else if (c === ']' || c === ')') {
      depth--;
    } else if (c === '|' && depth === 0) {
      branches.push(expr.slice(start, i).trim());
      start = i + 1;
    }
  }
  branches.push(expr.slice(start).trim());
  return branches;
}
