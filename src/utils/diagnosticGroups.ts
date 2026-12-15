/**
 * Grouping of validation diagnostics for DISPLAY (v0.5.2).
 *
 * One mistake (a wrong schema, an unknown element used 300 times) can produce
 * hundreds of diagnostics with the same message. Lists show each kind once
 * with a count, expandable to the individual locations.
 *
 * Pure and display-only: nothing is dropped or capped — every input
 * diagnostic is in exactly one group, in its original order — and the
 * diagnostics themselves are not changed.
 */

import type { ValidationError } from '../types/schema';

export interface DiagnosticGroup {
  /** Stable identity of the kind: severity + normalized message. */
  key: string;
  /** What the group is about — the message without position-dependent hints. */
  label: string;
  severity: ValidationError['severity'];
  /** Every diagnostic of this kind, in input order. */
  items: ValidationError[];
}

/**
 * Message → the text that identifies its kind.
 *
 * Document-specific parts (element/attribute names, values, ids) are KEPT, so
 * `Unknown element <foo>` and `Unknown element <bar>` stay separate groups.
 * Only the trailing "; expected …" hint of the grammar validator is dropped:
 * it lists what the schema would accept at that particular position, so the
 * same misplaced element would otherwise split into one group per position.
 * The full message is still shown for each location.
 */
export function diagnosticKindLabel(message: string): string {
  const hint = message.indexOf('; expected ');
  return (hint === -1 ? message : message.slice(0, hint)).trim();
}

/**
 * Group diagnostics by kind. Groups are ordered by their first occurrence in
 * the input (normally document order); items keep the input order.
 */
export function groupDiagnostics(errors: readonly ValidationError[]): DiagnosticGroup[] {
  const groups: DiagnosticGroup[] = [];
  const byKey = new Map<string, DiagnosticGroup>();
  for (const error of errors) {
    const label = diagnosticKindLabel(error.message);
    const key = `${error.severity}\u0000${label}`;
    let group = byKey.get(key);
    if (!group) {
      group = { key, label, severity: error.severity, items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(error);
  }
  return groups;
}
