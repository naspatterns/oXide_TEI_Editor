/**
 * `npm run generate-notices` (v0.11.1): writes public/THIRD-PARTY-NOTICES.txt
 * from what the browser builds really bundle.
 *
 * Runs the three browser builds (writing dist/, dist-embed/ and
 * dist-lib/browser.js as usual) with OXIDE_BUNDLE_REPORT set, so that the
 * `third-party-notices` plugin (vite-notices.ts) reports the npm packages it
 * found in Rollup's module ids; then reads each package's own licence file in
 * node_modules. Identical licence texts are printed once.
 *
 *   npm run generate-notices            # build + write the file
 *   npm run generate-notices -- --check # build + fail if the file is not up to date
 *
 * Licences other than MIT / ISC / BSD / Apache-2.0 are printed as a warning:
 * look at them before a release.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderNotices, type NoticePackage } from './noticesText';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public/THIRD-PARTY-NOTICES.txt');

const BUILDS = [
  { config: 'vite.config.ts', label: 'dist' },
  { config: 'vite.embed.config.ts', label: 'dist-embed' },
  { config: 'vite.browser.config.ts', label: 'dist-lib/browser.js' },
];

interface ReportLine {
  build: string;
  packages: { name: string; version: string; dir: string }[];
}

function runBuilds(): ReportLine[] {
  const report = join(mkdtempSync(join(tmpdir(), 'oxide-notices-')), 'report.jsonl');
  for (const { config } of BUILDS)
    execFileSync(
      process.execPath,
      [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '-c', config, '--logLevel', 'error'],
      {
        cwd: ROOT,
        stdio: 'inherit',
        env: { ...process.env, OXIDE_BUNDLE_REPORT: report, OXIDE_NOTICES_SKIP_CHECK: '1' },
      },
    );
  return readFileSync(report, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as ReportLine);
}

const LICENCE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

function packageInfo(name: string, version: string, dir: string, builds: string[]): NoticePackage {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    license?: string | { type?: string };
    licenses?: { type?: string }[];
    author?: string | { name?: string };
    repository?: string | { url?: string };
    homepage?: string;
  };
  const licence =
    typeof manifest.license === 'string'
      ? manifest.license
      : (manifest.license?.type ?? manifest.licenses?.map((l) => l.type).join(' OR ') ?? 'UNKNOWN');
  const file = readdirSync(dir).find((f) => LICENCE_FILE.test(f));
  const repo =
    typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
  const author = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name;
  return {
    name,
    version,
    licence,
    source: (repo ?? manifest.homepage ?? `https://www.npmjs.com/package/${name}`)
      .replace(/^git\+/, '')
      .replace(/^git:\/\//, 'https://')
      .replace(/\.git$/, ''),
    licenceText: file ? readFileSync(join(dir, file), 'utf8') : null,
    licenceFile: file ?? null,
    author: author?.replace(/\s*<[^>]*>/, '').trim() ?? null,
    builds,
  };
}

const lines = runBuilds();
const byName = new Map<string, { version: string; dir: string; builds: string[] }>();
for (const { build, packages } of lines)
  for (const p of packages) {
    const entry = byName.get(p.name);
    if (entry) {
      if (entry.version !== p.version)
        throw new Error(`${p.name}: two versions bundled (${entry.version}, ${p.version})`);
      entry.builds.push(build);
    } else byName.set(p.name, { version: p.version, dir: p.dir, builds: [build] });
  }
const packages = [...byName]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, { version, dir, builds }]) => packageInfo(name, version, dir, builds));

/**
 * The Apache License 2.0 in full (idb-keyval ships only the short header that
 * refers to it): TypeScript's licence file, a dev dependency, is that text.
 */
function apacheText(): string {
  const text = readFileSync(join(ROOT, 'node_modules/typescript/LICENSE.txt'), 'utf8');
  if (
    !/^\s*Apache License\s+Version 2\.0, January 2004/.test(text) ||
    !/END OF TERMS AND CONDITIONS\s*$/.test(text)
  )
    throw new Error('node_modules/typescript/LICENSE.txt is not the Apache License 2.0 any more');
  return text;
}

const text = renderNotices(
  packages,
  BUILDS.map((b) => ({
    label: b.label,
    count: lines.find((l) => l.build === b.label)?.packages.length ?? 0,
  })),
  { 'Apache-2.0': apacheText() },
);

const unusual = packages.filter(
  (p) => !/^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0|0BSD)$/.test(p.licence),
);
if (unusual.length)
  console.warn(`Licences to look at: ${unusual.map((p) => `${p.name} (${p.licence})`).join(', ')}`);
const noFile = packages.filter((p) => !p.licenceText);
if (noFile.length)
  console.warn(`No licence file in the package: ${noFile.map((p) => p.name).join(', ')}`);

if (process.argv.includes('--check')) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== text) {
    console.error(`${OUT} is not up to date: run npm run generate-notices`);
    process.exit(1);
  }
  console.log(`${OUT} is up to date (${packages.length} packages).`);
} else {
  writeFileSync(OUT, text);
  console.log(`Wrote ${OUT}: ${packages.length} packages.`);
}
