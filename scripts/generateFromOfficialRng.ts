#!/usr/bin/env npx tsx
/**
 * Official-RNG content tables for the built-in schemas.
 *
 * The built-in "TEI Lite" / "TEI All" element data comes from two older
 * sources: hand-curated lists (teiStaticSchema.ts) and p5subset.json
 * (teiP5Generated.ts). Neither can tell which children an element allows:
 * the hand lists are incomplete, and p5subset.json ships NO macro content at
 * all (macro.paraContent, macro.specialPara, … are empty), so every element
 * built on a macro — <p>, <q>, <note>, <item>, <head> — came out with a
 * partial child list and valid documents were flagged "not allowed inside".
 *
 * The official RELAX NG schemas are the ground truth, so this script parses
 * them with the app's own parseRng and emits compact lookup tables:
 *
 *   src/schema/teiLiteOfficial.ts  (eager, small)  — children + attribute
 *                                   names for all TEI Lite elements
 *   src/schema/teiAllOfficial.ts   (lazy chunk)    — children for TEI All
 *
 * Usage:  npm run generate-official-rng
 * Input:  src/schema/official/tei_lite.rng, src/schema/official/tei_all.rng
 *         (refresh from https://tei-c.org/release/xml/tei/custom/schema/relaxng/)
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';
import type { ElementSpec } from '../src/types/schema';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RNG_DIR = path.join(__dirname, '..', 'tests', 'fixtures', 'rng');
const OUT_DIR = path.join(__dirname, '..', 'src', 'schema');

// parseRng needs a DOM.
const dom = new JSDOM('');
(globalThis as unknown as { DOMParser: unknown }).DOMParser = dom.window.DOMParser;

const { parseRng } = await import('../src/schema/rngParser');

function edition(rng: string): string {
  const m = rng.match(/TEI Edition: ([^\n]+)/);
  // The RNG comment contains non-breaking spaces; normalize to plain ASCII spaces.
  return m ? m[1].replace(/\s+/g, ' ').trim() : 'unknown edition';
}

/** Intern space-joined name lists so identical lists are stored once. */
function makeInterner() {
  const lists: string[] = [];
  const index = new Map<string, number>();
  return {
    lists,
    intern(names: string[]): number {
      const key = names.join(' ');
      let i = index.get(key);
      if (i === undefined) {
        i = lists.length;
        lists.push(key);
        index.set(key, i);
      }
      return i;
    },
  };
}

const q = (s: string) => JSON.stringify(s);

function header(source: string, ed: string): string {
  return `/**
 * AUTO-GENERATED FILE - DO NOT EDIT
 *
 * Generated from the official ${source} (${ed})
 * by scripts/generateFromOfficialRng.ts — run 'npm run generate-official-rng'.
 *
 * Names are stored as space-separated lists, interned so that elements sharing
 * a content model (macro.paraContent, …) share one string.
 */
`;
}

function emitChildren(elements: ElementSpec[]) {
  const lists = makeInterner();
  const children: string[] = [];
  const empty: string[] = [];
  const open: string[] = [];
  for (const el of elements) {
    if (el.openContent) {
      open.push(el.name);
      continue;
    }
    children.push(`  ${q(el.name)}: ${lists.intern(el.children ?? [])},`);
    if (el.contentModel?.type === 'empty') empty.push(el.name);
  }
  return { lists: lists.lists, children, empty, open };
}

// ─── TEI All: children only (attributes come from p5subset.json) ───────────

{
  const rng = fs.readFileSync(path.join(RNG_DIR, 'tei_all.rng'), 'utf8');
  const elements = parseRng(rng);
  const t = emitChildren(elements);
  const out = `${header('tei_all.rng', edition(rng))}
/** Unique child-name lists (space separated). */
export const TEI_ALL_CHILD_LISTS: string[] = [
${t.lists.map((l) => `  ${q(l)},`).join('\n')}
];

/** element name → index into TEI_ALL_CHILD_LISTS (the COMPLETE set of allowed children). */
export const TEI_ALL_CHILDREN: Record<string, number> = {
${t.children.join('\n')}
};

/** Elements that allow neither child elements nor text. */
export const TEI_ALL_EMPTY: string[] = ${JSON.stringify(t.empty)};

/** Elements whose children cannot be enumerated (wildcard content, e.g. <egXML>). */
export const TEI_ALL_OPEN: string[] = ${JSON.stringify(t.open)};
`;
  fs.writeFileSync(path.join(OUT_DIR, 'teiAllOfficial.ts'), out);
  console.log(
    `teiAllOfficial.ts: ${elements.length} elements, ${t.lists.length} unique child lists, ${(out.length / 1024).toFixed(0)} KB`,
  );
}

// ─── TEI Lite: children + attributes for every official element ────────────

{
  const rng = fs.readFileSync(path.join(RNG_DIR, 'tei_lite.rng'), 'utf8');
  const elements = parseRng(rng);
  const t = emitChildren(elements);
  const attrLists = makeInterner();
  const attrs: string[] = [];
  const required: string[] = [];
  const docs: string[] = [];
  const closed: string[] = [];
  for (const el of elements) {
    for (const a of el.attributes ?? []) {
      // Closed enumerations only; a leading '~' marks a whitespace-separated list.
      if (a.values && !a.valuesOpen) {
        closed.push(
          `  ${q(`${el.name} ${a.name}`)}: ${q((a.valuesTokenized ? '~' : '') + a.values.join(' '))},`,
        );
      }
    }
    attrs.push(`  ${q(el.name)}: ${attrLists.intern((el.attributes ?? []).map((a) => a.name))},`);
    const req = (el.attributes ?? []).filter((a) => a.required).map((a) => a.name);
    if (req.length > 0) required.push(`  ${q(el.name)}: ${q(req.join(' '))},`);
    // First sentence of the official gloss — used for elements the
    // hand-curated list does not document.
    const doc = (el.documentation ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\s*\[[^\]]*\]\s*$/, '')
      .trim();
    docs.push(`  ${q(el.name)}: ${q(doc.length > 140 ? doc.slice(0, 137) + '…' : doc)},`);
  }
  const out = `${header('tei_lite.rng', edition(rng))}
/** Unique child-name lists (space separated). */
export const TEI_LITE_CHILD_LISTS: string[] = [
${t.lists.map((l) => `  ${q(l)},`).join('\n')}
];

/** element name → index into TEI_LITE_CHILD_LISTS (the COMPLETE set of allowed children). */
export const TEI_LITE_CHILDREN: Record<string, number> = {
${t.children.join('\n')}
};

/** Elements that allow neither child elements nor text. */
export const TEI_LITE_EMPTY: string[] = ${JSON.stringify(t.empty)};

/** Elements whose children cannot be enumerated. */
export const TEI_LITE_OPEN: string[] = ${JSON.stringify(t.open)};

/** Unique attribute-name lists (space separated). */
export const TEI_LITE_ATTR_LISTS: string[] = [
${attrLists.lists.map((l) => `  ${q(l)},`).join('\n')}
];

/** element name → index into TEI_LITE_ATTR_LISTS (every attribute the element accepts). */
export const TEI_LITE_ATTRS: Record<string, number> = {
${attrs.join('\n')}
};

/** element name → space-separated required attribute names. */
export const TEI_LITE_REQUIRED_ATTRS: Record<string, string> = {
${required.join('\n')}
};

/**
 * "element attribute" → space-separated CLOSED value list ('~' prefix: the
 * attribute holds a whitespace-separated list of such tokens). Attributes not
 * listed here accept free values (suggested values stay suggestions).
 */
export const TEI_LITE_CLOSED_VALUES: Record<string, string> = {
${closed.join('\n')}
};

/** element name → short official description. */
export const TEI_LITE_DOCS: Record<string, string> = {
${docs.join('\n')}
};
`;
  fs.writeFileSync(path.join(OUT_DIR, 'teiLiteOfficial.ts'), out);
  console.log(
    `teiLiteOfficial.ts: ${elements.length} elements, ${t.lists.length} child lists, ${attrLists.lists.length} attr lists, ${(out.length / 1024).toFixed(0)} KB`,
  );
}
