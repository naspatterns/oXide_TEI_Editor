/**
 * RELAX NG pattern algebra (v0.4.0) — the data model of the grammar-based
 * validator. Implements the pattern forms and smart constructors of James
 * Clark's "An algorithm for RELAX NG validation"
 * (https://relaxng.org/jclark/derivative.html).
 *
 * Patterns are hash-consed by a PatternBuilder: structurally equal patterns
 * are the SAME object, so derivative results can be memoized on the pattern
 * itself and compared by identity. Choice is n-ary and kept as a sorted,
 * duplicate-free set, which keeps derivatives from growing without bound.
 */

// ─── Name classes ───────────────────────────────────────────────────────────

export type NameClass =
  | { t: 'name'; ns: string; local: string }
  | { t: 'any'; except: NameClass | null }
  | { t: 'ns'; ns: string; except: NameClass | null }
  | { t: 'choice'; a: NameClass; b: NameClass };

export function nameClassContains(nc: NameClass, ns: string, local: string): boolean {
  switch (nc.t) {
    case 'name':
      return nc.local === local && nc.ns === ns;
    case 'any':
      return !(nc.except && nameClassContains(nc.except, ns, local));
    case 'ns':
      return nc.ns === ns && !(nc.except && nameClassContains(nc.except, ns, local));
    case 'choice':
      return nameClassContains(nc.a, ns, local) || nameClassContains(nc.b, ns, local);
  }
}

/** Explicit names in a name class (wildcards contribute '*'). */
export function nameClassNames(nc: NameClass, out: string[] = []): string[] {
  switch (nc.t) {
    case 'name':
      if (!out.includes(nc.local)) out.push(nc.local);
      break;
    case 'choice':
      nameClassNames(nc.a, out);
      nameClassNames(nc.b, out);
      break;
    default:
      if (!out.includes('*')) out.push('*');
  }
  return out;
}

function nameClassKey(nc: NameClass): string {
  switch (nc.t) {
    case 'name':
      return `n{${nc.ns}}${nc.local}`;
    case 'any':
      return `a(${nc.except ? nameClassKey(nc.except) : ''})`;
    case 'ns':
      return `s{${nc.ns}}(${nc.except ? nameClassKey(nc.except) : ''})`;
    case 'choice':
      return `c(${nameClassKey(nc.a)}|${nameClassKey(nc.b)})`;
  }
}

// ─── Patterns ───────────────────────────────────────────────────────────────

export interface DataParam {
  name: string;
  value: string;
}

interface Memo {
  /** Unique, creation-ordered id (identity of the hash-consed pattern). */
  id: number;
  nullable: boolean;
  /** startTagOpenDeriv memo, by "{ns}local". */
  sto?: Map<string, Pattern>;
  /** …the lenient (error-recovery) variant. */
  stoR?: Map<string, Pattern>;
  /**
   * attributeDeriv memo, by "{ns}local" (+ "=mask" of the accepting
   * declarations when not all accept) — never by value (v0.6.1).
   */
  att?: Map<string, Pattern>;
  /** Attribute declarations matching "{ns}local" below this pattern. */
  attLeaves?: Map<string, Pattern[]>;
  stc?: Pattern;
  stcR?: Pattern;
  end?: Pattern;
  endR?: Pattern;
  mixed?: Pattern;
  dataPossible?: boolean;
  /** attributeIdKind memo, by "{ns}local". */
  idk?: Map<string, IdKind>;
  /** attributeUriKind memo, by "{ns}local" (v0.8.0). */
  urk?: Map<string, UriKind>;
}

/**
 * Is an attribute a URI reference (v0.8.0)? Read from the grammar, never
 * from the attribute's name:
 * - 'uri' — EVERY declaration of the attribute that can apply here has an
 *   xsd:anyURI value (facets allowed);
 * - 'uris' — every declaration is a whitespace-separated <list> of anyURI;
 * - 'none' — anything else (mixed declarations, other datatypes, choices
 *   with other values, unknown element).
 * Used only by the opt-in reference checks, never by validity.
 */
export type UriKind = 'uri' | 'uris' | 'none';

/**
 * DTD-compatibility ID-type of an attribute (v0.6.0):
 * - 'ID' | 'IDREF' | 'IDREFS' — EVERY declaration of the attribute that can
 *   apply here is exactly `<data type="…">` of that type: certain;
 * - 'maybeID' — some declarations say ID, others do not, or the ID <data>
 *   has a facet / sits in a choice, list, … (v0.6.1): the value may be an
 *   ID target for another validator, so it never counts as dangling, but a
 *   duplicate is not reported;
 * - 'none' — not ID-typed.
 */
export type IdKind = 'ID' | 'IDREF' | 'IDREFS' | 'maybeID' | 'none';

export type Pattern = Memo &
  (
    | { t: 'empty' }
    | { t: 'notAllowed' }
    | { t: 'text' }
    | { t: 'choice'; alts: Pattern[] }
    | { t: 'interleave'; a: Pattern; b: Pattern }
    | { t: 'group'; a: Pattern; b: Pattern }
    | { t: 'oneOrMore'; p: Pattern }
    | { t: 'list'; p: Pattern }
    | { t: 'data'; lib: string; type: string; params: DataParam[]; except: Pattern | null }
    | { t: 'value'; lib: string; type: string; value: string }
    | { t: 'attribute'; nc: NameClass; p: Pattern }
    | { t: 'element'; nc: NameClass; content: () => Pattern }
    | { t: 'after'; a: Pattern; b: Pattern }
  );

export type ElementPattern = Extract<Pattern, { t: 'element' }>;

export class PatternBuilder {
  private nextId = 0;
  private table = new Map<string, Pattern>();

  readonly empty: Pattern = { t: 'empty', id: this.nextId++, nullable: true };
  readonly notAllowed: Pattern = { t: 'notAllowed', id: this.nextId++, nullable: false };
  readonly text: Pattern = { t: 'text', id: this.nextId++, nullable: true };

  /** Number of distinct patterns created so far (memory guard). */
  get size(): number {
    return this.table.size;
  }

  private intern(key: string, make: (id: number) => Pattern): Pattern {
    let p = this.table.get(key);
    if (!p) {
      p = make(this.nextId++);
      this.table.set(key, p);
    }
    return p;
  }

  /** n-ary choice of any number of patterns (flattened, deduplicated). */
  choiceOf(parts: Pattern[]): Pattern {
    const seen = new Set<number>();
    const alts: Pattern[] = [];
    const add = (p: Pattern) => {
      if (p.t === 'notAllowed') return;
      if (p.t === 'choice') {
        for (const q of p.alts) add(q);
      } else if (!seen.has(p.id)) {
        seen.add(p.id);
        alts.push(p);
      }
    };
    for (const p of parts) add(p);
    if (alts.length === 0) return this.notAllowed;
    if (alts.length === 1) return alts[0];
    alts.sort((x, y) => x.id - y.id);
    const key = 'C' + alts.map((p) => p.id).join(',');
    return this.intern(key, (id) => ({
      t: 'choice',
      id,
      alts,
      nullable: alts.some((p) => p.nullable),
    }));
  }

  choice(a: Pattern, b: Pattern): Pattern {
    if (a === b || b.t === 'notAllowed') return a;
    if (a.t === 'notAllowed') return b;
    return this.choiceOf([a, b]);
  }

  group(a: Pattern, b: Pattern): Pattern {
    if (a.t === 'notAllowed' || b.t === 'notAllowed') return this.notAllowed;
    if (a.t === 'empty') return b;
    if (b.t === 'empty') return a;
    return this.intern(`G${a.id},${b.id}`, (id) => ({
      t: 'group',
      id,
      a,
      b,
      nullable: a.nullable && b.nullable,
    }));
  }

  interleave(a: Pattern, b: Pattern): Pattern {
    if (a.t === 'notAllowed' || b.t === 'notAllowed') return this.notAllowed;
    if (a.t === 'empty') return b;
    if (b.t === 'empty') return a;
    // Commutative: normalise the operand order.
    if (a.id > b.id) [a, b] = [b, a];
    return this.intern(`I${a.id},${b.id}`, (id) => ({
      t: 'interleave',
      id,
      a,
      b,
      nullable: a.nullable && b.nullable,
    }));
  }

  after(a: Pattern, b: Pattern): Pattern {
    if (a.t === 'notAllowed' || b.t === 'notAllowed') return this.notAllowed;
    return this.intern(`A${a.id},${b.id}`, (id) => ({ t: 'after', id, a, b, nullable: false }));
  }

  oneOrMore(p: Pattern): Pattern {
    if (p.t === 'notAllowed' || p.t === 'empty' || p.t === 'oneOrMore') return p;
    return this.intern(`O${p.id}`, (id) => ({ t: 'oneOrMore', id, p, nullable: p.nullable }));
  }

  optional(p: Pattern): Pattern {
    return this.choice(p, this.empty);
  }

  zeroOrMore(p: Pattern): Pattern {
    return this.optional(this.oneOrMore(p));
  }

  list(p: Pattern): Pattern {
    if (p.t === 'notAllowed') return p;
    return this.intern(`L${p.id}`, (id) => ({ t: 'list', id, p, nullable: false }));
  }

  attribute(nc: NameClass, p: Pattern): Pattern {
    if (p.t === 'notAllowed') return p;
    return this.intern(`@${nameClassKey(nc)}=${p.id}`, (id) => ({
      t: 'attribute',
      id,
      nc,
      p,
      nullable: false,
    }));
  }

  value(lib: string, type: string, value: string): Pattern {
    return this.intern(`V${lib}\u0000${type}\u0000${value}`, (id) => ({
      t: 'value',
      id,
      lib,
      type,
      value,
      nullable: false,
    }));
  }

  data(lib: string, type: string, params: DataParam[], except: Pattern | null): Pattern {
    const key = `D${lib}\u0000${type}\u0000${params.map((p) => `${p.name}=${p.value}`).join('\u0000')}\u0000${except ? except.id : ''}`;
    return this.intern(key, (id) => ({
      t: 'data',
      id,
      lib,
      type,
      params,
      except,
      nullable: false,
    }));
  }

  /** An element pattern is unique per declaration (never structurally merged). */
  element(nc: NameClass, content: () => Pattern): ElementPattern {
    let resolved: Pattern | null = null;
    return {
      t: 'element',
      id: this.nextId++,
      nc,
      nullable: false,
      content: () => (resolved ??= content()),
    };
  }
}
