/**
 * Schema query helpers.
 *
 * Callers (editor, completion, validator) should ask schema questions through
 * these functions instead of reaching into `schema.elementMap` directly. This
 * keeps the physical representation of a schema an implementation detail of
 * this package — future changes (lazy loading, indexed attribute lookup,
 * namespace awareness) only touch this file.
 */

import type { AttrSpec, ElementSpec, SchemaInfo } from '../types/schema';
import type { SchematronSchema } from './schematron';

/** Look up the spec for an element by name. Returns `undefined` if unknown. */
export function getElement(
  schema: SchemaInfo | null | undefined,
  name: string,
): ElementSpec | undefined {
  return schema?.elementMap.get(name);
}

/** Whether the schema defines an element with the given name. */
export function hasElement(schema: SchemaInfo | null | undefined, name: string): boolean {
  return schema?.elementMap.has(name) ?? false;
}

/** All attributes declared for an element. Empty array if unknown element. */
export function getAttributes(
  schema: SchemaInfo | null | undefined,
  elementName: string,
): AttrSpec[] {
  return getElement(schema, elementName)?.attributes ?? [];
}

/** Only required attributes for an element. */
export function getRequiredAttributes(
  schema: SchemaInfo | null | undefined,
  elementName: string,
): AttrSpec[] {
  return getAttributes(schema, elementName).filter((a) => a.required);
}

/** Look up a single attribute spec on a given element. */
export function getAttribute(
  schema: SchemaInfo | null | undefined,
  elementName: string,
  attrName: string,
): AttrSpec | undefined {
  return getAttributes(schema, elementName).find((a) => a.name === attrName);
}

/**
 * Allowed child element names for an element (from the simple `children` list,
 * not the structured content model). Empty array if unknown.
 */
export function getChildNames(
  schema: SchemaInfo | null | undefined,
  elementName: string,
): string[] {
  return getElement(schema, elementName)?.children ?? [];
}

/**
 * The Schematron rules embedded in the schema that should run right now
 * (null when the schema has none or the user switched them off).
 */
export function getActiveEmbeddedRules(
  schema: SchemaInfo | null | undefined,
): SchematronSchema | null {
  if (!schema || schema.embeddedRulesDisabled) return null;
  return schema.embeddedRules ?? null;
}

/**
 * How thoroughly a document is checked against its schema (v0.6.3).
 *
 * - `full`    — the schema's RELAX NG grammar is loaded and is used;
 * - `limited` — the grammar should be there but is not (`grammarLoadError`),
 *               or this document's entities could not be expanded, so the
 *               grammar check was skipped;
 * - `basic`   — the schema has no grammar by design (an uploaded schema that
 *               could not be compiled): heuristic checks only;
 * - `none`    — no schema (not declared-and-loaded, or failed to load):
 *               well-formedness only.
 *
 * Every place that shows a verdict ("Valid", "All files valid") must ask this
 * first: only `full` may be presented as a plain pass.
 */
export type CheckingLevel = 'full' | 'limited' | 'basic' | 'none';

export function checkingLevel(
  schema: SchemaInfo | null | undefined,
  document: { entitiesNotExpanded?: boolean } = {},
): CheckingLevel {
  if (!schema) return 'none';
  if (schema.grammarLoadError !== undefined || document.entitiesNotExpanded) return 'limited';
  return schema.grammar ? 'full' : 'basic';
}

/** `checkingLevel` for a document whose diagnostics are known (reads the 'limited' notice). */
export function checkingLevelForDiagnostics(
  schema: SchemaInfo | null | undefined,
  diagnostics: readonly { notice?: string }[],
): CheckingLevel {
  return checkingLevel(schema, {
    entitiesNotExpanded: diagnostics.some((d) => d.notice === 'limited'),
  });
}

/** Short user-facing description of a checking level. */
export const CHECKING_LEVEL_LABEL: Record<CheckingLevel, string> = {
  full: 'fully checked',
  limited: 'limited checking',
  basic: 'basic checking',
  none: 'not checked against a schema',
};
