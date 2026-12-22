// @vitest-environment node
/**
 * v0.9.0: the validation core and the Node entry points never pull in the
 * editor. Walks the static AND dynamic import graph from each entry (source
 * text, relative specifiers resolved like Vite does) and fails on any module
 * of the UI layer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');

const FORBIDDEN_PACKAGES = [
  /^react(-dom)?(\/|$)/,
  /^@codemirror\//,
  /^codemirror$/,
  /^@uiw\//,
  /^idb-keyval$/,
];
const FORBIDDEN_DIRS = ['components', 'store', 'hooks', 'pwa', 'ai'].map(
  (d) => path.join(SRC, d) + path.sep,
);

const IMPORT_RE =
  /(?:^|[^.\w$])(?:import|export)\s+(?:type\s+)?(?:[\w*${},\s]+?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveModule(from: string, spec: string): string | null {
  const bare = spec.replace(/\?.*$/, '');
  const base = path.resolve(path.dirname(from), bare);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')])
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  return null;
}

/** Every module reachable from `entry`; type-only imports included (stricter). */
function graph(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const unresolved: string[] = [];
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2];
      if (spec.startsWith('.')) {
        const target = resolveModule(file, spec);
        if (target) queue.push(target);
        else unresolved.push(`${path.relative(ROOT, file)} → ${spec}`);
      } else packages.add(spec);
    }
  }
  return { files, packages, unresolved };
}

describe('core import graph', () => {
  for (const entry of [
    'src/core/api.ts',
    'src/core/corpus.ts',
    'src/lib/index.ts',
    'src/lib/cli.ts',
    'src/lib/browser.ts',
  ]) {
    it(`${entry} reaches no UI module`, () => {
      const { files, packages, unresolved } = graph(path.join(ROOT, entry));
      expect(unresolved).toEqual([]);
      const badFiles = [...files]
        .filter((f) => FORBIDDEN_DIRS.some((d) => f.startsWith(d)) || f.endsWith('.tsx'))
        .map((f) => path.relative(ROOT, f));
      const badPackages = [...packages].filter((p) => FORBIDDEN_PACKAGES.some((re) => re.test(p)));
      expect(badFiles).toEqual([]);
      expect(badPackages).toEqual([]);
      // Sanity: the walk really went through the validator.
      expect(files.has(path.join(SRC, 'schema/xmlValidator.ts'))).toBe(true);
    });
  }

  it('the walker sees a forbidden import (self-check)', () => {
    const { files, packages } = graph(path.join(SRC, 'components/Problems/ProblemsPanel.tsx'));
    expect([...packages].some((p) => p === 'react')).toBe(true);
    expect([...files].some((f) => f.startsWith(path.join(SRC, 'store')))).toBe(true);
  });

  it('only the Node entries touch Node built-ins and the Node DOM', () => {
    const files = new Set([
      ...graph(path.join(SRC, 'core/api.ts')).files,
      ...graph(path.join(SRC, 'lib/browser.ts')).files,
    ]);
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, path.relative(ROOT, f)).not.toMatch(/from ['"](node:|jsdom|xpath['"])/);
    }
  });
});
