import { expect, type Frame, type Page } from '@playwright/test';

/** The example host app, with the vendored editor below it (same origin). */
export const HOST = 'http://127.0.0.1:4174/';
/** The same files on a second origin. */
export const OTHER = 'http://127.0.0.1:4175/';
export const SUB_PATH = 'apps/oxide/';
/** The slim embed build (v0.11.1). */
export const SLIM_PATH = 'apps/oxide-slim/';

export type DemoEvent = { event: string; data: Record<string, never> };
/** What examples/embed/viewer.js leaves on `window` for the tests. */
export interface Demo {
  editor: {
    call(method: string, params?: unknown): Promise<Record<string, never>>;
    ready: { methods: string[]; events: string[]; appVersion: string };
  };
  events: DemoEvent[];
  taken: { text: string; changed: boolean; dirty: boolean }[];
  theme: { applied: string[]; ignored: string[]; lowContrast: unknown[] };
  ready?: boolean;
  error: string | null;
}
type W = { demo: Demo };

/** Open the example viewer; `origin`: where the editor comes from. */
export async function openViewer(
  page: Page,
  origin = HOST,
  query = '',
  sub = SUB_PATH,
): Promise<Frame> {
  await page.goto(`${HOST}?app=${encodeURIComponent(`${origin}${sub}`)}${query}`);
  await page.waitForFunction(() => {
    const { demo } = window as unknown as W;
    return demo?.ready || demo?.error;
  });
  expect(await page.evaluate(() => (window as unknown as W).demo.error)).toBeNull();
  return page.frame({ url: (u) => u.pathname.startsWith(`/${sub}`) })!;
}

/** One protocol call; an error answer becomes `{ code }`. */
export const call = (page: Page, method: string, params: unknown = {}) =>
  page.evaluate(
    ([m, p]) =>
      (window as unknown as W).demo.editor
        .call(m as string, p)
        .catch((e: { code: string }) => ({ code: e.code }) as never),
    [method, params],
  ) as Promise<Record<string, unknown>>;

export const lastEvent = (page: Page, name: string) =>
  page.evaluate(
    (n) => (window as unknown as W).demo.events.filter((e) => e.event === n).at(-1)?.data ?? null,
    name,
  ) as Promise<Record<string, unknown> | null>;

type View = {
  state: {
    doc: { toString(): string; lineAt(p: number): { number: number } };
    selection: { main: { from: number; to: number; head: number } };
  };
};
/** The editor's text and selection. */
export const editorState = (frame: Frame) =>
  frame.evaluate(() => {
    const el = document.querySelector('.cm-content') as unknown as { cmTile: { view: View } };
    const { doc, selection } = el.cmTile.view.state;
    const { from, to, head } = selection.main;
    return { text: doc.toString(), from, to, line: doc.lineAt(head).number };
  });
