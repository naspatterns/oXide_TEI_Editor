/** The UI's English messages, by area (v0.10.1). Merged into `en` (../messages.ts). */
import { appEn } from './app';
import { diagnosticsEn } from './diagnostics';
import { editorEn } from './editor';
import { filesEn } from './files';
import { panelsEn } from './panels';
import { shellEn } from './shell';

export const uiEn = {
  ...appEn,
  ...panelsEn,
  ...filesEn,
  ...diagnosticsEn,
  ...editorEn,
  ...shellEn,
};
