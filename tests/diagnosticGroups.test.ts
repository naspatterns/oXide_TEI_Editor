/**
 * Display grouping of diagnostics (v0.5.2) — pure function.
 */
import { describe, it, expect } from 'vitest';
import { diagnosticKindLabel, groupDiagnostics } from '../src/utils/diagnosticGroups';
import type { ValidationError } from '../src/types/schema';

const d = (
  message: string,
  line: number,
  severity: ValidationError['severity'] = 'error',
): ValidationError => ({
  message,
  line,
  column: 1,
  severity,
});

describe('diagnosticKindLabel', () => {
  it('keeps document-specific names and values', () => {
    expect(diagnosticKindLabel('Unknown element <foo>')).toBe('Unknown element <foo>');
    expect(
      diagnosticKindLabel('Invalid value "x" for attribute "type" on <div>. Allowed: a, b'),
    ).toBe('Invalid value "x" for attribute "type" on <div>. Allowed: a, b');
  });

  it('drops only the position-dependent "; expected …" hint', () => {
    expect(diagnosticKindLabel('<p> is not allowed here in <div>; expected <head>, <div>')).toBe(
      '<p> is not allowed here in <div>',
    );
    expect(diagnosticKindLabel('<p> is not allowed here yet; expected <head>')).toBe(
      '<p> is not allowed here yet',
    );
  });
});

describe('groupDiagnostics', () => {
  it('groups the same kind once with every occurrence, different names stay separate', () => {
    const errors = [
      d('Unknown element <foo>', 3),
      d('Unknown element <bar>', 5),
      d('Unknown element <foo>', 9),
    ];
    const groups = groupDiagnostics(errors);
    expect(groups.map((g) => [g.label, g.items.map((e) => e.line)])).toEqual([
      ['Unknown element <foo>', [3, 9]],
      ['Unknown element <bar>', [5]],
    ]);
  });

  it('groups by kind across differing hints, keeping each full message', () => {
    const a = d('<p> is not allowed here in <div>; expected <head>', 2);
    const b = d('<p> is not allowed here in <div>; expected <div>', 7);
    const groups = groupDiagnostics([a, b]);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('<p> is not allowed here in <div>');
    expect(groups[0].items).toEqual([a, b]);
  });

  it('never merges an error with a warning of the same text', () => {
    const groups = groupDiagnostics([d('Same', 1, 'error'), d('Same', 2, 'warning')]);
    expect(groups.map((g) => g.severity)).toEqual(['error', 'warning']);
  });

  it('orders groups by first occurrence and drops nothing (1,000 diagnostics)', () => {
    const errors: ValidationError[] = [];
    for (let i = 0; i < 1000; i++) errors.push(d(`Unknown element <e${i % 7}>`, i + 1));
    const groups = groupDiagnostics(errors);
    expect(groups.map((g) => g.label)).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((n) => `Unknown element <e${n}>`),
    );
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(1000);
    // Every input object appears exactly once, unchanged.
    expect(new Set(groups.flatMap((g) => g.items))).toEqual(new Set(errors));
  });

  it('empty input → no groups', () => {
    expect(groupDiagnostics([])).toEqual([]);
  });
});
