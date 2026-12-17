import type { SchematronSchema } from '../schema/schematron';
import type { RngGrammar } from '../schema/relaxng';

// ============================================================================
// Content Model Types (Phase 2: Accurate Context Recognition)
// ============================================================================

/**
 * Represents a content model structure from RNG.
 * Supports sequence, choice, interleave with cardinality constraints.
 */
export interface ContentModel {
  /** Type of content model */
  type: 'sequence' | 'choice' | 'interleave' | 'group' | 'element' | 'text' | 'empty';
  /** Child items (for sequence/choice/interleave/group) */
  items?: ContentItem[];
  /** Minimum occurrences (0 = optional, 1+ = required) */
  minOccurs: number;
  /** Maximum occurrences (Infinity = unbounded) */
  maxOccurs: number;
}

/**
 * A single item within a content model.
 */
export interface ContentItem {
  /** What kind of content this is */
  kind: 'element' | 'text' | 'group' | 'model';
  /** Element name (for kind='element') or model class name (for kind='model') */
  name?: string;
  /** Nested content model (for kind='group') */
  content?: ContentModel;
  /** Minimum occurrences */
  minOccurs: number;
  /** Maximum occurrences */
  maxOccurs: number;
}

/**
 * Result of evaluating allowed children at a specific point.
 */
export interface AllowedChild {
  /** Element name */
  name: string;
  /** Whether this child is required (must appear) */
  required: boolean;
  /** How many more times this element can appear (-1 = unlimited) */
  remaining: number;
}

// ============================================================================
// Element and Attribute Types
// ============================================================================

/** Describes a TEI element from the schema */
export interface ElementSpec {
  name: string;
  /** Namespace URI (usually TEI or empty) */
  ns?: string;
  /** Human-readable documentation */
  documentation?: string;
  /** Allowed child element names (simple list, for backward compatibility) */
  children?: string[];
  /** Allowed attributes */
  attributes?: AttrSpec[];
  /** Structured content model (Phase 2: for accurate validation) */
  contentModel?: ContentModel;
  /** Content model type hint from P5 data */
  contentModelType?: 'sequence' | 'choice' | 'interleave' | 'mixed' | 'empty';
  /**
   * True when `children` is the COMPLETE set of allowed child elements (set by
   * the RNG parser). An empty `children` then really means "no child elements"
   * rather than "unknown", so the validator may flag any child.
   */
  childrenComplete?: boolean;
  /**
   * True when the schema allows child elements we cannot enumerate (name-class
   * wildcards such as <anyName/>, <externalRef>, unresolved <ref>s). The
   * validator must not report "not allowed inside" / "should be empty" here.
   */
  openContent?: boolean;
}

/** Describes an attribute from the schema */
export interface AttrSpec {
  name: string;
  /** Whether the attribute is required */
  required?: boolean;
  /** Enumerated values (closed list unless `valuesOpen`; also used as completion suggestions) */
  values?: string[];
  /**
   * True when `values` are only SUGGESTIONS: the schema also accepts other
   * values (TEI valList type="semi"/"open", i.e. RNG `choice(value…, data)`).
   * The validator must not flag a value outside the list.
   */
  valuesOpen?: boolean;
  /**
   * True when the attribute holds a whitespace-separated LIST of tokens
   * (RNG <list>), each of which must be one of `values`.
   */
  valuesTokenized?: boolean;
  /** Default value */
  defaultValue?: string;
  /** Human-readable documentation */
  documentation?: string;
  /** TEI datatype (e.g., teidata.pointer, teidata.temporal.w3c) */
  datatype?: string;
}

/** A validation error with position information */
export interface ValidationError {
  /** Error message */
  message: string;
  /** 1-based line number */
  line: number;
  /** 1-based column number */
  column: number;
  /** Severity: error or warning */
  severity: 'error' | 'warning';
  /** Optional end position for range highlighting */
  endLine?: number;
  endColumn?: number;
  /**
   * Not a problem in the document but a note about the check itself
   * (v0.6.1): 'truncated' — the validator stopped after its first 1,000
   * problems (this is the last entry); 'limited' — the document was NOT
   * checked against the schema (e.g. entities that cannot be expanded);
   * 'skipped' (v0.7.0) — Schematron checks that could not be evaluated on
   * this document (dynamic errors), one entry per reason; line 1.
   */
  notice?: 'truncated' | 'limited' | 'skipped';
  /**
   * An advisory warning that is not about validity (v0.8.0): 'reference' —
   * a same-document pointer that names no ID, or a URI that is certainly
   * malformed (opt-in reference checks). Never makes a document invalid and
   * never changes the checking level; listed with the other problems.
   */
  advisory?: 'reference';
  /** For a 'skipped' notice: how many checks it stands for. */
  checks?: number;
}

/** Schema information loaded by SchemaEngine */
export interface SchemaInfo {
  /** Schema identifier */
  id: string;
  /** Display name */
  name: string;
  /** All known elements */
  elements: ElementSpec[];
  /** Map from element name to its spec for fast lookup */
  elementMap: Map<string, ElementSpec>;
  /** Whether salve grammar is available for dynamic validation */
  hasSalveGrammar: boolean;
  /**
   * The compiled RELAX NG grammar. When present the document is validated
   * against the real grammar (order, repetition, required content, datatypes);
   * `elements` then only feeds completion and documentation. Absent when the
   * schema could not be compiled — validation falls back to the heuristics.
   */
  grammar?: RngGrammar;
  /**
   * Built-in schemas only: the official grammar SHOULD be there but could not
   * be loaded (e.g. its lazy chunk failed to download) — the message. The
   * schema then validates with the weaker heuristic checks until a retry
   * (`ensureSchema(id)`) loads the grammar. Never set for a custom schema
   * whose grammar is unsupported by design (that one is simply `grammar`-less).
   */
  grammarLoadError?: string;
  /** File the schema was loaded from (custom schemas only). */
  sourceFileName?: string;
  /** Workspace path of that file, when it was loaded from the open folder (v0.6.3). */
  workspacePath?: string;
  /**
   * Fingerprint of the source files (custom schemas only, v0.6.3 —
   * `schemaSourceFingerprint`): a stored copy is replaced by a workspace file
   * of the same name only when their contents differ.
   */
  sourceFingerprint?: string;
  /** Number of files a multi-file custom schema was assembled from (v0.6.0). */
  sourceFileCount?: number;
  /** Schematron rules embedded in the RELAX NG schema, if any. */
  embeddedRules?: SchematronSchema | null;
  /** User switched the embedded rules off for this schema. */
  embeddedRulesDisabled?: boolean;
  /** Non-fatal remarks from loading (shown as toasts; none are produced today). */
  loadWarnings?: string[];
}
