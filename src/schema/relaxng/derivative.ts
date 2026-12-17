/**
 * Derivatives of RELAX NG patterns — James Clark's validation algorithm
 * (https://relaxng.org/jclark/derivative.html), memoized on the hash-consed
 * patterns.
 *
 * The functions taking `recover` have a lenient variant used only AFTER an
 * error was reported, to carry on validating the rest of the document:
 * - startTagOpen: a group may skip a required first part;
 * - startTagClose: missing required attributes are treated as present;
 * - endTag: incomplete content is treated as complete.
 */

import { datatypeAllows, datatypeEqual } from './datatypes';
import { XSD_LIBRARY } from './datatypes';
import {
  nameClassContains,
  nameClassNames,
  type IdKind,
  type Pattern,
  type UriKind,
  type PatternBuilder,
} from './pattern';

/** RELAX NG DTD Compatibility datatype library (also has ID/IDREF/IDREFS). */
const COMPAT_LIBRARY = 'http://relaxng.org/ns/compatibility/datatypes/1.0';
const ID_TYPES = new Set(['ID', 'IDREF', 'IDREFS']);

const isWhitespace = (s: string): boolean => /^[ \t\n\r]*$/.test(s);

export class Derivatives {
  constructor(private readonly b: PatternBuilder) {}

  // ─── start tag ────────────────────────────────────────────────────────────

  startTagOpen(p: Pattern, ns: string, local: string, recover = false): Pattern {
    const key = `{${ns}}${local}`;
    const memo = recover ? (p.stoR ??= new Map()) : (p.sto ??= new Map());
    let d = memo.get(key);
    if (!d) {
      d = this.computeStartTagOpen(p, ns, local, recover);
      memo.set(key, d);
    }
    return d;
  }

  private computeStartTagOpen(p: Pattern, ns: string, local: string, recover: boolean): Pattern {
    const b = this.b;
    switch (p.t) {
      case 'choice':
        return b.choiceOf(p.alts.map((q) => this.startTagOpen(q, ns, local, recover)));
      case 'element':
        return nameClassContains(p.nc, ns, local) ? b.after(p.content(), b.empty) : b.notAllowed;
      case 'interleave': {
        const { a, b: right } = p;
        return b.choice(
          this.applyAfter((x) => b.interleave(x, right), this.startTagOpen(a, ns, local, recover)),
          this.applyAfter((x) => b.interleave(a, x), this.startTagOpen(right, ns, local, recover)),
        );
      }
      case 'oneOrMore': {
        const rest = b.optional(p);
        return this.applyAfter((x) => b.group(x, rest), this.startTagOpen(p.p, ns, local, recover));
      }
      case 'group': {
        const { a, b: right } = p;
        const first = this.applyAfter(
          (x) => b.group(x, right),
          this.startTagOpen(a, ns, local, recover),
        );
        return a.nullable || recover
          ? b.choice(first, this.startTagOpen(right, ns, local, recover))
          : first;
      }
      case 'after': {
        const next = p.b;
        return this.applyAfter((x) => b.after(x, next), this.startTagOpen(p.a, ns, local, recover));
      }
      default:
        return b.notAllowed;
    }
  }

  private applyAfter(f: (p: Pattern) => Pattern, p: Pattern): Pattern {
    switch (p.t) {
      case 'after':
        return this.b.after(p.a, f(p.b));
      case 'choice':
        return this.b.choiceOf(p.alts.map((q) => this.applyAfter(f, q)));
      default:
        return this.b.notAllowed;
    }
  }

  /**
   * Derivative for one attribute. `value === null` asks "is an attribute of
   * this NAME possible at all?" (any value matches) — used to tell an
   * unknown attribute from a bad value.
   */
  attribute(p: Pattern, ns: string, local: string, value: string | null): Pattern {
    // v0.6.1: the derivative depends on the value ONLY through which of the
    // attribute declarations matching this name accept it. Memoizing per
    // distinct value (as before) grew without bound with the document — every
    // xml:id / @n / @target value added an entry at every node of the
    // attribute pattern (4,000 paragraphs ≈ +370 MB, 50,000 ran out of
    // memory). The memo key is now the name + the set of accepting
    // declarations, which the grammar bounds.
    const name = `{${ns}}${local}`;
    const leaves = this.attributeLeaves(p, ns, local);
    let key = name;
    let accepts: Set<Pattern> | null = null;
    if (value !== null && leaves.length > 0) {
      accepts = new Set();
      let mask = '';
      for (const leaf of leaves) {
        const ok = this.valueMatches((leaf as { p: Pattern }).p, value);
        if (ok) accepts.add(leaf);
        mask += ok ? '1' : '0';
      }
      if (accepts.size < leaves.length) key = `${name}=${mask}`;
      else accepts = null; // every declaration accepts: same as the name-only probe
    }
    const hit = p.att?.get(key);
    if (hit) return hit;
    const d = this.computeAttribute(p, ns, local, accepts, new Map());
    (p.att ??= new Map()).set(key, d);
    return d;
  }

  /** Attribute declarations under `p` whose name class contains the name. Memoized. */
  private attributeLeaves(p: Pattern, ns: string, local: string): Pattern[] {
    const name = `{${ns}}${local}`;
    const hit = p.attLeaves?.get(name);
    if (hit) return hit;
    const out = new Set<Pattern>();
    const seen = new Set<number>();
    const walk = (q: Pattern) => {
      if (seen.has(q.id)) return;
      seen.add(q.id);
      switch (q.t) {
        case 'after':
          walk(q.a);
          break;
        case 'choice':
          for (const r of q.alts) walk(r);
          break;
        case 'group':
        case 'interleave':
          walk(q.a);
          walk(q.b);
          break;
        case 'oneOrMore':
          walk(q.p);
          break;
        case 'attribute':
          if (nameClassContains(q.nc, ns, local)) out.add(q);
          break;
        default:
          break;
      }
    };
    walk(p);
    const leaves = [...out].sort((a, c) => a.id - c.id);
    (p.attLeaves ??= new Map()).set(name, leaves);
    return leaves;
  }

  /**
   * `accepts`: the matching declarations that accept the value; null = all of
   * them (also the name-only probe). `local` memo: per call, so it never
   * outlives the value.
   */
  private computeAttribute(
    p: Pattern,
    ns: string,
    local: string,
    accepts: Set<Pattern> | null,
    memo: Map<Pattern, Pattern>,
  ): Pattern {
    const hit = memo.get(p);
    if (hit) return hit;
    const b = this.b;
    const rec = (q: Pattern) => this.computeAttribute(q, ns, local, accepts, memo);
    let d: Pattern;
    switch (p.t) {
      case 'after':
        d = b.after(rec(p.a), p.b);
        break;
      case 'choice':
        d = b.choiceOf(p.alts.map(rec));
        break;
      case 'group':
        d = b.choice(b.group(rec(p.a), p.b), b.group(p.a, rec(p.b)));
        break;
      case 'interleave':
        d = b.choice(b.interleave(rec(p.a), p.b), b.interleave(p.a, rec(p.b)));
        break;
      case 'oneOrMore':
        d = b.group(rec(p.p), b.optional(p));
        break;
      case 'attribute':
        d =
          nameClassContains(p.nc, ns, local) && (accepts === null || accepts.has(p))
            ? b.empty
            : b.notAllowed;
        break;
      default:
        d = b.notAllowed;
    }
    memo.set(p, d);
    return d;
  }

  private valueMatches(p: Pattern, value: string): boolean {
    return (p.nullable && isWhitespace(value)) || this.text(p, value).nullable;
  }

  startTagClose(p: Pattern, recover = false): Pattern {
    const cached = recover ? p.stcR : p.stc;
    if (cached) return cached;
    const d = this.computeStartTagClose(p, recover);
    if (recover) p.stcR = d;
    else p.stc = d;
    return d;
  }

  private computeStartTagClose(p: Pattern, recover: boolean): Pattern {
    const b = this.b;
    switch (p.t) {
      case 'after':
        return b.after(this.startTagClose(p.a, recover), p.b);
      case 'choice':
        return b.choiceOf(p.alts.map((q) => this.startTagClose(q, recover)));
      case 'group':
        return b.group(this.startTagClose(p.a, recover), this.startTagClose(p.b, recover));
      case 'interleave':
        return b.interleave(this.startTagClose(p.a, recover), this.startTagClose(p.b, recover));
      case 'oneOrMore':
        return b.oneOrMore(this.startTagClose(p.p, recover));
      case 'attribute':
        return recover ? b.empty : b.notAllowed;
      default:
        return p;
    }
  }

  // ─── text ─────────────────────────────────────────────────────────────────

  /** Can a text node here be consumed by a <data>/<value>/<list> pattern? */
  dataPossible(p: Pattern): boolean {
    if (p.dataPossible !== undefined) return p.dataPossible;
    let r: boolean;
    switch (p.t) {
      case 'data':
      case 'value':
      case 'list':
        r = true;
        break;
      case 'after':
        r = this.dataPossible(p.a);
        break;
      case 'choice':
        r = p.alts.some((q) => this.dataPossible(q));
        break;
      case 'group':
        r = this.dataPossible(p.a) || (p.a.nullable && this.dataPossible(p.b));
        break;
      case 'interleave':
        r = this.dataPossible(p.a) || this.dataPossible(p.b);
        break;
      case 'oneOrMore':
        r = this.dataPossible(p.p);
        break;
      default:
        r = false;
    }
    p.dataPossible = r;
    return r;
  }

  /** Full text derivative (datatypes are consulted). Not memoized. */
  text(p: Pattern, s: string): Pattern {
    const b = this.b;
    switch (p.t) {
      case 'choice':
        return b.choiceOf(p.alts.map((q) => this.text(q, s)));
      case 'interleave':
        return b.choice(b.interleave(this.text(p.a, s), p.b), b.interleave(p.a, this.text(p.b, s)));
      case 'group': {
        const first = b.group(this.text(p.a, s), p.b);
        return p.a.nullable ? b.choice(first, this.text(p.b, s)) : first;
      }
      case 'after':
        return b.after(this.text(p.a, s), p.b);
      case 'oneOrMore':
        return b.group(this.text(p.p, s), b.optional(p));
      case 'text':
        return p;
      case 'value':
        return datatypeEqual(p.lib, p.type, p.value, s) ? b.empty : b.notAllowed;
      case 'data':
        return datatypeAllows(p.lib, p.type, p.params, s) &&
          !(p.except && this.text(p.except, s).nullable)
          ? b.empty
          : b.notAllowed;
      case 'list': {
        let q = p.p;
        for (const token of s.split(/[ \t\n\r]+/)) {
          if (token === '') continue;
          q = this.text(q, token);
          if (q.t === 'notAllowed') break;
        }
        return q.nullable ? b.empty : b.notAllowed;
      }
      default:
        return b.notAllowed;
    }
  }

  /** Text derivative where only <text/> can consume the text. Memoized. */
  mixedText(p: Pattern): Pattern {
    if (p.mixed) return p.mixed;
    const b = this.b;
    let d: Pattern;
    switch (p.t) {
      case 'choice':
        d = b.choiceOf(p.alts.map((q) => this.mixedText(q)));
        break;
      case 'interleave':
        d = b.choice(
          b.interleave(this.mixedText(p.a), p.b),
          b.interleave(p.a, this.mixedText(p.b)),
        );
        break;
      case 'group': {
        const first = b.group(this.mixedText(p.a), p.b);
        d = p.a.nullable ? b.choice(first, this.mixedText(p.b)) : first;
        break;
      }
      case 'after':
        d = b.after(this.mixedText(p.a), p.b);
        break;
      case 'oneOrMore':
        d = b.group(this.mixedText(p.p), b.optional(p));
        break;
      case 'text':
        d = p;
        break;
      default:
        d = b.notAllowed;
    }
    p.mixed = d;
    return d;
  }

  // ─── end tag ──────────────────────────────────────────────────────────────

  endTag(p: Pattern, recover = false): Pattern {
    const cached = recover ? p.endR : p.end;
    if (cached) return cached;
    const b = this.b;
    let d: Pattern;
    switch (p.t) {
      case 'choice':
        d = b.choiceOf(p.alts.map((q) => this.endTag(q, recover)));
        break;
      case 'after':
        d = p.a.nullable || recover ? p.b : b.notAllowed;
        break;
      default:
        d = b.notAllowed;
    }
    if (recover) p.endR = d;
    else p.end = d;
    return d;
  }

  // ─── what was expected (for messages) ─────────────────────────────────────

  /** Names of the elements that could start here. */
  expectedElements(p: Pattern, out: string[] = [], seen = new Set<number>()): string[] {
    if (seen.has(p.id) || out.length > 40) return out;
    seen.add(p.id);
    switch (p.t) {
      case 'after':
        this.expectedElements(p.a, out, seen);
        break;
      case 'choice':
        for (const q of p.alts) this.expectedElements(q, out, seen);
        break;
      case 'group':
        this.expectedElements(p.a, out, seen);
        if (p.a.nullable) this.expectedElements(p.b, out, seen);
        break;
      case 'interleave':
        this.expectedElements(p.a, out, seen);
        this.expectedElements(p.b, out, seen);
        break;
      case 'oneOrMore':
        this.expectedElements(p.p, out, seen);
        break;
      case 'element':
        nameClassNames(p.nc, out);
        break;
      default:
        break;
    }
    return out;
  }

  /** Elements that MUST still appear before the current element may end. */
  requiredElements(p: Pattern, out: string[] = []): string[] {
    switch (p.t) {
      case 'after':
        this.requiredElements(p.a, out);
        break;
      case 'group':
        this.requiredElements(p.a, out);
        if (out.length === 0) this.requiredElements(p.b, out);
        break;
      case 'interleave':
        this.requiredElements(p.a, out);
        this.requiredElements(p.b, out);
        break;
      case 'oneOrMore':
        this.requiredElements(p.p, out);
        break;
      case 'choice':
        if (!p.nullable) for (const q of p.alts) this.requiredElements(q, out);
        break;
      case 'element':
        nameClassNames(p.nc, out);
        break;
      default:
        break;
    }
    return out;
  }

  /** Names of attributes that are still required (start tag not closable). */
  requiredAttributes(p: Pattern, out: string[] = []): string[] {
    switch (p.t) {
      case 'after':
        this.requiredAttributes(p.a, out);
        break;
      case 'group':
      case 'interleave':
        this.requiredAttributes(p.a, out);
        this.requiredAttributes(p.b, out);
        break;
      case 'oneOrMore':
        this.requiredAttributes(p.p, out);
        break;
      case 'choice': {
        if (p.nullable) break;
        // Required "one of": show the alternatives together.
        const names: string[] = [];
        for (const q of p.alts) this.requiredAttributes(q, names);
        if (names.length > 0) out.push(names.join(' | '));
        break;
      }
      case 'attribute':
        nameClassNames(p.nc, out);
        break;
      default:
        break;
    }
    return out;
  }

  /**
   * ID-type of an attribute of this name here, from every attribute
   * declaration that can match it (see IdKind). Memoized.
   */
  attributeIdKind(p: Pattern, ns: string, local: string): IdKind {
    const key = `{${ns}}${local}`;
    const hit = p.idk?.get(key);
    if (hit) return hit;
    const kinds = new Set<string>();
    this.collectIdKinds(p, ns, local, kinds, new Set());
    let kind: IdKind = 'none';
    if (kinds.size === 1 && ID_TYPES.has([...kinds][0])) {
      kind = [...kinds][0] as IdKind;
    } else if (kinds.has('ID') || kinds.has('maybeID')) {
      kind = 'maybeID';
    }
    (p.idk ??= new Map()).set(key, kind);
    return kind;
  }

  private collectIdKinds(
    p: Pattern,
    ns: string,
    local: string,
    out: Set<string>,
    seen: Set<number>,
  ): void {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    switch (p.t) {
      case 'after':
        this.collectIdKinds(p.a, ns, local, out, seen);
        break;
      case 'choice':
        for (const q of p.alts) this.collectIdKinds(q, ns, local, out, seen);
        break;
      case 'group':
      case 'interleave':
        this.collectIdKinds(p.a, ns, local, out, seen);
        this.collectIdKinds(p.b, ns, local, out, seen);
        break;
      case 'oneOrMore':
        this.collectIdKinds(p.p, ns, local, out, seen);
        break;
      case 'attribute': {
        if (!nameClassContains(p.nc, ns, local)) break;
        const v = p.p;
        // DTD compatibility: an ID-typed attribute is a NAMED attribute whose
        // content is exactly one <data> of the type (no params, no except).
        const typed =
          p.nc.t === 'name' &&
          v.t === 'data' &&
          (v.lib === XSD_LIBRARY || v.lib === COMPAT_LIBRARY) &&
          ID_TYPES.has(v.type) &&
          v.params.length === 0 &&
          v.except === null;
        // v0.6.1: an ID <data> ANYWHERE else in the value (with a facet, in
        // a <choice>, …) still makes the value a possible ID target —
        // libxml2 registers it — so it is never a dangling-IDREF target.
        out.add(typed ? (v as { type: string }).type : this.hasIdData(v) ? 'maybeID' : 'other');
        break;
      }
      default:
        break;
    }
  }

  /**
   * URI-type of an attribute of this name here (see UriKind): from every
   * attribute declaration that can match it. Memoized. v0.8.0.
   */
  attributeUriKind(p: Pattern, ns: string, local: string): UriKind {
    const key = `{${ns}}${local}`;
    const hit = p.urk?.get(key);
    if (hit) return hit;
    const kinds = new Set<UriKind>();
    this.collectUriKinds(p, ns, local, kinds, new Set());
    const kind: UriKind = kinds.size === 1 ? [...kinds][0] : 'none';
    (p.urk ??= new Map()).set(key, kind);
    return kind;
  }

  private collectUriKinds(
    p: Pattern,
    ns: string,
    local: string,
    out: Set<UriKind>,
    seen: Set<number>,
  ): void {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    switch (p.t) {
      case 'after':
        this.collectUriKinds(p.a, ns, local, out, seen);
        break;
      case 'choice':
        for (const q of p.alts) this.collectUriKinds(q, ns, local, out, seen);
        break;
      case 'group':
      case 'interleave':
        this.collectUriKinds(p.a, ns, local, out, seen);
        this.collectUriKinds(p.b, ns, local, out, seen);
        break;
      case 'oneOrMore':
        this.collectUriKinds(p.p, ns, local, out, seen);
        break;
      case 'attribute':
        if (nameClassContains(p.nc, ns, local)) out.add(this.uriValueKind(p.p));
        break;
      default:
        break;
    }
  }

  /** 'uri' / 'uris' / 'none' for an attribute VALUE pattern. */
  private uriValueKind(v: Pattern): UriKind {
    const isUri = (q: Pattern) => q.t === 'data' && q.lib === XSD_LIBRARY && q.type === 'anyURI';
    if (isUri(v)) return 'uri';
    if (v.t === 'choice') {
      const kinds = new Set(v.alts.map((q) => this.uriValueKind(q)));
      return kinds.size === 1 ? [...kinds][0] : 'none';
    }
    if (v.t === 'list') {
      // Every token pattern in the list must be anyURI (and there is one).
      let leaves = 0;
      const allUri = (q: Pattern, seen: Set<number>): boolean => {
        if (seen.has(q.id)) return true;
        seen.add(q.id);
        switch (q.t) {
          case 'data':
            leaves++;
            return isUri(q);
          case 'empty':
            return true;
          case 'choice':
            return q.alts.every((r) => allUri(r, seen));
          case 'group':
          case 'interleave':
            return allUri(q.a, seen) && allUri(q.b, seen);
          case 'oneOrMore':
            return allUri(q.p, seen);
          default:
            return false;
        }
      };
      return allUri(v.p, new Set()) && leaves > 0 ? 'uris' : 'none';
    }
    return 'none';
  }

  /** Does an ID-typed <data> occur in this value pattern (not under except)? */
  private hasIdData(p: Pattern, seen = new Set<number>()): boolean {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    switch (p.t) {
      case 'data':
        return (p.lib === XSD_LIBRARY || p.lib === COMPAT_LIBRARY) && p.type === 'ID';
      case 'choice':
        return p.alts.some((q) => this.hasIdData(q, seen));
      case 'group':
      case 'interleave':
        return this.hasIdData(p.a, seen) || this.hasIdData(p.b, seen);
      case 'oneOrMore':
      case 'list':
        return this.hasIdData(p.p, seen);
      default:
        return false;
    }
  }

  /** Enumerated values an attribute of this name may take (for messages). */
  attributeValues(
    p: Pattern,
    ns: string,
    local: string,
    out: string[] = [],
    seen = new Set<number>(),
  ): string[] {
    if (seen.has(p.id)) return out;
    seen.add(p.id);
    switch (p.t) {
      case 'after':
        this.attributeValues(p.a, ns, local, out, seen);
        break;
      case 'choice':
        for (const q of p.alts) this.attributeValues(q, ns, local, out, seen);
        break;
      case 'group':
      case 'interleave':
        this.attributeValues(p.a, ns, local, out, seen);
        this.attributeValues(p.b, ns, local, out, seen);
        break;
      case 'oneOrMore':
        this.attributeValues(p.p, ns, local, out, seen);
        break;
      case 'attribute':
        if (nameClassContains(p.nc, ns, local)) this.collectValues(p.p, out, new Set());
        break;
      default:
        break;
    }
    return out;
  }

  private collectValues(p: Pattern, out: string[], seen: Set<number>): void {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    switch (p.t) {
      case 'value':
        if (!out.includes(p.value)) out.push(p.value);
        break;
      case 'choice':
        for (const q of p.alts) this.collectValues(q, out, seen);
        break;
      case 'group':
      case 'interleave':
        this.collectValues(p.a, out, seen);
        this.collectValues(p.b, out, seen);
        break;
      case 'oneOrMore':
      case 'list':
        this.collectValues(p.p, out, seen);
        break;
      default:
        break;
    }
  }
}
