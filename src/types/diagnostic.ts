/**
 * What a diagnostic is about, as data (v0.12.0) — so a host app can write its
 * own explanation without parsing the English message. Everything is
 * optional and additive; the messages are unchanged. Reference with examples:
 * docs/diagnostics.md.
 */

/**
 * The kind of a diagnostic. Stable: a code keeps its meaning; new codes can
 * be added, so treat an unknown one like a missing one.
 */
export type DiagnosticCode =
  // the document is not well-formed XML
  | 'xml-syntax'
  | 'malformed-tag'
  | 'orphan-closing-tag'
  | 'unclosed-tag'
  // elements
  | 'unknown-element'
  | 'wrong-namespace'
  | 'element-not-allowed'
  | 'element-not-allowed-yet'
  | 'root-not-allowed'
  | 'incomplete-content'
  | 'element-conflict'
  | 'too-few-elements'
  | 'too-many-elements'
  // text
  | 'text-not-allowed'
  | 'invalid-text'
  // attributes
  | 'attribute-not-allowed'
  | 'invalid-attribute-value'
  | 'missing-attribute'
  // ids and references
  | 'duplicate-id'
  | 'dangling-idref'
  | 'dangling-pointer'
  | 'malformed-uri-escape'
  | 'multiple-fragments'
  // Schematron
  | 'schematron-assert'
  | 'schematron-report'
  // notes about the check itself
  | 'too-many-problems'
  | 'entities-not-expanded'
  | 'schematron-skipped'
  | 'schema-not-loaded'
  | 'file-unreadable';

/**
 * Names are written as in the document: with the prefix in scope at that
 * place (`p`, `tei:p`, `xml:id`), or `{namespace}name` when the document
 * declares no prefix for that namespace. `*` is any name, `{namespace}*` any
 * name of a namespace. Lists are complete, never cut off.
 */
export interface DiagnosticData {
  code?: DiagnosticCode;
  /**
   * The element the problem is about: the one that is misplaced, incomplete
   * or carries the attribute; for a text problem the one holding the text.
   */
  element?: string;
  /** The parent of `element`; absent for the document element. */
  parent?: string;
  /** For 'element-conflict': the element that excludes `element`. */
  otherElement?: string;
  attribute?: string;
  /** The offending attribute value, text, ID or reference, not shortened. */
  value?: string;
  /**
   * Elements the schema allows at this place ([]: none). At the basic level
   * (a schema without a grammar): allowed somewhere in the parent.
   */
  expectedElements?: readonly string[];
  /**
   * Elements that must still come, as far as that is certain. Each entry is
   * one requirement: one of its names must come. In a sequence only the next
   * requirement is listed.
   */
  missingElements?: readonly (readonly string[])[];
  /** Attributes the element may have here besides those it already has. */
  expectedAttributes?: readonly string[];
  /** Required attributes that are missing; entries as in `missingElements`. */
  missingAttributes?: readonly (readonly string[])[];
  /**
   * The values the schema lists by name ('' = empty); for a list-valued
   * attribute, the allowed tokens. Absent when it lists none.
   */
  allowedValues?: readonly string[];
  /** The schema also accepts values that are not listed (by a datatype). */
  allowedValuesOpen?: boolean;
}
