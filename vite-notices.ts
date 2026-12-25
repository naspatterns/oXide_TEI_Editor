/**
 * Third-party notices (v0.11.1): which npm packages end up in a browser
 * bundle, taken from Rollup's module ids while building — never a list kept
 * by hand.
 *
 * - `thirdPartyNotices()` is in all three browser builds (vite.config.ts →
 *   dist/, vite.embed.config.ts → dist-embed/, vite.browser.config.ts →
 *   dist-lib/browser.js). It FAILS the build when a bundled package is not in
 *   public/THIRD-PARTY-NOTICES.txt (fail-closed, like the CSP plugin), and
 *   with OXIDE_BUNDLE_REPORT=<file> it also writes what it found there (the
 *   generator and tests/thirdPartyNotices.test.ts read that).
 * - `npm run generate-notices` (scripts/generateNotices.ts) builds the three
 *   bundles without writing them, and writes the notices file from the
 *   packages found and their own licence files in node_modules.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

export interface BundledPackage {
  name: string;
  version: string;
  /** The package's folder in node_modules. */
  dir: string;
}

/**
 * The npm package a module id belongs to (the innermost node_modules), or
 * null for the app's own code and virtual modules.
 */
export function packageOfModule(id: string): { name: string; dir: string } | null {
  const clean = id.replace(/^\0+/, '').split('?')[0]!;
  const path = clean.split(sep).join('/');
  const at = path.lastIndexOf('/node_modules/');
  if (at === -1) return null;
  const rest = path.slice(at + '/node_modules/'.length).split('/');
  const name = rest[0]!.startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]!;
  if (!name || name.startsWith('.')) return null;
  return { name, dir: `${path.slice(0, at)}/node_modules/${name}` };
}

/** Every package with code in the bundle (by name; one version each). */
export function bundledPackages(moduleIds: Iterable<string>): BundledPackage[] {
  const found = new Map<string, BundledPackage>();
  for (const id of moduleIds) {
    const pkg = packageOfModule(id);
    if (!pkg || found.has(pkg.name)) continue;
    const manifest = join(pkg.dir, 'package.json');
    const version = existsSync(manifest)
      ? ((JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string }).version ?? '?')
      : '?';
    found.set(pkg.name, { name: pkg.name, version, dir: pkg.dir });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The packages a notices file lists: one heading line per package,
 * `Package: <name> <version>`.
 */
export function listedPackages(notices: string): Map<string, string> {
  const listed = new Map<string, string>();
  for (const [, name, version] of notices.matchAll(/^Package: (\S+) (\S+)$/gm))
    listed.set(name!, version!);
  return listed;
}

/** Bundled packages the notices file does not list. */
export function missingNotices(bundled: readonly BundledPackage[], notices: string): string[] {
  const listed = listedPackages(notices);
  return bundled.filter((p) => !listed.has(p.name)).map((p) => p.name);
}

export const NOTICES_FILE = 'public/THIRD-PARTY-NOTICES.txt';

/** The build check (see the file comment). `label` names the build in the report. */
export function thirdPartyNotices(root: string, label: string): Plugin {
  return {
    name: 'third-party-notices',
    apply: 'build',
    generateBundle(_options, bundle) {
      const ids = new Set<string>();
      for (const item of Object.values(bundle))
        if (item.type === 'chunk') for (const id of Object.keys(item.modules)) ids.add(id);
      const bundled = bundledPackages(ids);
      const report = process.env.OXIDE_BUNDLE_REPORT;
      if (report) {
        const line = {
          build: label,
          packages: bundled.map(({ name, version, dir }) => ({ name, version, dir })),
        };
        // The folder may not exist yet (a fresh checkout: node_modules/.cache).
        mkdirSync(dirname(resolve(root, report)), { recursive: true });
        appendFileSync(resolve(root, report), `${JSON.stringify(line)}\n`);
      }
      if (process.env.OXIDE_NOTICES_SKIP_CHECK === '1') return; // the generator itself
      const missing = missingNotices(bundled, readFileSync(resolve(root, NOTICES_FILE), 'utf8'));
      if (missing.length)
        this.error(
          `${NOTICES_FILE} does not list ${missing.join(', ')}, bundled into ${label}. ` +
            'Run `npm run generate-notices` and check the result.',
        );
    },
  };
}
