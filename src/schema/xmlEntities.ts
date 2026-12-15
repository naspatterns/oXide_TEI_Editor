/**
 * Entity references in a (well-formed) document (v0.6.1).
 *
 * A document may declare general entities in its DOCTYPE's internal subset
 * (`<!DOCTYPE TEI [<!ENTITY sp " ">]>`) and use them in text and attribute
 * values (`&sp;`). xmllint validates the EXPANDED document, so leaving `&sp;`
 * in place gave false errors ("text is not allowed", "invalid value", …).
 *
 * Only what can be expanded with certainty is: an internal entity whose
 * replacement text is plain text (no markup `<`, no further reference `&`).
 * Anything else — an undeclared entity (it may live in an external DTD), an
 * external (SYSTEM/PUBLIC) or unparsed entity, a subset that uses parameter
 * entities, markup or nested references in the replacement text — makes the
 * document UNRESOLVED: the caller then does not check it against the schema
 * at all (and says so) rather than guess.
 */

const PREDEFINED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Expand character references (`&#…;`) only. Unknown/invalid ones stay. */
function decodeCharRefs(s: string): string {
  if (!s.includes('&#')) return s;
  return s.replace(/&#(x[0-9a-fA-F]+|\d+);/g, (whole, body: string) => {
    const code = body[0] === 'x' ? parseInt(body.slice(1), 16) : parseInt(body, 10);
    try {
      return String.fromCodePoint(code);
    } catch {
      return whole;
    }
  });
}

export interface DocumentEntities {
  /**
   * Expand predefined, character and (simple) declared entity references.
   * `inAttribute`: white space in replacement text becomes a space
   * (attribute-value normalization). Sets `unresolved` when a reference
   * cannot be expanded with certainty (it is then left as written).
   */
  decode(s: string, inAttribute?: boolean): string;
  /** A reference could not be expanded (see above). */
  readonly unresolved: boolean;
  /** Names of the references that could not be expanded (for messages). */
  readonly unresolvedNames: string[];
}

/** Entity declarations of the internal subset (first declaration wins). */
function parseInternalSubset(subset: string): {
  entities: Map<string, string | null>;
  usesParameterEntities: boolean;
} {
  const entities = new Map<string, string | null>();
  let usesParameterEntities = false;
  // Comments and PIs may contain anything.
  const clean = subset.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\?[\s\S]*?\?>/g, ' ');
  const declRe = /<!ENTITY\s+(%\s+)?([^\s%;"'<>]+)\s+("([^"]*)"|'([^']*)'|[^>]*?)\s*>/g;
  let m: RegExpExecArray | null;
  while ((m = declRe.exec(clean)) !== null) {
    if (m[1]) continue; // a parameter entity: only a REFERENCE to one matters (below)
    const name = m[2];
    if (entities.has(name)) continue;
    const literal = m[4] ?? m[5];
    if (literal === undefined) {
      entities.set(name, null); // external / unparsed entity
      continue;
    }
    const replacement = decodeCharRefs(literal.replace(/\r\n?/g, '\n'));
    entities.set(name, /[<&%]/.test(replacement) || /%[^\s;]+;/.test(literal) ? null : replacement);
  }
  // A parameter-entity reference between declarations may bring in (or
  // shadow) declarations we cannot see.
  if (/%[^\s;"'<>]+;/.test(clean.replace(/"[^"]*"|'[^']*'/g, ''))) usesParameterEntities = true;
  return { entities, usesParameterEntities };
}

/** Find the DOCTYPE's internal subset (text between `[` and `]`), if any. */
function internalSubset(xml: string): string | null {
  const start = xml.search(/<!DOCTYPE\b/);
  if (start === -1) return null;
  let quote = '';
  for (let i = start + 9; i < xml.length; i++) {
    const c = xml[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '[') {
      const end = findSubsetEnd(xml, i + 1);
      return xml.slice(i + 1, end);
    } else if (c === '>') {
      return null;
    }
  }
  return null;
}

function findSubsetEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i++) {
    const c = xml[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      i = end === -1 ? xml.length : end + 2;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ']') {
      return i;
    }
  }
  return xml.length;
}

/** Entity handling for one document (see the module comment). */
export function documentEntities(xml: string): DocumentEntities {
  const subset = xml.includes('<!ENTITY') ? internalSubset(xml) : null;
  const { entities, usesParameterEntities } = subset
    ? parseInternalSubset(subset)
    : { entities: new Map<string, string | null>(), usesParameterEntities: false };
  const unresolvedNames: string[] = [];
  const state = {
    unresolved: false,
    decode(s: string, inAttribute = false): string {
      if (!s.includes('&')) return s;
      return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[^\s&;#<>"']+);/g, (whole, body: string) => {
        if (body[0] === '#') {
          const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
          try {
            return String.fromCodePoint(code);
          } catch {
            return whole;
          }
        }
        const predefined = PREDEFINED[body];
        if (predefined !== undefined) return predefined;
        const replacement = usesParameterEntities ? undefined : entities.get(body);
        if (typeof replacement === 'string') {
          return inAttribute ? replacement.replace(/[\t\n\r]/g, ' ') : replacement;
        }
        state.unresolved = true;
        if (!unresolvedNames.includes(body)) unresolvedNames.push(body);
        return whole;
      });
    },
    unresolvedNames,
  };
  return state;
}

/**
 * Does the document reference any entity other than the predefined ones and
 * character references? (Cheap test for the heuristic validator, which does
 * not expand entities.)
 */
export function hasDeclaredEntityReferences(xml: string): boolean {
  if (!xml.includes('&')) return false;
  const body = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, '');
  for (const m of body.matchAll(/&([^\s&;#<>"']+);/g)) {
    if (PREDEFINED[m[1]] === undefined) return true;
  }
  return false;
}

/** The notice a validator returns instead of diagnostics for such a document. */
export function unresolvedEntitiesMessage(
  names: string[],
  reason = 'cannot be expanded here (declared outside the document, or containing markup)',
): string {
  const shown = names
    .slice(0, 5)
    .map((n) => `&${n};`)
    .join(', ');
  return (
    `Limited checking: the entit${names.length === 1 ? 'y' : 'ies'} ${shown}${names.length > 5 ? ', …' : ''} ` +
    `${reason} — the document was checked for well-formedness only, not against the schema`
  );
}
