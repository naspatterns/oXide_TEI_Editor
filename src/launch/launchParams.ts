/**
 * Launch by URL (v0.10.0): the query parameters that are safe in a link.
 *
 *   ?schema=tei_all|tei_lite   schema of the document the link opens
 *   &lang=en|ko                UI language for this page (not remembered)
 *   &view=code|split|preview   view mode
 *   &line=N&col=M              place to show (1-based)
 *   &embed=1                   embed mode (src/embed/)
 *   #doc=1.…&name=…            a document carried in the fragment
 *                              (fragmentDocument.ts — never sent to a server)
 *
 * Every value is checked against a fixed list or a number range; anything
 * else (and every unknown parameter) is ignored. No parameter is ever used
 * as a URL, as HTML or as code.
 */
import type { ViewMode } from '../types/editor';

export type LaunchSchema = 'tei_all' | 'tei_lite';
export type LaunchLocale = 'en' | 'ko';

export interface LaunchParams {
  schema?: LaunchSchema;
  lang?: LaunchLocale;
  view?: ViewMode;
  line?: number;
  column?: number;
}

/** The query parameters this module reads (and removes after use). */
export const LAUNCH_QUERY_KEYS = ['schema', 'lang', 'view', 'line', 'col'] as const;

const VIEWS: Record<string, ViewMode> = { code: 'editor', split: 'split', preview: 'preview' };
const MAX_LINE = 10_000_000;
const MAX_COLUMN = 1_000_000;

function positiveInt(raw: string | null, max: number): number | undefined {
  if (raw === null || !/^[1-9][0-9]{0,7}$/.test(raw)) return undefined;
  const n = Number(raw);
  return n <= max ? n : undefined;
}

export function parseLaunchParams(search: string): LaunchParams {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search);
  } catch {
    return {};
  }
  const out: LaunchParams = {};
  const schema = q.get('schema');
  if (schema === 'tei_all' || schema === 'tei_lite') out.schema = schema;
  const lang = q.get('lang');
  if (lang === 'en' || lang === 'ko') out.lang = lang;
  const view = q.get('view');
  if (view !== null && Object.prototype.hasOwnProperty.call(VIEWS, view)) out.view = VIEWS[view];
  const line = positiveInt(q.get('line'), MAX_LINE);
  if (line !== undefined) {
    out.line = line;
    const column = positiveInt(q.get('col'), MAX_COLUMN);
    if (column !== undefined) out.column = column;
  }
  return out;
}

/**
 * The address without the parameters that were just applied and without a
 * document fragment: a reload must not open the linked document again (it is
 * in a dirty tab, covered by autosave), and the document text should not sit
 * in the address bar or the history entry. `embed` and unknown parameters
 * stay.
 */
export function urlWithoutLaunchState(href: string): string {
  const url = new URL(href);
  for (const key of LAUNCH_QUERY_KEYS) url.searchParams.delete(key);
  url.hash = '';
  return url.toString();
}
