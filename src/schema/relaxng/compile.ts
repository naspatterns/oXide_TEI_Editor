/**
 * RELAX NG (XML syntax) → pattern graph.
 *
 * Interprets the schema DOM directly instead of running the spec's full
 * simplification: references are resolved lazily (an <element>'s content is
 * compiled the first time a document reaches it), which keeps loading a
 * 1 MB schema such as tei_all.rng cheap and handles recursive grammars.
 *
 * Multi-file schemas (<include>, <externalRef>) are flattened first by
 * ./includes.ts, through a resolver the caller supplies. Without one, such a
 * schema throws GrammarUnsupportedError — the caller then falls back to the
 * heuristic validator rather than validating against half a grammar.
 */

import { XSD_LIBRARY } from './datatypes';
import { parseErrorElement, parseXml } from '../platform';
import { flattenRng, hasExternalReferences, type RngResolver } from './includes';
import {
  PatternBuilder,
  type DataParam,
  type ElementPattern,
  type NameClass,
  type Pattern,
} from './pattern';

const RNG_NS = 'http://relaxng.org/ns/structure/1.0';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

export class GrammarUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GrammarUnsupportedError';
  }
}

export interface Grammar {
  builder: PatternBuilder;
  start: Pattern;
  /** Every element declaration with the given local name (error recovery). */
  elementsNamed: (local: string) => ElementPattern[];
}

class Scope {
  readonly defines = new Map<string, Element[]>();
  readonly starts: Element[] = [];
  private compiled = new Map<string, Pattern>();
  private inProgress = new Set<string>();

  constructor(readonly parent: Scope | null) {}

  ref(
    name: string,
    compile: (nodes: Element[], scope: Scope) => Pattern,
    notAllowed: Pattern,
  ): Pattern {
    const done = this.compiled.get(name);
    if (done) return done;
    const nodes = this.defines.get(name);
    if (!nodes) throw new GrammarUnsupportedError(`Reference to undefined pattern "${name}"`);
    // A reference cycle that does not pass through an <element> is illegal in
    // RELAX NG; it cannot match anything.
    if (this.inProgress.has(name)) return notAllowed;
    this.inProgress.add(name);
    try {
      const p = compile(nodes, this);
      this.compiled.set(name, p);
      return p;
    } finally {
      this.inProgress.delete(name);
    }
  }
}

function rngChildren(node: Element): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < node.children.length; i++) {
    if (node.children[i].namespaceURI === RNG_NS) out.push(node.children[i]);
  }
  return out;
}

function inherited(node: Element, attr: string): string | null {
  for (let n: Element | null = node; n; n = n.parentElement) {
    if (n.hasAttribute(attr)) return n.getAttribute(attr);
  }
  return null;
}

const isNameClassNode = (el: Element) =>
  el.localName === 'name' ||
  el.localName === 'anyName' ||
  el.localName === 'nsName' ||
  el.localName === 'choice';

export interface CompileOptions {
  /** Supplies the files referenced by <include>/<externalRef>. */
  resolve?: RngResolver;
  /** Path of the main file, the base for relative hrefs (default "schema.rng"). */
  path?: string;
}

/**
 * @throws GrammarUnsupportedError, or IncludeError (./includes) when a
 *   multi-file schema cannot be assembled.
 */
export function compileGrammar(source: string, options: CompileOptions = {}): Grammar {
  const rngXml =
    options.resolve && hasExternalReferences(source)
      ? flattenRng(source, options.path ?? 'schema.rng', options.resolve)
      : source;
  const doc = parseXml(rngXml);
  if (parseErrorElement(doc)) throw new GrammarUnsupportedError('Schema is not well-formed XML');
  const root = doc.documentElement;
  if (root.namespaceURI !== RNG_NS) throw new GrammarUnsupportedError('Not a RELAX NG 1.0 schema');

  if (
    doc.getElementsByTagNameNS(RNG_NS, 'include').length > 0 ||
    doc.getElementsByTagNameNS(RNG_NS, 'externalRef').length > 0
  ) {
    throw new GrammarUnsupportedError('Schema refers to other files (<include>/<externalRef>)');
  }

  const b = new PatternBuilder();
  const scopes = new Map<Element, Scope>();
  const elementPatterns = new Map<Element, ElementPattern>();
  const topScope = new Scope(null);

  /** Scope of a <grammar> node (its <define>/<start>, through <div>s). */
  const scopeOfGrammar = (grammar: Element, parent: Scope | null): Scope => {
    let scope = scopes.get(grammar);
    if (scope) return scope;
    scope = new Scope(parent);
    scopes.set(grammar, scope);
    const collect = (container: Element) => {
      for (const child of rngChildren(container)) {
        if (child.localName === 'define') {
          const name = child.getAttribute('name')?.trim();
          if (!name) continue;
          const list = scope!.defines.get(name);
          if (list) list.push(child);
          else scope!.defines.set(name, [child]);
        } else if (child.localName === 'start') {
          scope!.starts.push(child);
        } else if (child.localName === 'div') {
          collect(child);
        }
      }
    };
    collect(grammar);
    return scope;
  };

  /** Scope that applies at an arbitrary node (nearest enclosing <grammar>). */
  const scopeAt = (node: Element): Scope => {
    const chain: Element[] = [];
    for (let n: Element | null = node.parentElement; n; n = n.parentElement) {
      if (n.namespaceURI === RNG_NS && n.localName === 'grammar') chain.unshift(n);
    }
    let scope: Scope = topScope;
    for (const g of chain) scope = scopeOfGrammar(g, scope === topScope ? null : scope);
    return scope;
  };

  const resolveQName = (
    node: Element,
    qname: string,
    defaultNs: string,
  ): { ns: string; local: string } => {
    const colon = qname.indexOf(':');
    if (colon === -1) return { ns: defaultNs, local: qname };
    const prefix = qname.slice(0, colon);
    const ns = prefix === 'xml' ? XML_NS : (node.lookupNamespaceURI(prefix) ?? '');
    return { ns, local: qname.slice(colon + 1) };
  };

  const compileNameClass = (node: Element): NameClass => {
    switch (node.localName) {
      case 'name': {
        const { ns, local } = resolveQName(
          node,
          (node.textContent ?? '').trim(),
          inherited(node, 'ns') ?? '',
        );
        return { t: 'name', ns, local };
      }
      case 'anyName':
        return { t: 'any', except: compileExceptNames(node) };
      case 'nsName':
        return { t: 'ns', ns: inherited(node, 'ns') ?? '', except: compileExceptNames(node) };
      case 'choice': {
        const parts = rngChildren(node).map(compileNameClass);
        if (parts.length === 0) throw new GrammarUnsupportedError('Empty name-class <choice>');
        return parts.reduce((a, c) => ({ t: 'choice', a, b: c }));
      }
      default:
        throw new GrammarUnsupportedError(`Unexpected <${node.localName}> in a name class`);
    }
  };

  const compileExceptNames = (node: Element): NameClass | null => {
    const except = rngChildren(node).find((c) => c.localName === 'except');
    if (!except) return null;
    const parts = rngChildren(except).map(compileNameClass);
    return parts.length === 0 ? null : parts.reduce((a, c) => ({ t: 'choice', a, b: c }));
  };

  /** Name class + content children of an <element>/<attribute>. */
  const splitNamed = (
    node: Element,
    isAttribute: boolean,
  ): { nc: NameClass; content: Element[] } => {
    const children = rngChildren(node);
    const nameAttr = node.getAttribute('name');
    if (nameAttr !== null) {
      // An <attribute name="x"> without its own ns is in NO namespace.
      const defaultNs = isAttribute
        ? (node.getAttribute('ns') ?? '')
        : (inherited(node, 'ns') ?? '');
      const { ns, local } = resolveQName(node, nameAttr.trim(), defaultNs);
      return { nc: { t: 'name', ns, local }, content: children };
    }
    if (children.length === 0 || !isNameClassNode(children[0])) {
      throw new GrammarUnsupportedError(`<${node.localName}> without a name`);
    }
    return { nc: compileNameClass(children[0]), content: children.slice(1) };
  };

  const groupOf = (nodes: Element[], scope: Scope): Pattern =>
    nodes.map((n) => compilePattern(n, scope)).reduce((a, c) => b.group(a, c), b.empty);

  const compileDefine = (nodes: Element[], scope: Scope): Pattern => {
    const parts = nodes.map((n) => groupOf(rngChildren(n), scope));
    if (parts.length === 1) return parts[0];
    const combine = nodes.map((n) => n.getAttribute('combine')).find((c) => c) ?? 'choice';
    return combine === 'interleave'
      ? parts.reduce((a, c) => b.interleave(a, c))
      : b.choiceOf(parts);
  };

  const elementPattern = (node: Element, scope: Scope): ElementPattern => {
    let p = elementPatterns.get(node);
    if (!p) {
      const { nc, content } = splitNamed(node, false);
      p = b.element(nc, () => groupOf(content, scope));
      elementPatterns.set(node, p);
    }
    return p;
  };

  const startOf = (scope: Scope): Pattern => {
    if (scope.starts.length === 0) throw new GrammarUnsupportedError('Grammar has no <start>');
    return compileDefine(scope.starts, scope);
  };

  function compilePattern(node: Element, scope: Scope): Pattern {
    const children = () => rngChildren(node);
    switch (node.localName) {
      case 'element':
        return elementPattern(node, scope);
      case 'attribute': {
        const { nc, content } = splitNamed(node, true);
        return b.attribute(nc, content.length === 0 ? b.text : groupOf(content, scope));
      }
      case 'group':
      case 'div':
        return groupOf(children(), scope);
      case 'interleave':
        return children()
          .map((n) => compilePattern(n, scope))
          .reduce((a, c) => b.interleave(a, c), b.empty);
      case 'choice':
        return b.choiceOf(children().map((n) => compilePattern(n, scope)));
      case 'optional':
        return b.optional(groupOf(children(), scope));
      case 'zeroOrMore':
        return b.zeroOrMore(groupOf(children(), scope));
      case 'oneOrMore':
        return b.oneOrMore(groupOf(children(), scope));
      case 'list':
        return b.list(groupOf(children(), scope));
      case 'mixed':
        return b.interleave(groupOf(children(), scope), b.text);
      case 'ref': {
        const name = node.getAttribute('name')?.trim() ?? '';
        return scope.ref(name, compileDefine, b.notAllowed);
      }
      case 'parentRef': {
        if (!scope.parent)
          throw new GrammarUnsupportedError('<parentRef> outside a nested grammar');
        const name = node.getAttribute('name')?.trim() ?? '';
        return scope.parent.ref(name, compileDefine, b.notAllowed);
      }
      case 'empty':
        return b.empty;
      case 'text':
        return b.text;
      case 'notAllowed':
        return b.notAllowed;
      case 'value': {
        const type = node.getAttribute('type')?.trim();
        // Without @type the value is a token of the built-in library.
        const lib = type ? (inherited(node, 'datatypeLibrary') ?? '') : '';
        return b.value(lib, type ?? 'token', node.textContent ?? '');
      }
      case 'data': {
        const params: DataParam[] = [];
        let except: Pattern | null = null;
        for (const child of children()) {
          if (child.localName === 'param') {
            params.push({
              name: child.getAttribute('name')?.trim() ?? '',
              value: child.textContent ?? '',
            });
          } else if (child.localName === 'except') {
            except = b.choiceOf(rngChildren(child).map((n) => compilePattern(n, scope)));
          }
        }
        return b.data(
          inherited(node, 'datatypeLibrary') ?? '',
          node.getAttribute('type')?.trim() ?? 'token',
          params,
          except,
        );
      }
      case 'grammar':
        return startOf(scopeOfGrammar(node, scope === topScope ? null : scope));
      default:
        throw new GrammarUnsupportedError(`Unsupported RELAX NG construct <${node.localName}>`);
    }
  }

  const start =
    root.localName === 'grammar'
      ? startOf(scopeOfGrammar(root, null))
      : compilePattern(root, topScope);

  // Index of element declarations by local name — built on first use, since
  // it is only needed to keep validating below an element that was rejected.
  let byName: Map<string, ElementPattern[]> | null = null;
  const elementsNamed = (local: string): ElementPattern[] => {
    if (!byName) {
      byName = new Map();
      const nodes = doc.getElementsByTagNameNS(RNG_NS, 'element');
      for (let i = 0; i < nodes.length; i++) {
        let pattern: ElementPattern;
        try {
          pattern = elementPattern(nodes[i], scopeAt(nodes[i]));
        } catch {
          continue;
        }
        const names: string[] = [];
        collectNames(pattern.nc, names);
        for (const name of names) {
          const list = byName.get(name);
          if (list) list.push(pattern);
          else byName.set(name, [pattern]);
        }
      }
    }
    return byName.get(local) ?? [];
  };

  return { builder: b, start, elementsNamed };
}

function collectNames(nc: NameClass, out: string[]): void {
  if (nc.t === 'name') {
    if (!out.includes(nc.local)) out.push(nc.local);
  } else if (nc.t === 'choice') {
    collectNames(nc.a, out);
    collectNames(nc.b, out);
  }
}

export { XSD_LIBRARY };
