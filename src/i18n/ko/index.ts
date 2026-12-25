/** The UI's Korean messages, by area (v0.10.1). Merged into `ko` (../ko.ts). */
import type { Translation } from '../messages';
import type { uiEn } from '../en';
import { appKo } from './app';
import { diagnosticsKo } from './diagnostics';
import { editorKo } from './editor';
import { filesKo } from './files';
import { panelsKo } from './panels';
import { shellKo } from './shell';

export const uiKo: Translation<typeof uiEn> = {
  ...appKo,
  ...panelsKo,
  ...filesKo,
  ...diagnosticsKo,
  ...editorKo,
  ...shellKo,
};
