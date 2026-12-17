import type { ElementSpec, AttrSpec, ContentModel, ContentItem } from '../types/schema';

/**
 * Parse a RelaxNG (.rng) XML document and extract ElementSpec[] and AttrSpec[].
 *
 * RelaxNG uses a grammar-based approach:
 *   <element name="p">
 *     <ref name="macro.paraContent"/>
 *   </element>
 *
 * TEI's RNG files heavily use <define> and <ref> for modularity.
 * This parser resolves refs to build a flat element list.
 *
 * Phase 2: Now also extracts structured ContentModel for accurate validation.
 *
 * ACCURACY CONTRACT (see tests/accuracy/): everything extracted here feeds a
 * heuristic validator, so the extraction must never claim MORE than the
 * grammar says. In particular:
 *   - attribute patterns say nothing about child content and must not leak
 *     into the content model (an ODD-generated schema wraps every attribute in
 *     <optional>/<ref> — treating those as "empty content" produced one false
 *     "should be empty" error per attribute per element);
 *   - a value list is a CLOSED enumeration only when the grammar offers no
 *     other alternative (`choice(value…, data)` is TEI's "suggested values");
 *   - when child elements cannot be enumerated (name-class wildcards,
 *     unresolved refs) the element is marked `openContent`.
 */

const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
const TEI_NS = 'http://www.tei-c.org/ns/1.0';

// `visited` cuts cycles along the CURRENT path but is deleted on the way back
// out, so a define shared by two branches is re-expanded on each — a crafted
// grammar (Di references Di+1 twice) expands 2^depth times and freezes the tab,
// and a deep linear ref chain overflows the stack (audit #13). These bound the
// per-element ref resolution: past either limit a <ref> degrades to the same
// "unresolved" fallback it already uses for a missing define, so a hostile
// schema loads partially instead of hanging. Both limits are far above any
// legitimate schema, so real grammars resolve exactly as before.
const MAX_REF_DEPTH = 500; // max <ref> nesting along one path (stack safety)
const MAX_REF_STEPS = 200_000; // max <ref> resolutions per element (fan-out safety)

// Reset per element in extractElementSpec. Safe as module state because parseRng
// runs fully synchronously (no interleaved parses).
let refBudget = 0;

/** True (and consumes one budget step) when another <ref> may be resolved. */
function refBudgetAllows(visited: Set<string>): boolean {
  if (visited.size >= MAX_REF_DEPTH || refBudget <= 0) return false;
  refBudget--;
  return true;
}

interface DefineNode {
  name: string;
  node: Element;
}

const EMPTY_MODEL: ContentModel = { type: 'empty', minOccurs: 0, maxOccurs: 0 };

/**
 * Names declared by an RNG <element> pattern.
 *   <element name="p">                      → ['p']
 *   <element><name>p</name>…                → ['p']
 *   <element><choice><name>a</name><name>b</name></choice>… → ['a', 'b']
 * Returns null for a wildcard name class (<anyName/>, <nsName/>) — the set of
 * element names is then open-ended.
 */
function elementNames(el: Element): string[] | null {
  const attr = el.getAttribute('name');
  if (attr) return [attr.trim()];

  // The name class, when not given as an attribute, is the FIRST RNG child.
  let nameClass: Element | null = null;
  for (let i = 0; i < el.children.length; i++) {
    if (el.children[i].namespaceURI === RNG_NS) {
      nameClass = el.children[i];
      break;
    }
  }
  if (!nameClass) return null;

  const names: string[] = [];
  const collect = (nc: Element): boolean => {
    switch (nc.localName) {
      case 'name': {
        const text = nc.textContent?.trim();
        if (text) names.push(text.includes(':') ? text.slice(text.indexOf(':') + 1) : text);
        return true;
      }
      case 'choice': {
        for (let i = 0; i < nc.children.length; i++) {
          const c = nc.children[i];
          if (c.namespaceURI === RNG_NS && !collect(c)) return false;
        }
        return true;
      }
      default:
        return false; // anyName / nsName / anything else: wildcard
    }
  };
  return collect(nameClass) && names.length > 0 ? names : null;
}

/** True for RNG children that form an <element>'s name class, not its content. */
function isNameClassNode(el: Element): boolean {
  return el.localName === 'name' || el.localName === 'anyName' || el.localName === 'nsName';
}

export function parseRng(rngXml: string): ElementSpec[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rngXml, 'application/xml');

  const errorNode = doc.querySelector('parsererror');
  if (errorNode) {
    throw new Error(`RNG parse error: ${errorNode.textContent}`);
  }

  // Collect all <define> elements for ref resolution
  const defines = new Map<string, DefineNode>();
  const defineEls = doc.getElementsByTagNameNS(RNG_NS, 'define');
  for (let i = 0; i < defineEls.length; i++) {
    const el = defineEls[i];
    const name = el.getAttribute('name');
    if (name) {
      defines.set(name, { name, node: el });
    }
  }

  // Find all <element> declarations
  const elementEls = doc.getElementsByTagNameNS(RNG_NS, 'element');
  const elements: ElementSpec[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < elementEls.length; i++) {
    const el = elementEls[i];
    const names = elementNames(el);
    if (!names) continue;
    const ns = el.getAttribute('ns') || TEI_NS;
    for (const name of names) {
      if (seen.has(name)) continue;
      seen.add(name);
      elements.push(extractElementSpec(name, ns, el, defines, new Set()));
    }
  }

  return elements.sort((a, b) => a.name.localeCompare(b.name));
}

function extractElementSpec(
  name: string,
  ns: string,
  elementNode: Element,
  defines: Map<string, DefineNode>,
  visited: Set<string>,
): ElementSpec {
  refBudget = MAX_REF_STEPS; // fresh ref-resolution budget for this element
  const attributes = extractAttributes(elementNode, defines, visited);
  const content = scanContent(elementNode, defines);
  const documentation = extractDocumentation(elementNode);

  // Phase 2: Extract structured content model
  let contentModel = parseContentModel(elementNode, defines, new Set());

  if (content.open) {
    // Children cannot be enumerated — never claim the element is empty.
    if (contentModel?.type === 'empty') contentModel = undefined;
  } else if (content.children.length === 0 && !content.hasText) {
    // No element and no text pattern reachable: the element really is empty
    // (e.g. <lb/>: attribute refs + <empty/>).
    contentModel = EMPTY_MODEL;
  } else if (contentModel?.type === 'empty') {
    // Text-only content (<text/>, <data>) is not "empty".
    contentModel = content.hasText
      ? { type: 'text', minOccurs: 0, maxOccurs: Infinity }
      : undefined;
  }

  return {
    name,
    ns: ns !== TEI_NS ? ns : undefined,
    documentation,
    children: content.children,
    attributes,
    contentModel,
    childrenComplete: content.open ? undefined : true,
    openContent: content.open ? true : undefined,
  };
}

// ============================================================================
// Phase 2: Content Model Parsing
// ============================================================================

/** Content-bearing = not an attribute pattern, annotation, or name class. */
function contentChildrenOf(node: Element): Element[] {
  const out: Element[] = [];
  const isElement = node.localName === 'element';
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (child.namespaceURI !== RNG_NS) continue;
    const localName = child.localName;
    if (localName === 'attribute' || localName === 'documentation' || localName === 'desc')
      continue;
    if (isElement && isNameClassNode(child)) continue;
    out.push(child);
  }
  return out;
}

/** A model that constrains nothing about child elements (or is absent). */
function isNeutral(model: ContentModel | undefined): boolean {
  return !model || model.type === 'empty';
}

/**
 * Parse RNG content into a structured ContentModel.
 * Handles sequence, choice, interleave, and cardinality (zeroOrMore, oneOrMore, optional).
 *
 * Returns `undefined` when the pattern carries no child-content information
 * (e.g. it holds only <attribute>s). Only an explicit <empty/> yields 'empty';
 * whether an ELEMENT is empty is decided in extractElementSpec.
 */
function parseContentModel(
  node: Element,
  defines: Map<string, DefineNode>,
  visited: Set<string>,
): ContentModel | undefined {
  const contentChildren = contentChildrenOf(node);

  if (contentChildren.length === 0) {
    return undefined;
  }

  // If single child, parse it directly
  if (contentChildren.length === 1) {
    return parseContentNode(contentChildren[0], defines, visited);
  }

  // Multiple children default to sequence
  const items: ContentItem[] = [];
  for (const child of contentChildren) {
    const item = contentNodeToItem(child, defines, visited);
    if (item) items.push(item);
  }

  if (items.length === 0) return undefined;

  return {
    type: 'sequence',
    items,
    minOccurs: 1,
    maxOccurs: 1,
  };
}

/**
 * Parse a single RNG content node into a ContentModel.
 */
function parseContentNode(
  node: Element,
  defines: Map<string, DefineNode>,
  visited: Set<string>,
): ContentModel | undefined {
  const localName = node.localName;

  switch (localName) {
    case 'element': {
      const names = elementNames(node);
      if (!names) return undefined;
      return {
        type: 'element',
        items: names.map((n) => ({
          kind: 'element' as const,
          name: n,
          minOccurs: 1,
          maxOccurs: 1,
        })),
        minOccurs: 1,
        maxOccurs: 1,
      };
    }

    case 'text':
    case 'data':
    case 'value':
    case 'list':
      return { type: 'text', minOccurs: 0, maxOccurs: Infinity };

    case 'empty':
      return { type: 'empty', minOccurs: 0, maxOccurs: 0 };

    case 'choice':
    case 'interleave':
    case 'mixed':
    case 'group': {
      const items: ContentItem[] = [];
      for (const child of contentChildrenOf(node)) {
        const item = contentNodeToItem(child, defines, visited);
        if (item) items.push(item);
      }
      if (items.length === 0) return undefined;
      return {
        // <mixed> p </mixed> is shorthand for <interleave> <text/> p </interleave>
        type: (localName === 'mixed' ? 'interleave' : localName) as
          | 'choice'
          | 'interleave'
          | 'group',
        items,
        minOccurs: 1,
        maxOccurs: 1,
      };
    }

    case 'optional': {
      const inner = parseContentModel(node, defines, visited);
      if (inner) {
        return { ...inner, minOccurs: 0, maxOccurs: inner.maxOccurs === Infinity ? Infinity : 1 };
      }
      return undefined;
    }

    case 'zeroOrMore': {
      const inner = parseContentModel(node, defines, visited);
      if (inner) {
        return { ...inner, minOccurs: 0, maxOccurs: Infinity };
      }
      return undefined;
    }

    case 'oneOrMore': {
      const inner = parseContentModel(node, defines, visited);
      if (inner) {
        return { ...inner, minOccurs: 1, maxOccurs: Infinity };
      }
      return undefined;
    }

    case 'ref': {
      const refName = node.getAttribute('name');
      if (refName && !visited.has(refName) && refBudgetAllows(visited)) {
        const def = defines.get(refName);
        if (def) {
          visited.add(refName);
          const result = parseContentModel(def.node, defines, visited);
          visited.delete(refName);
          // A resolved define with no content (attribute class) is neutral.
          return result;
        }
      }
      // Unresolved ref - return as model reference
      return {
        type: 'group',
        items: refName ? [{ kind: 'model', name: refName, minOccurs: 1, maxOccurs: 1 }] : undefined,
        minOccurs: 1,
        maxOccurs: 1,
      };
    }

    default:
      return undefined;
  }
}

/**
 * Convert a content node to a ContentItem.
 * Returns undefined for patterns that carry no child-content information.
 */
function contentNodeToItem(
  node: Element,
  defines: Map<string, DefineNode>,
  visited: Set<string>,
): ContentItem | undefined {
  const localName = node.localName;

  switch (localName) {
    case 'element': {
      const names = elementNames(node);
      if (!names) return undefined;
      if (names.length === 1) {
        return { kind: 'element', name: names[0], minOccurs: 1, maxOccurs: 1 };
      }
      return {
        kind: 'group',
        content: {
          type: 'choice',
          items: names.map((n) => ({
            kind: 'element' as const,
            name: n,
            minOccurs: 1,
            maxOccurs: 1,
          })),
          minOccurs: 1,
          maxOccurs: 1,
        },
        minOccurs: 1,
        maxOccurs: 1,
      };
    }

    case 'text':
    case 'data':
    case 'value':
    case 'list':
      return { kind: 'text', minOccurs: 0, maxOccurs: Infinity };

    case 'ref': {
      const refName = node.getAttribute('name');
      if (refName && !visited.has(refName) && refBudgetAllows(visited)) {
        const def = defines.get(refName);
        if (def) {
          visited.add(refName);
          const content = parseContentModel(def.node, defines, visited);
          visited.delete(refName);
          // Resolved, but nothing content-bearing inside (attribute classes,
          // <empty/>-only defines): contributes nothing — NOT an unresolved ref.
          if (isNeutral(content)) return undefined;
          return {
            kind: 'group',
            content,
            minOccurs: content!.minOccurs,
            maxOccurs: content!.maxOccurs,
          };
        }
      }
      // Unresolved ref
      return refName ? { kind: 'model', name: refName, minOccurs: 1, maxOccurs: 1 } : undefined;
    }

    case 'optional': {
      const content = parseContentModel(node, defines, visited);
      if (isNeutral(content)) return undefined;
      return { kind: 'group', content, minOccurs: 0, maxOccurs: 1 };
    }

    case 'zeroOrMore': {
      const content = parseContentModel(node, defines, visited);
      if (isNeutral(content)) return undefined;
      return { kind: 'group', content, minOccurs: 0, maxOccurs: Infinity };
    }

    case 'oneOrMore': {
      const content = parseContentModel(node, defines, visited);
      if (isNeutral(content)) return undefined;
      return { kind: 'group', content, minOccurs: 1, maxOccurs: Infinity };
    }

    case 'choice':
    case 'interleave':
    case 'mixed':
    case 'group': {
      const content = parseContentNode(node, defines, visited);
      if (isNeutral(content)) return undefined;
      return { kind: 'group', content, minOccurs: 1, maxOccurs: 1 };
    }

    default:
      return undefined;
  }
}

// ============================================================================
// Attributes
// ============================================================================

interface ValueAnalysis {
  values: string[];
  /** Some alternative accepts values outside the list (data/text/unresolved). */
  open: boolean;
  /** The value is a whitespace-separated list of tokens (<list>). */
  tokenized: boolean;
}

/**
 * Analyze an <attribute>'s value pattern.
 *
 * The list is a CLOSED enumeration only when every alternative is a <value>.
 * TEI's "suggested values" (valList type="semi") compile to
 * `choice(value a, value b, data anyURI)` — still useful as completion
 * suggestions, but any other value is valid, so `open` is set.
 */
function analyzeAttributeValues(
  attrNode: Element,
  defines: Map<string, DefineNode>,
): ValueAnalysis {
  const result: ValueAnalysis = { values: [], open: false, tokenized: false };
  const seenDefines = new Set<string>();
  let sawPattern = false;

  const walk = (node: Element) => {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child.namespaceURI !== RNG_NS) continue; // a:documentation etc.
      switch (child.localName) {
        case 'name':
        case 'anyName':
        case 'nsName':
          break; // the attribute's name class
        case 'value': {
          sawPattern = true;
          const text = child.textContent?.trim();
          if (text && !result.values.includes(text)) result.values.push(text);
          break;
        }
        case 'list':
          sawPattern = true;
          result.tokenized = true;
          walk(child);
          break;
        case 'choice':
        case 'group':
        case 'interleave':
        case 'optional':
        case 'oneOrMore':
        case 'zeroOrMore':
          walk(child);
          break;
        case 'ref': {
          sawPattern = true;
          const refName = child.getAttribute('name');
          const def = refName ? defines.get(refName) : undefined;
          if (!def) {
            result.open = true;
          } else if (!seenDefines.has(def.name)) {
            seenDefines.add(def.name);
            walk(def.node);
          }
          break;
        }
        default:
          // data, text, empty, externalRef, … — anything that is not an
          // explicit value makes the set open.
          sawPattern = true;
          result.open = true;
      }
    }
  };

  walk(attrNode);
  // <attribute name="x"/> with no pattern means <text/>.
  if (!sawPattern) result.open = true;
  return result;
}

function sameValues(a: string[] | undefined, b: string[] | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.length === b.length && a.every((v) => b.includes(v));
}

function extractAttributes(
  node: Element,
  defines: Map<string, DefineNode>,
  visited: Set<string>,
): AttrSpec[] {
  const attrs: AttrSpec[] = [];
  const attrMap = new Map<string, number>(); // name -> index in attrs

  function walk(el: Element, required: boolean) {
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i];
      const localName = child.localName;
      const childNs = child.namespaceURI;

      if (childNs === RNG_NS && localName === 'attribute') {
        const attrName = child.getAttribute('name');
        if (attrName) {
          const analysis = analyzeAttributeValues(child, defines);
          const values = analysis.values.length > 0 ? analysis.values : undefined;
          const existingIdx = attrMap.get(attrName);
          if (existingIdx !== undefined) {
            const existing = attrs[existingIdx];
            // If this occurrence is required and existing was optional, upgrade to required
            if (required && !existing.required) {
              existing.required = true;
            }
            // Two different declarations of the same attribute are reachable
            // (alternatives). We cannot tell which applies, so the union is
            // offered as suggestions and the enumeration is no longer closed.
            if (
              !sameValues(existing.values, values) ||
              Boolean(existing.valuesOpen) !== analysis.open ||
              Boolean(existing.valuesTokenized) !== analysis.tokenized
            ) {
              const merged = [...(existing.values ?? [])];
              for (const v of values ?? []) if (!merged.includes(v)) merged.push(v);
              existing.values = merged.length > 0 ? merged : undefined;
              existing.valuesOpen = true;
            }
          } else {
            // New attribute
            attrMap.set(attrName, attrs.length);
            attrs.push({
              name: attrName,
              required,
              values,
              valuesOpen: values && analysis.open ? true : undefined,
              valuesTokenized: values && analysis.tokenized ? true : undefined,
              documentation: extractDocumentation(child),
            });
          }
        }
      } else if (childNs === RNG_NS && localName === 'optional') {
        walk(child, false);
      } else if (childNs === RNG_NS && localName === 'ref') {
        const refName = child.getAttribute('name');
        if (refName && !visited.has(refName) && refBudgetAllows(visited)) {
          const def = defines.get(refName);
          if (def) {
            visited.add(refName);
            walk(def.node, required);
            visited.delete(refName);
          }
        }
      } else if (
        childNs === RNG_NS &&
        (localName === 'group' ||
          localName === 'interleave' ||
          localName === 'choice' ||
          localName === 'zeroOrMore' ||
          localName === 'oneOrMore')
      ) {
        const isRequired = required && localName !== 'choice' && localName !== 'zeroOrMore';
        walk(child, isRequired);
      }
    }
  }

  walk(node, true);
  return attrs;
}

// ============================================================================
// Child elements
// ============================================================================

interface ContentScan {
  /** Sorted names of every element reachable as a direct child. */
  children: string[];
  /** Character data is allowed (text / data / value / list). */
  hasText: boolean;
  /** Children cannot be fully enumerated (wildcards, unresolved refs). */
  open: boolean;
}

/**
 * Collect what an <element> may directly contain: child element names,
 * whether text is allowed, and whether the set is open-ended.
 *
 * Each define is expanded at most once (we only collect sets, so re-expanding
 * a shared define adds nothing) — linear even on a grammar built to fan out.
 */
function scanContent(node: Element, defines: Map<string, DefineNode>): ContentScan {
  const children = new Set<string>();
  const seenDefines = new Set<string>();
  let hasText = false;
  let open = false;

  // Explicit stack instead of recursion: a deep linear <ref> chain must not
  // overflow the call stack (audit #13).
  const pending: Element[] = [node];
  let isRoot = true;

  while (pending.length > 0) {
    const el = pending.pop()!;
    const skipNameClass = isRoot && el.localName === 'element';
    isRoot = false;

    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i];
      if (child.namespaceURI !== RNG_NS) continue;
      const localName = child.localName;
      if (skipNameClass && isNameClassNode(child)) continue;

      switch (localName) {
        case 'attribute':
        case 'documentation':
        case 'desc':
        case 'empty':
        case 'notAllowed':
        case 'param':
          break;
        case 'element': {
          const names = elementNames(child);
          if (names) names.forEach((n) => children.add(n));
          else open = true; // wildcard child element
          break;
        }
        case 'text':
        case 'data':
        case 'value':
        case 'list':
          hasText = true;
          break;
        case 'mixed':
          hasText = true;
          pending.push(child);
          break;
        case 'ref': {
          const refName = child.getAttribute('name');
          const def = refName ? defines.get(refName) : undefined;
          if (!def) {
            open = true; // unresolved: we do not know what it allows
          } else if (!seenDefines.has(def.name)) {
            seenDefines.add(def.name);
            pending.push(def.node);
          }
          break;
        }
        case 'group':
        case 'interleave':
        case 'choice':
        case 'optional':
        case 'zeroOrMore':
        case 'oneOrMore':
          pending.push(child);
          break;
        default:
          // externalRef, parentRef, grammar, … — cannot be resolved here.
          open = true;
      }
    }
  }

  return { children: Array.from(children).sort(), hasText, open };
}

function extractDocumentation(node: Element): string | undefined {
  // TEI uses <a:documentation> or <desc>
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    if (child.localName === 'documentation' || child.localName === 'desc') {
      return child.textContent?.trim() || undefined;
    }
  }
  return undefined;
}
