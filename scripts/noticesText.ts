/**
 * The text of public/THIRD-PARTY-NOTICES.txt (v0.11.1), from the bundled
 * packages' own licence files. Pure: scripts/generateNotices.ts does the I/O;
 * tests/thirdPartyNotices.test.ts checks this and the file.
 */

export interface NoticePackage {
  name: string;
  version: string;
  /** SPDX id from package.json. */
  licence: string;
  /** Repository or home page. */
  source: string;
  /** The package's licence file, or null when it ships none. */
  licenceText: string | null;
  licenceFile: string | null;
  /** package.json `author` (name only). */
  author: string | null;
  /** Which builds bundle it. */
  builds: string[];
}

/** The MIT licence, for a package that says "MIT" but ships no licence file. */
export const MIT_TEXT = `MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/** A line that states a copyright (not "the above copyright notice", not a template). */
const COPYRIGHT_LINE = /^\s*(?:copyright\s*(?:\(c\)|©|\d)|\(c\)\s|©)/i;

export function copyrightLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((l) => COPYRIGHT_LINE.test(l) && !/\[yyyy\]|\[name of copyright owner\]/i.test(l))
    .map((l) => l.trim());
}

/** The licence text without its copyright lines (those are listed per package). */
export function licenceBody(text: string): string {
  return (
    text
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter((l) => !(COPYRIGHT_LINE.test(l) && !/\[yyyy\]/i.test(l)))
      .join('\n')
      // A heading made of '=' or '-' left alone, no blank lines at the ends.
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}

/** Same licence text, whatever the wrapping and the markdown around it. */
export function licenceKey(body: string): string {
  return body
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const RULE = '='.repeat(74);
const rule = (title: string) => `${RULE}\n${title}\n${RULE}\n`;

/** The bundled data that is not an npm package. Kept by hand. */
const BUNDLED_DATA = `${rule('Bundled data that is not an npm package')}
TEI P5 schemas and data — https://tei-c.org/
  src/schema/official/tei_all.rng and tei_lite.rng are bundled unmodified
  (as text, with their licence comment); the element and attribute tables in
  src/schema/teiP5Generated.ts, teiLiteOfficial.ts and teiAllOfficial.ts are
  generated from TEI P5. Copyright 2013 TEI Consortium. Dual-licensed:
  Creative Commons Attribution(-ShareAlike) 3.0 Unported, and the BSD
  2-Clause licence, which reads:

  Redistribution and use in source and binary forms, with or without
  modification, are permitted provided that the following conditions are
  met: Redistributions of source code must retain the above copyright notice,
  this list of conditions and the following disclaimer. Redistributions in
  binary form must reproduce the above copyright notice, this list of
  conditions and the following disclaimer in the documentation and/or other
  materials provided with the distribution. This software is provided by the
  copyright holders and contributors "as is" and any express or implied
  warranties, including, but not limited to, the implied warranties of
  merchantability and fitness for a particular purpose are disclaimed. In no
  event shall the copyright holder or contributors be liable for any direct,
  indirect, incidental, special, exemplary, or consequential damages
  (including, but not limited to, procurement of substitute goods or
  services; loss of use, data, or profits; or business interruption) however
  caused and on any theory of liability, whether in contract, strict
  liability, or tort (including negligence or otherwise) arising in any way
  out of the use of this software, even if advised of the possibility of such
  damage.
`;

const NODE_LIBRARY = `${rule('Node library and oxide-validate (npm run build:lib → dist-lib/)')}
The Node build (dist-lib/index.js, dist-lib/cli.js) bundles only oXide's own
code. It imports its dependencies from node_modules, where npm installs them
with their own licence files; they are not part of the browser builds above.
The ones added for the Node build:
  jsdom  — https://github.com/jsdom/jsdom  (MIT; XML parser and DOM)
  xpath  — https://github.com/goto100/xpath (MIT; XPath 1.0 for Schematron)
           Copyright (c) 2018 Cameron McCormack
fontoxpath (above) is used by the Node build too. dist-lib/browser.js and
dist-lib/browser-chunks/ are a browser build and are covered above.
`;

/**
 * `fullTexts`: complete licence texts by SPDX id, added under a package's
 * licence file when that file only refers to the licence (idb-keyval's
 * Apache-2.0 header does).
 */
export function renderNotices(
  packages: readonly NoticePackage[],
  builds: readonly { label: string; count: number }[],
  fullTexts: Readonly<Record<string, string>> = {},
): string {
  // Licence texts, each once: [A], [B], …
  const texts: { key: string; body: string; licence: string; users: string[] }[] = [];
  const textOf = new Map<string, string>();
  for (const p of packages) {
    const body = licenceBody(
      p.licenceText ?? (p.licence === 'MIT' ? MIT_TEXT : `${p.licence} (no licence text found)`),
    );
    const key = licenceKey(body);
    let entry = texts.find((t) => t.key === key);
    if (!entry) texts.push((entry = { key, body, licence: p.licence, users: [] }));
    entry.users.push(p.name);
    textOf.set(p.name, String.fromCharCode(65 + texts.indexOf(entry)));
  }

  const width = Math.max(...packages.map((p) => p.name.length));
  const vwidth = Math.max(...packages.map((p) => p.version.length));
  const out: string[] = [];
  out.push(`Third-party software in oXide TEI Editor
========================================

This file lists the third-party code that is bundled into the browser builds
of oXide, with the copyright notices and licence texts their licences ask to
be passed on. It is served next to index.html.

GENERATED by \`npm run generate-notices\` (scripts/generateNotices.ts) from
the npm packages Rollup put into these builds — do not edit it by hand. The
builds stop with an error when they bundle a package this file does not list.

${builds.map((b) => `  ${b.label.padEnd(20)} ${b.count} packages`).join('\n')}

Licences: ${[...new Set(packages.map((p) => p.licence))].sort().join(', ')}.
`);
  out.push(rule('Summary'));
  out.push(
    packages
      .map(
        (p) =>
          `  ${p.name.padEnd(width)}  ${p.version.padEnd(vwidth)}  ${p.licence.padEnd(10)}  [${textOf.get(p.name)}]`,
      )
      .join('\n') + '\n',
  );
  out.push(rule('Packages'));
  for (const p of packages) {
    const holders = p.licenceText ? copyrightLines(p.licenceText) : [];
    out.push(
      [
        `Package: ${p.name} ${p.version}`,
        `Licence: ${p.licence}, text [${textOf.get(p.name)}] below`,
        `Source: ${p.source}`,
        `Bundled into: ${p.builds.join(', ')}`,
        ...(holders.length
          ? holders
          : p.licenceText
            ? ['(the licence file names no copyright holder)']
            : [
                `Copyright (c) ${p.author ?? 'the package authors'}`,
                '(the npm package ships no licence file: licence from its package.json,',
                ' holder from its "author" field)',
              ]),
        '',
      ].join('\n'),
    );
  }
  out.push(rule('Licence texts'));
  texts.forEach((t, i) => {
    const full = fullTexts[t.licence];
    const appendix =
      full && !/TERMS AND CONDITIONS/.test(t.body)
        ? `\nThe licence referred to above, in full:\n\n${full.replace(/\r\n/g, '\n').trim()}\n`
        : '';
    out.push(
      `[${String.fromCharCode(65 + i)}] ${t.licence} — ${t.users.join(', ')}\n${'-'.repeat(74)}\n\n${t.body}${appendix}\n`,
    );
  });
  out.push(BUNDLED_DATA);
  out.push(NODE_LIBRARY);
  return out.join('\n');
}
