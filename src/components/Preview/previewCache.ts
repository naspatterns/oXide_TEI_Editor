import { teiToHtml, type PreviewLabels } from './teiTransform';

/**
 * teiToHtml with a one-entry memo (v0.7.1): the same text is not transformed
 * again — e.g. when the Preview panel is shown again, or a tab whose text did
 * not change is switched back to. `transforms()` counts real transforms (for
 * tests). `labels` are the preview's own messages; `labelsKey` names them
 * (the UI language), so a language switch transforms again (v0.10.1).
 */
let lastContent: string | null = null;
let lastLabelsKey: string | null = null;
let lastHtml = '';
let count = 0;

export const teiToHtmlCached = Object.assign(
  (content: string, labels?: PreviewLabels, labelsKey = ''): string => {
    if (content !== lastContent || labelsKey !== lastLabelsKey) {
      lastHtml = teiToHtml(content, labels);
      lastContent = content;
      lastLabelsKey = labelsKey;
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
