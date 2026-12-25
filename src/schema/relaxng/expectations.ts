/**
 * What the grammar expected at the place of an error, as complete lists
 * (v0.12.0, `DiagnosticData`). The engine's messages show a few names; this
 * reads all of them from the pattern the engine stood at.
 *
 * Kept out of the engine: the editor shows none of it, so only the library
 * (core/api.ts) and the embedding bridge install it
 * (`setExpectationReader(createExpectationReader)`).
 *
 * One reader serves one validation run. Results are cached per pattern, since
 * a document tends to repeat its mistakes at the same place of the grammar.
 */
import type { DiagnosticData } from '../../types/diagnostic';
import { nameClassContains, type NameClass, type Pattern } from './pattern';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/** The namespace declarations of the open elements, outermost first. */
export type NamespaceScope = readonly { ns: Map<string, string> | null }[];

export interface ExpectationReader {
  expectedElements(p: Pattern, scope: NamespaceScope): DiagnosticData;
  missingElements(p: Pattern, scope: NamespaceScope): DiagnosticData;
  /** `present`: the attributes already in the tag, as written. */
  expectedAttributes(p: Pattern, scope: NamespaceScope, present: string[]): DiagnosticData;
  missingAttributes(p: Pattern, scope: NamespaceScope): DiagnosticData;
  attributeValues(p: Pattern, ns: string, local: string): DiagnosticData;
  textValues(p: Pattern): DiagnosticData;
}

/** An expanded name; ns null = any namespace. */
interface Name {
  ns: string | null;
  local: string;
}

function namesOf(nc: NameClass, out: Name[] = []): Name[] {
  switch (nc.t) {
    case 'name':
      out.push(nc);
      break;
    case 'choice':
      namesOf(nc.a, out);
      namesOf(nc.b, out);
      break;
    case 'ns':
      out.push({ ns: nc.ns, local: '*' });
      break;
    default:
      out.push({ ns: null, local: '*' });
  }
  return out;
}

const keyOf = (n: Name) => `${n.ns === null ? '' : `{${n.ns}}`}${n.local}`;

function unique(names: Name[]): Name[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const key = keyOf(n);
    return !seen.has(key) && seen.add(key);
  });
}

/** Namespace → prefix, for the declarations in scope. */
interface Prefixes {
  key: string;
  element: Map<string, string>;
  attribute: Map<string, string>;
}

function prefixesIn(scope: NamespaceScope): Prefixes {
  const bindings = new Map<string, string>();
  for (const { ns } of scope) ns?.forEach((uri, prefix) => bindings.set(prefix, uri));
  // Unprefixed attributes are in no namespace, unprefixed elements in the default one.
  const attribute = new Map([
    [XML_NS, 'xml'],
    ['', ''],
  ]);
  bindings.forEach((uri, prefix) => {
    if (prefix !== '' && !attribute.has(uri)) attribute.set(uri, prefix);
  });
  const element = new Map(attribute);
  element.delete('');
  element.set(bindings.get('') ?? '', '');
  return { key: JSON.stringify([...bindings]), element, attribute };
}

function write(n: Name, prefixes: Map<string, string>): string {
  if (n.ns === null) return n.local;
  const prefix = prefixes.get(n.ns);
  // "p*" would read as a name: a wildcard always shows its namespace.
  if (prefix === undefined || n.local === '*') return `{${n.ns}}${n.local}`;
  return prefix === '' ? n.local : `${prefix}:${n.local}`;
}

export function createExpectationReader(): ExpectationReader {
  // ─── allowed next ───

  /** Every name of kind `kind` that can come first (elements) / be there (attributes). */
  const allowed = (root: Pattern, kind: 'element' | 'attribute'): Name[] => {
    const out: Name[] = [];
    const seen = new Set<number>();
    const walk = (p: Pattern) => {
      if (seen.has(p.id)) return;
      seen.add(p.id);
      switch (p.t) {
        case 'after':
          walk(p.a);
          break;
        case 'choice':
          p.alts.forEach(walk);
          break;
        case 'group':
          walk(p.a);
          if (kind === 'attribute' || p.a.nullable) walk(p.b);
          break;
        case 'interleave':
          walk(p.a);
          walk(p.b);
          break;
        case 'oneOrMore':
          walk(p.p);
          break;
        case 'element':
        case 'attribute':
          if (p.t === kind) namesOf(p.nc, out);
          break;
        default:
          break;
      }
    };
    walk(root);
    return unique(out);
  };

  // ─── still required ───

  const required = (root: Pattern, kind: 'element' | 'attribute'): Name[][] => {
    const memo = new Map<number, Name[][]>();
    const walk = (p: Pattern): Name[][] => {
      let r = memo.get(p.id);
      if (!r) memo.set(p.id, (r = compute(p)));
      return r;
    };
    const compute = (p: Pattern): Name[][] => {
      switch (p.t) {
        case 'after':
          return walk(p.a);
        case 'group': {
          const first = walk(p.a);
          // Of a sequence of elements only what comes next is certain.
          return kind === 'element' && first.length > 0 ? first : [...first, ...walk(p.b)];
        }
        case 'interleave':
          return [...walk(p.a), ...walk(p.b)];
        case 'oneOrMore':
          return walk(p.p);
        case 'choice': {
          // An alternative that needs none (empty, text) makes none certain.
          const alts = p.alts.map(walk);
          return alts.some((names) => names.length === 0) ? [] : [unique(alts.flat(2))];
        }
        case 'element':
        case 'attribute':
          return p.t === kind ? [unique(namesOf(p.nc))] : [];
        default:
          return [];
      }
    };
    const seen = new Set<string>();
    return walk(root).filter((names) => {
      const key = names.map(keyOf).join(' ');
      return !seen.has(key) && seen.add(key);
    });
  };

  // ─── values ───

  const values = (roots: Pattern[]): DiagnosticData => {
    const out = new Set<string>();
    let open = false;
    const seen = new Set<number>();
    const walk = (p: Pattern) => {
      if (seen.has(p.id)) return;
      seen.add(p.id);
      switch (p.t) {
        case 'value':
          out.add(p.value);
          break;
        case 'data':
        case 'text':
          open = true;
          break;
        case 'after':
          walk(p.a);
          break;
        case 'choice':
          p.alts.forEach(walk);
          break;
        case 'group':
        case 'interleave':
          walk(p.a);
          walk(p.b);
          break;
        case 'oneOrMore':
        case 'list':
          walk(p.p);
          break;
        default:
          break;
      }
    };
    roots.forEach(walk);
    if (out.size === 0) return {};
    return { allowedValues: [...out], ...(open ? { allowedValuesOpen: true } : {}) };
  };

  /** The declarations of one attribute below a start-tag pattern. */
  const declarations = (root: Pattern, ns: string, local: string): Pattern[] => {
    const out: Pattern[] = [];
    const seen = new Set<number>();
    const walk = (p: Pattern) => {
      if (seen.has(p.id)) return;
      seen.add(p.id);
      if (p.t === 'attribute') {
        if (nameClassContains(p.nc, ns, local)) out.push(p.p);
      } else if (p.t === 'choice') p.alts.forEach(walk);
      else if (p.t === 'group' || p.t === 'interleave') {
        walk(p.a);
        walk(p.b);
      } else if (p.t === 'after') walk(p.a);
      else if (p.t === 'oneOrMore') walk(p.p);
    };
    walk(root);
    return out;
  };

  // ─── cache ───

  const cache = new Map<string, unknown>();
  const cached = <T>(key: string, make: () => T): T => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key) as T;
  };
  const list = (p: Pattern, scope: NamespaceScope, kind: 'element' | 'attribute') => {
    const prefixes = prefixesIn(scope);
    return cached(`${kind} ${p.id} ${prefixes.key}`, () =>
      allowed(p, kind).map((n) => write(n, prefixes[kind])),
    );
  };
  const requirements = (p: Pattern, scope: NamespaceScope, kind: 'element' | 'attribute') => {
    const prefixes = prefixesIn(scope);
    return cached(`+${kind} ${p.id} ${prefixes.key}`, () =>
      required(p, kind).map((names) => names.map((n) => write(n, prefixes[kind]))),
    );
  };

  return {
    expectedElements: (p, scope) => ({ expectedElements: list(p, scope, 'element') }),
    missingElements: (p, scope) => ({ missingElements: requirements(p, scope, 'element') }),
    expectedAttributes: (p, scope, present) => ({
      expectedAttributes: list(p, scope, 'attribute').filter((n) => !present.includes(n)),
    }),
    missingAttributes: (p, scope) => ({ missingAttributes: requirements(p, scope, 'attribute') }),
    attributeValues: (p, ns, local) =>
      cached(`= ${p.id} {${ns}}${local}`, () => values(declarations(p, ns, local))),
    textValues: (p) => cached(`text ${p.id}`, () => values([p])),
  };
}
