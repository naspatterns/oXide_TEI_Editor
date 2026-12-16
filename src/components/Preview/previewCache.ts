import { teiToHtml } from './teiTransform';

/**
 * teiToHtml with a one-entry memo (v0.7.1): the same text is not transformed
 * again — e.g. when the Preview panel is shown again, or a tab whose text did
 * not change is switched back to. `transforms()` counts real transforms (for
 * tests).
 */
let lastContent: string | null = null;
let lastHtml = '';
let count = 0;

export const teiToHtmlCached = Object.assign(
  (content: string): string => {
    if (content !== lastContent) {
      lastHtml = teiToHtml(content);
      lastContent = content;
      count++;
    }
    return lastHtml;
  },
  {
    /** The last result (shown unchanged while the page is hidden). */
    last: (): string => lastHtml,
    transforms: (): number => count,
  },
);
