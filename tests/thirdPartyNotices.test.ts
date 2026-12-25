// @vitest-environment node
/**
 * v0.11.1: public/THIRD-PARTY-NOTICES.txt covers every npm package in the
 * browser builds. What is really bundled is checked by the builds themselves
 * (vite-notices.ts, fail-closed) and by tests/embedBuild.test.ts +
 * tests/libBundles.test.ts on real builds; this file checks the pieces and
 * that the file matches what is installed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Plugin } from 'vite';
import {
  bundledPackages,
  listedPackages,
  missingNotices,
  packageOfModule,
  thirdPartyNotices,
} from '../vite-notices';
import {
  MIT_TEXT,
  copyrightLines,
  licenceBody,
  licenceKey,
  renderNotices,
  type NoticePackage,
} from '../scripts/noticesText';

const ROOT = path.resolve(__dirname, '..');
const NM = path.join(ROOT, 'node_modules');
const notices = fs.readFileSync(path.join(ROOT, 'public/THIRD-PARTY-NOTICES.txt'), 'utf8');

describe('packageOfModule', () => {
  it('the innermost package, scoped or not; nothing for own code', () => {
    expect(packageOfModule(`${NM}/react/index.js`)).toEqual({
      name: 'react',
      dir: `${NM}/react`,
    });
    expect(packageOfModule(`${NM}/@codemirror/view/dist/index.js`)?.name).toBe('@codemirror/view');
    expect(packageOfModule(`${NM}/a/node_modules/@x/y/lib/z.js?commonjs-es-import`)).toEqual({
      name: '@x/y',
      dir: `${NM}/a/node_modules/@x/y`,
    });
    expect(packageOfModule(`\0${NM}/scheduler/index.js?commonjs-proxy`)?.name).toBe('scheduler');
    expect(packageOfModule(`${ROOT}/src/main.tsx`)).toBeNull();
    expect(packageOfModule('\0vite/preload-helper.js')).toBeNull();
    expect(packageOfModule(`${NM}/.vite/deps/x.js`)).toBeNull();
    // A query straight after the package name (e.g. `pkg?raw`) is not part of it.
    expect(packageOfModule(`${NM}/idb-keyval?commonjs-entry`)?.name).toBe('idb-keyval');
  });

  it('listedPackages reads only the heading lines', () => {
    const text =
      'Package: a 1.0.0\nSee Package: b 2.0.0 for details.\n  Package: c 3.0.0\nPackage: d 4.0.0 x';
    expect([...listedPackages(text)]).toEqual([['a', '1.0.0']]);
  });

  it('bundledPackages: one entry per package, with the installed version', () => {
    const list = bundledPackages([
      `${NM}/react/index.js`,
      `${NM}/react/cjs/react.production.min.js`,
      `${ROOT}/src/App.tsx`,
      `${NM}/fontoxpath/dist/fontoxpath.esm.js`,
    ]);
    expect(list.map((p) => p.name)).toEqual(['fontoxpath', 'react']);
    const version = (name: string) =>
      (
        JSON.parse(fs.readFileSync(path.join(NM, name, 'package.json'), 'utf8')) as {
          version: string;
        }
      ).version;
    expect(list[1]!.version).toBe(version('react'));
  });
});

describe('the notices file', () => {
  const listed = listedPackages(notices);

  it('lists the packages known to be bundled (React, CodeMirror, fontoxpath, …)', () => {
    for (const name of [
      'react',
      'react-dom',
      'scheduler',
      '@codemirror/view',
      '@codemirror/state',
      '@lezer/xml',
      '@uiw/react-codemirror',
      'idb-keyval',
      'fontoxpath',
      'prsc',
      'whynot',
      'xspattern',
    ])
      expect(listed.has(name), name).toBe(true);
  });

  it('every listed version is the installed one (run npm run generate-notices)', () => {
    for (const [name, version] of listed) {
      const manifest = path.join(NM, name, 'package.json');
      expect(fs.existsSync(manifest), name).toBe(true);
      expect(
        (JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version: string }).version,
        name,
      ).toBe(version);
    }
  });

  it('each package has its licence, its copyright, and a licence text that exists', () => {
    const blocks = notices.split(/\n(?=Package: )/).slice(1);
    expect(blocks).toHaveLength(listed.size);
    const texts = new Set([...notices.matchAll(/^\[([A-Z])\] /gm)].map((m) => m[1]));
    for (const block of blocks) {
      const name = /^Package: (\S+)/.exec(block)![1]!;
      const [, licence, ref] = /^Licence: (\S+), text \[([A-Z])\]/m.exec(block) ?? [];
      expect(licence, name).toMatch(/^(MIT|ISC|BSD-[23]-Clause|Apache-2\.0)$/);
      expect(texts.has(ref), name).toBe(true);
      expect(block, name).toMatch(/^Copyright /m);
    }
    // Apache-2.0 comes with the full licence, not just the header.
    expect(notices).toContain('END OF TERMS AND CONDITIONS');
  });
});

describe('the build check', () => {
  type Hook = (this: { error(m: string): never }, o: unknown, b: unknown) => void;
  const run = (root: string, modules: string[]) => {
    const plugin = thirdPartyNotices(root, 'test-build') as Plugin & { generateBundle: Hook };
    const bundle = {
      'a.js': {
        type: 'chunk',
        modules: Object.fromEntries(modules.map((m) => [m, {}])),
      },
    };
    plugin.generateBundle.call(
      {
        error(m: string): never {
          throw new Error(m);
        },
      },
      {},
      bundle,
    );
  };
  const tmpRoot = (text: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxide-notices-'));
    fs.mkdirSync(path.join(dir, 'public'));
    fs.writeFileSync(path.join(dir, 'public/THIRD-PARTY-NOTICES.txt'), text);
    return dir;
  };

  it('passes when every bundled package is listed, fails naming the missing one', () => {
    const modules = [`${NM}/react/index.js`, `${NM}/idb-keyval/dist/index.js`];
    expect(() => run(ROOT, modules)).not.toThrow();
    const without = notices.replace(/^Package: idb-keyval .*$/m, 'Package-gone');
    expect(() => run(tmpRoot(without), modules)).toThrow(/idb-keyval.*test-build/);
    expect(missingNotices(bundledPackages(modules), without)).toEqual(['idb-keyval']);
  });

  it('the app’s own code needs no notice', () => {
    expect(() => run(tmpRoot('nothing'), [`${ROOT}/src/App.tsx`])).not.toThrow();
  });
});

describe('notices text', () => {
  const pkg = (over: Partial<NoticePackage>): NoticePackage => ({
    name: 'p',
    version: '1.0.0',
    licence: 'MIT',
    source: 'https://example.org/p',
    licenceText: `MIT License\n\nCopyright (c) 2020 Someone\n\n${MIT_TEXT.split('\n').slice(2).join('\n')}`,
    licenceFile: 'LICENSE',
    author: null,
    builds: ['dist'],
    ...over,
  });

  it('copyright lines, not the "above copyright notice" sentence', () => {
    expect(copyrightLines(pkg({}).licenceText!)).toEqual(['Copyright (c) 2020 Someone']);
    expect(copyrightLines('Copyright [yyyy] [name of copyright owner]')).toEqual([]);
    expect(licenceBody(pkg({}).licenceText!)).not.toMatch(/Someone/);
  });

  it('the same text once, however it is wrapped', () => {
    const rewrapped = pkg({
      name: 'q',
      licenceText: pkg({}).licenceText!.replace(/\n(?=\w)/g, ' '),
    });
    expect(licenceKey(licenceBody(rewrapped.licenceText!))).toBe(
      licenceKey(licenceBody(pkg({}).licenceText!)),
    );
    const text = renderNotices([pkg({}), rewrapped], [{ label: 'dist', count: 2 }]);
    expect(text.match(/^\[[A-Z]\] /gm)).toEqual(['[A] ']);
    expect(text).toContain('[A] MIT — p, q');
  });

  it('a package without a licence file: its declared licence and author', () => {
    const text = renderNotices(
      [pkg({ licenceText: null, licenceFile: null, author: 'Ann Author' })],
      [{ label: 'dist', count: 1 }],
    );
    expect(text).toContain('Copyright (c) Ann Author');
    expect(text).toContain('ships no licence file');
    expect(text).toContain('Permission is hereby granted');
  });

  it('a licence file that only refers to its licence gets the full text', () => {
    const header = 'Copyright 2016, A\n\nLicensed under the Apache License, Version 2.0';
    const text = renderNotices(
      [pkg({ licence: 'Apache-2.0', licenceText: header })],
      [{ label: 'dist', count: 1 }],
      { 'Apache-2.0': 'Apache License\nVersion 2.0, January 2004\nEND OF TERMS AND CONDITIONS' },
    );
    expect(text).toContain('in full:\n\nApache License');
    expect(listedPackages(text).get('p')).toBe('1.0.0');
  });
});
