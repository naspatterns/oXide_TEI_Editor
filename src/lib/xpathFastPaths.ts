/**
 * Faster paths for the `xpath` package on jsdom (v0.10.1). Same results.
 *
 * With TEI's embedded Schematron rules a 20,000-paragraph document took
 * ~4 s more than grammar-only, almost all inside the `xpath` package
 * reading jsdom:
 * - Sorting. The package keeps a node-set as an unsorted array and sorts it
 *   on demand (`toArray`, `first`, and before every predicate) by inserting
 *   the nodes one by one into an AVL tree compared with
 *   `compareDocumentPosition` — which jsdom answers by building ancestor
 *   arrays and sibling indexes on every call — and `add` drops duplicates
 *   with a linear scan (O(n²) for a set of n nodes).
 * - The attribute axis. Every `@x` reads `element.attributes`, a Proxy in
 *   jsdom, through `length` and `item(k)`: each read goes through the
 *   Proxy's traps. `//tei:*[@x]`-style rule contexts do that for every
 *   element of the document, once per rule.
 *
 * For documents the Node platform registers (`trackDocument`), one preorder
 * walk numbers every node — an element, then its attributes in attribute-list
 * order, then its children: what `compareDocumentPosition` gives in jsdom —
 * and keeps each element's attribute list. Node-sets of those documents are
 * sorted by the numbers, `add` uses a Set, and the attribute axis reads the
 * kept list. The walk is redone after any change to the document: a
 * MutationObserver on it is drained (`takeRecords`) before each use, so
 * nothing is ever read stale.
 *
 * The package's own code still runs whenever this module could answer
 * differently:
 * - a node-set with a node not numbered in the first node's document
 *   (another document, a detached node, the package's namespace nodes) —
 *   the package has its own rules there (disconnected nodes compare
 *   "after", which depends on insertion order);
 * - a node-set with an element and one of its own attributes: jsdom's
 *   `compareDocumentPosition` answers 0 for that pair (it skips the DOM
 *   spec's attribute steps), so the AVL tree takes them for one node and
 *   drops one — reproduced by falling back, not by hand;
 * - every axis but `attribute`, and the attribute axis of a node that is
 *   not a numbered element.
 * The package's prototype methods are replaced once per process; any other
 * user of the package gets the same answers (faster only for tracked
 * documents). If a future version of the package does not have the shape
 * expected here, nothing is replaced.
 */
import xpath from 'xpath';

interface XNodeSetLike {
  nodes: Node[];
  tree: unknown;
  size: number;
  __oxideSeen?: Set<Node>;
  __oxideSeenFor?: Node[];
  toArray(): Node[];
  first(): Node | null;
  add(n: Node): void;
}

interface StepLike {
  axis: number;
  nodeTest: { matches(n: Node, xpc: unknown): boolean };
}

type ApplyStep = (step: StepLike, xpc: { contextNode: Node }, node: Node) => Node[];

interface PackageParts {
  proto: XNodeSetLike;
  PathExpr: { applyStep: ApplyStep };
  attributeAxis: number;
}

interface Tables {
  /** Document order: node → number. */
  order: Map<Node, number>;
  /** Each element's attributes, as `element.attributes` lists them. */
  attributes: Map<Node, Attr[]>;
}

interface Entry {
  observer: MutationObserver;
  tables: Tables | null;
}

type MutationObserverCtor = new (callback: MutationCallback) => MutationObserver;

const ATTRIBUTE_NODE = 2;
const DOCUMENT_NODE = 9;

const tracked = new WeakMap<Document, Entry>();

/**
 * Let the patched package use the fast paths for nodes of `doc`.
 * `Observer` is the MutationObserver of the jsdom window that made `doc`.
 */
export function trackDocument(doc: Document, Observer: MutationObserverCtor): void {
  if (tracked.has(doc)) return;
  const entry: Entry = { observer: null as unknown as MutationObserver, tables: null };
  try {
    entry.observer = new Observer(() => {
      entry.tables = null;
    });
    entry.observer.observe(doc, { childList: true, subtree: true, attributes: true });
  } catch {
    return; // not a document this window can observe: the package handles it
  }
  tracked.set(doc, entry);
}

/** One preorder walk: document order (attributes after their element) + attribute lists. */
function buildTables(doc: Document): Tables {
  const order = new Map<Node, number>();
  const attributes = new Map<Node, Attr[]>();
  let n = 0;
  order.set(doc, n++);
  let node: Node | null = doc.firstChild;
  while (node) {
    order.set(node, n++);
    const nnm = (node as Element).attributes;
    if (nnm) {
      const list: Attr[] = [];
      for (let i = 0; i < nnm.length; i++) {
        const a = nnm.item(i) as Attr;
        list.push(a);
        order.set(a, n++);
      }
      attributes.set(node, list);
    }
    if (node.firstChild) {
      node = node.firstChild;
      continue;
    }
    while (node && !node.nextSibling) {
      node = node.parentNode;
      if (node === doc) node = null;
    }
    if (node) node = node.nextSibling;
  }
  return { order, attributes };
}

function tablesFor(node: Node): Tables | null {
  const doc = node.nodeType === DOCUMENT_NODE ? (node as Document) : node.ownerDocument;
  const entry = doc ? tracked.get(doc) : undefined;
  if (!entry || !doc) return null;
  if (entry.observer.takeRecords().length > 0) entry.tables = null;
  return (entry.tables ??= buildTables(doc));
}

/** The document-order numbers of `nodes`, or null when the package's sort must decide. */
function ordinalsOf(nodes: readonly Node[]): number[] | null {
  const tables = tablesFor(nodes[0]);
  if (!tables) return null;
  const ords = new Array<number>(nodes.length);
  let hasAttribute = false;
  for (let i = 0; i < nodes.length; i++) {
    const o = tables.order.get(nodes[i]);
    if (o === undefined) return null;
    ords[i] = o;
    if (nodes[i].nodeType === ATTRIBUTE_NODE) hasAttribute = true;
  }
  if (hasAttribute) {
    const members = new Set(nodes);
    for (const n of nodes) {
      if (n.nodeType !== ATTRIBUTE_NODE) continue;
      const owner = (n as Attr).ownerElement;
      if (owner && members.has(owner)) return null;
    }
  }
  return ords;
}

/** `nodes` in document order, or null to let the package sort. */
export function sortInDocumentOrder(nodes: readonly Node[]): Node[] | null {
  if (nodes.length < 2) return nodes.slice();
  const ords = ordinalsOf(nodes);
  if (!ords) return null;
  const idx = nodes.map((_, i) => i);
  idx.sort((a, b) => ords[a] - ords[b]);
  return idx.map((i) => nodes[i]);
}

function packageParts(): PackageParts | null {
  const x = xpath as unknown as {
    XNodeSet?: new () => XNodeSetLike;
    PathExpr?: { applyStep?: ApplyStep };
    Step?: { ATTRIBUTE?: number };
  };
  const proto = x.XNodeSet?.prototype;
  const PathExpr = x.PathExpr;
  const attributeAxis = x.Step?.ATTRIBUTE;
  if (
    !x.XNodeSet ||
    !proto ||
    typeof proto.toArray !== 'function' ||
    typeof proto.first !== 'function' ||
    typeof proto.add !== 'function' ||
    !Array.isArray(new x.XNodeSet().nodes) ||
    typeof PathExpr?.applyStep !== 'function' ||
    typeof attributeAxis !== 'number'
  )
    return null;
  return { proto, PathExpr: PathExpr as PackageParts['PathExpr'], attributeAxis };
}

interface Methods {
  toArray: XNodeSetLike['toArray'];
  first: XNodeSetLike['first'];
  add: XNodeSetLike['add'];
  applyStep: ApplyStep;
}

let originals: Methods | null = null;
let patched: Methods | null = null;

function setMethods(parts: PackageParts, m: Methods): void {
  parts.proto.toArray = m.toArray;
  parts.proto.first = m.first;
  parts.proto.add = m.add;
  parts.PathExpr.applyStep = m.applyStep;
}

/** Replace the package's methods (once). False: unknown package shape, nothing replaced. */
export function installXPathFastPaths(): boolean {
  if (patched) return true;
  const parts = packageParts();
  if (!parts) return false;
  const { proto, PathExpr, attributeAxis } = parts;
  const saved: Methods = {
    toArray: proto.toArray,
    first: proto.first,
    add: proto.add,
    applyStep: PathExpr.applyStep,
  };
  originals = saved;
  patched = {
    toArray(this: XNodeSetLike) {
      return sortInDocumentOrder(this.nodes) ?? saved.toArray.call(this);
    },
    first(this: XNodeSetLike) {
      const nodes = this.nodes;
      if (nodes.length < 2) return nodes[0] ?? null;
      const ords = ordinalsOf(nodes);
      if (!ords) return saved.first.call(this);
      let best = 0;
      for (let i = 1; i < ords.length; i++) if (ords[i] < ords[best]) best = i;
      return nodes[best];
    },
    add(this: XNodeSetLike, n: Node) {
      let seen = this.__oxideSeen;
      if (!seen || this.__oxideSeenFor !== this.nodes || seen.size !== this.nodes.length) {
        seen = new Set(this.nodes);
        this.__oxideSeen = seen;
        this.__oxideSeenFor = this.nodes;
      }
      if (seen.has(n)) return;
      seen.add(n);
      this.tree = null;
      this.nodes.push(n);
      this.size += 1;
    },
    applyStep(step, xpc, node) {
      if (step.axis === attributeAxis && node) {
        const list = tablesFor(node)?.attributes.get(node);
        if (list) {
          xpc.contextNode = node;
          const out: Node[] = [];
          for (const a of list) if (step.nodeTest.matches(a, xpc)) out.push(a);
          return out;
        }
      }
      return saved.applyStep.call(PathExpr, step, xpc, node);
    },
  };
  setMethods(parts, patched);
  return true;
}

/** Run `fn` with the package's own methods (tests compare both answers). */
export function withPackageMethods<T>(fn: () => T): T {
  const parts = packageParts();
  if (!originals || !patched || !parts) return fn();
  setMethods(parts, originals);
  try {
    return fn();
  } finally {
    setMethods(parts, patched);
  }
}
