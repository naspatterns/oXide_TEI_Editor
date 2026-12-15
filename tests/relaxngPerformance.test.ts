/**
 * Engine performance guards (v0.6.1).
 *
 * 1. Attribute derivatives used to be memoized per distinct VALUE at every
 *    node of the attribute pattern: memory grew with the document, never
 *    with the grammar (tei_all, N paragraphs with xml:id / @n / @target:
 *    N=5,000 → +520 MB and 2 s; 20,000 → +2.1 GB; 50,000 → out of memory).
 * 2. Text accumulation rescanned the pending text for every chunk:
 *    quadratic in the number of comments/CDATA sections in one element.
 * Budgets are generous (slow CI machines); the old code misses them by far.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileGrammar, validateWithGrammar } from '../src/schema/relaxng';

const TEI_ALL = fs.readFileSync(
  path.resolve(__dirname, '../src/schema/official/tei_all.rng'),
  'utf8',
);

function paragraphs(n: number): string {
  const ps: string[] = [];
  for (let k = 0; k < n; k++)
    ps.push(`<p xml:id="p${k}" n="${k}">x <ref target="#p${(k * 7) % n}">y</ref></p>`);
  return (
    '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>t</title></titleStmt>' +
    '<publicationStmt><p>p</p></publicationStmt><sourceDesc><p>s</p></sourceDesc></fileDesc></teiHeader>' +
    `<text><body>${ps.join('\n')}</body></text></TEI>`
  );
}

/** Entries in the attribute memo of every pattern reachable from the start. */
function attributeMemoEntries(g: ReturnType<typeof compileGrammar>): number {
  let total = 0;
  const seen = new Set<number>();
  const stack = [g.start];
  // The memoized results hang off the patterns; walk what the memos reach.
  while (stack.length > 0) {
    const p = stack.pop()!;
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    if (p.att) {
      total += p.att.size;
      for (const q of p.att.values()) stack.push(q);
    }
    for (const m of [p.sto, p.stoR]) if (m) for (const q of m.values()) stack.push(q);
    for (const q of [p.stc, p.stcR, p.end, p.endR, p.mixed]) if (q) stack.push(q);
    if ('a' in p && p.a) stack.push(p.a);
    if ('b' in p && p.b) stack.push(p.b);
    if ('p' in p && p.p) stack.push(p.p);
    if (p.t === 'choice') stack.push(...p.alts);
  }
  return total;
}

describe('engine performance', () => {
  it('attribute memo is bounded by the grammar, not by the distinct values', () => {
    const sizes: number[] = [];
    for (const n of [1000, 5000, 20000]) {
      const g = compileGrammar(TEI_ALL);
      const t0 = performance.now();
      expect(validateWithGrammar(paragraphs(n), g)).toEqual([]);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(n === 20000 ? 8000 : 4000);
      sizes.push(attributeMemoEntries(g));
    }
    // Same grammar, 20× the values: the memo does not grow with them.
    expect(sizes[2]).toBe(sizes[0]);
    expect(sizes[0]).toBeLessThan(500);
  }, 60000);

  it('heap growth stays small for 20,000 paragraphs', () => {
    const g = compileGrammar(TEI_ALL);
    const xml = paragraphs(20000);
    validateWithGrammar(paragraphs(10), g); // warm the grammar itself
    const gc = (globalThis as { gc?: () => void }).gc;
    gc?.();
    const before = process.memoryUsage().heapUsed;
    validateWithGrammar(xml, g);
    gc?.();
    // Without --expose-gc garbage is counted too; the old code retained > 2 GB.
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(gc ? 50e6 : 400e6);
  }, 60000);

  it('many comments / CDATA sections in one element are linear', () => {
    const g = compileGrammar(
      `<element name="r" xmlns="http://relaxng.org/ns/structure/1.0"><text/></element>`,
    );
    const t0 = performance.now();
    expect(validateWithGrammar(`<r>${' <!--c-->'.repeat(200000)}x</r>`, g)).toEqual([]);
    expect(validateWithGrammar(`<r>${'a<![CDATA[b]]>'.repeat(200000)}</r>`, g)).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(3000); // was > 10 s
  }, 60000);
});
