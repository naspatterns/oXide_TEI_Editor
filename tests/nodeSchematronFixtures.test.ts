// @vitest-environment node
/**
 * The Schematron fixture set on the Node platform (v0.9.0).
 *
 * No browser globals here (node environment): the core runs on jsdom + the
 * `xpath` package + fontoxpath through src/lib/nodePlatform.ts. Every case is
 * checked against the BROWSER verdict in expected.json — including the
 * `browserOnly` cases jsdom's own XPath cannot run, and `invalid` rather than
 * `jsdomInvalid` — so Node gives what Chromium gives (e2e/schematron.spec.ts
 * checks Chromium against the same file).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseSchematron,
  prepareSchematron,
  summarizeSchematron,
  validateSchematron,
} from '../src/schema/schematron';
import { setXmlPlatform, type XmlPlatform } from '../src/schema/platform';
import { createNodePlatform } from '../src/lib/nodePlatform';
import type { ValidationError } from '../src/types/schema';

interface Expected {
  active: number;
  skipped: number;
  valid: Partial<ValidationError>[];
  invalid: Partial<ValidationError>[];
  notValidated: { valid: number; invalid: number };
}

const ROOT = join(__dirname, 'fixtures/schematron');
const CASES = readdirSync(ROOT)
  .filter((d) => existsSync(join(ROOT, d, 'expected.json')))
  .sort();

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

let previous: XmlPlatform | null = null;
beforeAll(() => {
  previous = setXmlPlatform(createNodePlatform());
});
afterAll(() => {
  setXmlPlatform(previous);
});

describe('Schematron fixtures on the Node platform (browser verdicts)', () => {
  it('runs without browser globals', () => {
    expect(typeof (globalThis as { DOMParser?: unknown }).DOMParser).toBe('undefined');
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined');
  });

  for (const name of CASES) {
    it(name, async () => {
      const dir = join(ROOT, name);
      const files: Record<string, string> = {};
      for (const f of readdirSync(dir))
        if (f.endsWith('.sch') && f !== 'rules.sch') files[f] = readFileSync(join(dir, f), 'utf8');
      const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')) as Expected;
      const rules = parseSchematron(readFileSync(join(dir, 'rules.sch'), 'utf8'), name, { files });
      await prepareSchematron(rules);
      const summary = summarizeSchematron(rules);
      expect({ active: summary.active, skipped: summary.skipped }).toEqual({
        active: expected.active,
        skipped: expected.skipped,
      });
      const doc = (which: 'valid' | 'invalid') => readFileSync(join(dir, `${which}.xml`), 'utf8');
      const valid = validateSchematron(doc('valid'), rules);
      const invalid = validateSchematron(doc('invalid'), rules);
      expect(problems(valid)).toEqual([]);
      expect(problems(valid)).toEqual(expected.valid);
      expect(problems(invalid)).toEqual(expected.invalid);
      expect({ valid: notValidated(valid), invalid: notValidated(invalid) }).toEqual(
        expected.notValidated,
      );
    });
  }
});
