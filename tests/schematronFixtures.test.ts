/**
 * The committed Schematron fixture set (v0.7.0, plan R4).
 *
 * tests/fixtures/schematron/<case>/ holds rules.sch (+ any included .sch),
 * valid.xml, invalid.xml and expected.json — the verdict for each document,
 * the active/skipped counts, and how the case was cross-checked (lxml's ISO
 * Schematron for the XPath 1.0 cases; see tests/fixtures/schematron/README.md).
 *
 * Cases marked `browserOnly` need namespace-aware XPath (local-name(),
 * namespace-uri()), which jsdom cannot evaluate; e2e/schematron.spec.ts runs
 * them in Chromium. `jsdomInvalid` records a jsdom bug (name(..) throws), the
 * browser verdict is `invalid`.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseSchematron,
  prepareSchematron,
  summarizeSchematron,
  validateSchematron,
} from '../src/schema/schematron';
import type { ValidationError } from '../src/types/schema';

interface Expected {
  item: string;
  crossCheck: string;
  active: number;
  skipped: number;
  valid: Partial<ValidationError>[];
  invalid: Partial<ValidationError>[];
  jsdomInvalid?: Partial<ValidationError>[];
  notValidated: { valid: number; invalid: number };
  browserOnly?: boolean;
}

const ROOT = join(__dirname, 'fixtures/schematron');
const CASES = readdirSync(ROOT)
  .filter((d) => existsSync(join(ROOT, d, 'expected.json')))
  .sort();

function load(name: string) {
  const dir = join(ROOT, name);
  const files: Record<string, string> = {};
  for (const f of readdirSync(dir))
    if (f.endsWith('.sch') && f !== 'rules.sch') files[f] = readFileSync(join(dir, f), 'utf8');
  const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')) as Expected;
  const rules = parseSchematron(readFileSync(join(dir, 'rules.sch'), 'utf8'), name, { files });
  const doc = (which: 'valid' | 'invalid') => readFileSync(join(dir, `${which}.xml`), 'utf8');
  return { expected, rules, doc };
}

const problems = (errors: ValidationError[]) =>
  errors
    .filter((e) => !e.notice)
    .map(({ line, column, endColumn, severity, message }) => ({
      line,
      column,
      endColumn,
      severity,
      message,
    }));
const notValidated = (errors: ValidationError[]) =>
  errors.filter((e) => e.notice === 'skipped').reduce((n, e) => n + (e.checks ?? 1), 0);

describe('Schematron fixture set', () => {
  it('has a case for every item of the plan', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(20);
  });

  for (const name of CASES) {
    it(name, async () => {
      const { expected, rules, doc } = load(name);
      await prepareSchematron(rules);
      const summary = summarizeSchematron(rules);
      expect({ active: summary.active, skipped: summary.skipped }).toEqual({
        active: expected.active,
        skipped: expected.skipped,
      });
      if (expected.browserOnly) return; // e2e/schematron.spec.ts
      const valid = validateSchematron(doc('valid'), rules);
      const invalid = validateSchematron(doc('invalid'), rules);
      // The soundness gate: a valid document gives no Schematron problem.
      expect(problems(valid)).toEqual([]);
      expect(problems(valid)).toEqual(expected.valid);
      expect(problems(invalid)).toEqual(expected.jsdomInvalid ?? expected.invalid);
      expect({ valid: notValidated(valid), invalid: notValidated(invalid) }).toEqual(
        expected.notValidated,
      );
    });
  }
});
